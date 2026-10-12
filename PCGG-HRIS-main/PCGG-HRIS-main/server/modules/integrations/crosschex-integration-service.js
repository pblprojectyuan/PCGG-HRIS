/**
 * CrossChex Cloud integration service — Integrations-owned (AGENTS.md §7.1).
 *
 * Transport + integration bookkeeping only: CrossChex API envelope, token
 * caching, scheduled polling, webhook acceptance, sync state. Punch ->
 * attendance roll-up is delegated to the Attendance-owned
 * punch-ingestion-service (passed in) — this service never writes attendance
 * rows itself (§3 cross-module rules).
 *
 * CrossChex API envelope (all calls are POST to the region host):
 *   { header: { nameSpace, nameAction, version: '1.0', requestId, timestamp },
 *     payload: { ... } }
 * Token:   nameSpace 'authorize.token',   nameAction 'token'
 * Records: nameSpace 'attendance.record', nameAction 'getrecord'
 *
 * NOTE: the request payload field names for getrecord pagination
 * (page/per_page vs page/size) and begin/end time format are only
 * community-documented — verify against a live account and adjust if needed.
 */
const axios = require('axios');
const crypto = require('crypto');

const TOKEN_REFRESH_MARGIN_MS = 5 * 60 * 1000; // refresh 5 min before expiry
const POLL_OVERLAP_MS = 10 * 60 * 1000;        // re-fetch last 10 min for late arrivals
const MAX_CONSECUTIVE_FAILURES = 5;

// Env vars that changed name in the 3.5 spec — new name wins, old name still
// accepted for one release (with a logged deprecation warning).
const RENAMED_ENV = {
  CROSSCHEX_API_BASE: 'CROSSCHEX_API_URL',
  CROSSCHEX_SYNC_INTERVAL_MINUTES: 'CROSSCHEX_POLL_INTERVAL_MINUTES',
};

const warnedDeprecations = new Set();

function envVar(name) {
  if (process.env[name] !== undefined && process.env[name] !== '') {
    return process.env[name];
  }
  const oldName = RENAMED_ENV[name];
  if (oldName && process.env[oldName] !== undefined && process.env[oldName] !== '') {
    if (!warnedDeprecations.has(name)) {
      warnedDeprecations.add(name);
      console.warn(`[CrossChex] ${oldName} is deprecated — set ${name} instead.`);
    }
    return process.env[oldName];
  }
  return undefined;
}

/**
 * Read + validate the integration configuration.
 * deviceSerials: null = accept all devices (dev default), [] = allow-list
 * configured but empty, ['sn',...] = allow-list.
 */
function readCrosschexConfig() {
  const serials = envVar('CROSSCHEX_DEVICE_SERIALS');
  return {
    enabled: envVar('CROSSCHEX_ENABLED') === 'true',
    apiBase: envVar('CROSSCHEX_API_BASE') || 'https://api.ap.crosschexcloud.com',
    apiKey: envVar('CROSSCHEX_API_KEY'),
    apiSecret: envVar('CROSSCHEX_API_SECRET'),
    webhookSecret: envVar('CROSSCHEX_WEBHOOK_SECRET'),
    deviceSerials: serials === undefined ? null : serials.split(',').map((s) => s.trim()).filter(Boolean),
    syncIntervalMinutes: Math.max(1, Number(envVar('CROSSCHEX_SYNC_INTERVAL_MINUTES') || 15)),
    lookbackHours: Number(envVar('CROSSCHEX_LOOKBACK_HOURS') || 24),
    requestTimeoutMs: Number(envVar('CROSSCHEX_REQUEST_TIMEOUT_MS') || 30000),
  };
}

function createCrosschexIntegrationService({ pool, punchIngestion }) {
  if (!pool?.query) throw new Error('A pool with .query() is required.');
  if (!punchIngestion?.ingestPunches) {
    throw new Error('A punchIngestion service (modules/attendance) is required.');
  }

  let cachedToken = null;      // { token, expiresAt: ms epoch }
  let pollTimer = null;

  function buildEnvelope(nameSpace, nameAction, payload) {
    return {
      header: {
        nameSpace,
        nameAction,
        version: '1.0',
        requestId: crypto.randomUUID(),
        timestamp: new Date().toISOString(),
      },
      payload,
    };
  }

  /** True when credentials + opt-in flag are present. Gates BOTH channels. */
  function isEnabled() {
    const cfg = readCrosschexConfig();
    return cfg.enabled && !!cfg.apiKey && !!cfg.apiSecret;
  }

  async function getToken() {
    const cfg = readCrosschexConfig();
    if (cachedToken && Date.now() < cachedToken.expiresAt - TOKEN_REFRESH_MARGIN_MS) {
      return cachedToken.token;
    }

    const res = await axios.post(
      cfg.apiBase,
      buildEnvelope('authorize.token', 'token', {
        api_key: cfg.apiKey,
        api_secret: cfg.apiSecret,
      }),
      { timeout: 15000 }
    );

    const payload = res.data?.payload || res.data?.data?.payload || {};
    if (!payload.token) {
      throw new Error(`CrossChex token request failed: ${JSON.stringify(res.data).substring(0, 300)}`);
    }

    const expiresAt = payload.expires ? new Date(payload.expires).getTime() : Date.now() + 24 * 3600 * 1000;
    cachedToken = { token: payload.token, expiresAt };

    await pool.query(
      `UPDATE integration_sync_state SET token_cached_until = $1, updated_at = NOW()
       WHERE integration = 'crosschex'`,
      [new Date(expiresAt)]
    );

    return cachedToken.token;
  }

  /**
   * Fetch attendance records for [beginISO, endISO], handling pagination.
   * Returns an array of raw punch records.
   */
  async function fetchRecords(beginISO, endISO) {
    const cfg = readCrosschexConfig();
    const records = [];
    let page = 1;

    for (;;) {
      const token = await getToken();
      const res = await axios.post(
        cfg.apiBase,
        buildEnvelope('attendance.record', 'getrecord', {
          token,
          begin_time: beginISO,
          end_time: endISO,
          order: 'asc',
          page,
          per_page: 100,
        }),
        { timeout: cfg.requestTimeoutMs }
      );

      const data = res.data?.payload || res.data?.data?.payload || res.data?.data || {};
      const list = data.list || data.records || (Array.isArray(data) ? data : []);
      records.push(...list);

      const totalPages = Number(data.pages || data.total_page || 0);
      const count = Number(data.count || 0);
      if (totalPages && page < totalPages) { page++; continue; }
      if (!totalPages && count && records.length < count && list.length > 0) { page++; continue; }
      break;
    }

    return records;
  }

  /**
   * One poll cycle.
   * - Incremental: from poll_watermark minus overlap to now (watermark falls
   *   back to lookbackHours ago on first run).
   * - Explicit window: pass {begin, end} ISO strings (used by manual /sync).
   * Dedupe in ingestPunches makes overlap re-ingestion free.
   */
  async function pollOnce(window = null) {
    const cfg = readCrosschexConfig();
    let beginISO;
    const endISO = new Date().toISOString();

    if (window && window.begin && window.end) {
      beginISO = window.begin;
    } else {
      const state = await pool.query(
        `SELECT poll_watermark FROM integration_sync_state WHERE integration = 'crosschex'`
      );
      const watermark = state.rows[0]?.poll_watermark;
      const begin = watermark
        ? new Date(new Date(watermark).getTime() - POLL_OVERLAP_MS)
        : new Date(Date.now() - cfg.lookbackHours * 3600 * 1000);
      beginISO = begin.toISOString();
    }

    const records = await fetchRecords(beginISO, window?.end || endISO);
    const summary = await punchIngestion.ingestPunches(records, { source: 'crosschex-poll' });

    // Advance the watermark to the newest punch seen (or the poll end).
    let maxTime = null;
    const { parseCheckTime } = require('../attendance/punch-ingestion-service');
    for (const r of records) {
      const t = parseCheckTime(r.checktime || r.check_time || r.time || r.check_time_utc);
      if (t && (!maxTime || t > maxTime)) maxTime = t;
    }
    const newWatermark = maxTime || new Date(window?.end || endISO);
    await pool.query(
      `UPDATE integration_sync_state
       SET last_poll_at = NOW(), last_poll_status = 'ok', last_poll_count = $1,
           poll_watermark = $2, last_error = NULL, consecutive_failures = 0, updated_at = NOW()
       WHERE integration = 'crosschex'`,
      [records.length, newWatermark]
    );

    return { fetched: records.length, ...summary };
  }

  /**
   * Scheduled poll wrapper — records failures, backs off after repeated
   * errors, never throws into the caller.
   */
  async function scheduledPoll() {
    const state = await pool.query(
      `SELECT consecutive_failures FROM integration_sync_state WHERE integration = 'crosschex'`
    );
    const failures = state.rows[0]?.consecutive_failures || 0;
    if (failures >= MAX_CONSECUTIVE_FAILURES) {
      return; // suspended until a manual /sync or restart resets it
    }

    try {
      const summary = await pollOnce();
      console.log(`[CrossChex] Poll ok: fetched=${summary.fetched} inserted=${summary.inserted} dupes=${summary.duplicates} unmapped=${summary.unmapped.length}`);
    } catch (err) {
      console.error('[CrossChex] Poll failed:', err.message);
      try {
        await pool.query(
          `UPDATE integration_sync_state
           SET last_poll_at = NOW(), last_poll_status = 'error', last_error = $1,
               consecutive_failures = consecutive_failures + 1, updated_at = NOW()
           WHERE integration = 'crosschex'`,
          [String(err.message).substring(0, 500)]
        );
      } catch (e) { /* ignore secondary failure */ }
    }
  }

  /** Start the polling loop. Only called when integration is enabled. */
  function startPoller() {
    const cfg = readCrosschexConfig();
    const intervalMs = cfg.syncIntervalMinutes * 60 * 1000;
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(scheduledPoll, intervalMs);
    pollTimer.unref?.(); // don't keep the process alive solely for polling
    scheduledPoll();   // immediate first run on boot
    console.log(`[CrossChex] Polling enabled every ${cfg.syncIntervalMinutes} min → ${cfg.apiBase}`);
    return pollTimer;
  }

  function stopPoller() {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = null;
  }

  // -----------------------------------------------------------------------
  // Webhook acceptance
  // -----------------------------------------------------------------------

  /**
   * Extract punch records from whatever shape CrossChex wraps them in —
   * community docs show lists under payload.list / list / records, or a
   * single record object. Verified against live payload via
   * crosschex_webhook_log once an account exists.
   */
  function extractRecords(body) {
    if (!body || typeof body !== 'object') return [];
    const candidates = [
      body.payload?.list, body.payload?.records, body.payload,
      body.list, body.records, body.data?.list, body.data, body,
    ];
    for (const c of candidates) {
      if (Array.isArray(c)) return c;
      if (c && typeof c === 'object' && (c.workno || c.employee_workno || c.checktime || c.check_time)) {
        return [c];
      }
    }
    return [];
  }

  /**
   * Log a webhook delivery. Headers are REDACTED before storage — they can
   * carry the shared secret itself (AGENTS.md §7.1 "Security specifics").
   */
  const REDACTED_HEADERS = new Set([
    'authorization', 'x-crosschex-secret', 'x-api-key', 'cookie',
  ]);

  function sanitizeHeaders(headers) {
    const copy = {};
    for (const [k, v] of Object.entries(headers || {})) {
      copy[k] = REDACTED_HEADERS.has(String(k).toLowerCase()) ? '[redacted]' : v;
    }
    return copy;
  }

  async function logWebhook(req, accepted, rejectReason) {
    try {
      await pool.query(
        `INSERT INTO crosschex_webhook_log (headers, body, accepted, reject_reason)
         VALUES ($1, $2, $3, $4)`,
        [JSON.stringify(sanitizeHeaders(req.headers)), JSON.stringify(req.body ?? null), accepted, rejectReason || null]
      );
      if (accepted) {
        await pool.query(
          `UPDATE integration_sync_state SET last_webhook_at = NOW(), updated_at = NOW()
           WHERE integration = 'crosschex'`
        );
      }
    } catch (err) {
      console.error('[CrossChex] webhook log error:', err.message);
    }
  }

  /**
   * Express handler for POST /api/integrations/crosschex/webhook — mounted
   * early in index.js (before the global limiter and the 20 MB parser), after
   * verifyCrosschexWebhook. Ack fast (CrossChex retries on non-2xx).
   */
  async function handleWebhook(req, res) {
    try {
      const records = extractRecords(req.body);
      if (records.length === 0) {
        await logWebhook(req, false, 'no_records_found');
        return res.status(202).json({ received: 0 });
      }

      const summary = await punchIngestion.ingestPunches(records, { source: 'crosschex-webhook' });
      await logWebhook(req, true, null);
      res.status(200).json({ received: records.length, ...summary });
    } catch (err) {
      console.error('POST /integrations/crosschex/webhook error:', err);
      await logWebhook(req, false, String(err.message).substring(0, 200));
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }

  // -----------------------------------------------------------------------
  // Admin operations (called by routes/integrations-crosschex.js)
  // -----------------------------------------------------------------------

  async function runManualSync({ begin_time, end_time } = {}) {
    if (!isEnabled()) {
      const e = new Error('CrossChex API credentials are not configured (CROSSCHEX_ENABLED/API_KEY/API_SECRET).');
      e.status = 503;
      throw e;
    }
    const window = begin_time && end_time ? { begin: begin_time, end: end_time } : null;

    await pool.query(
      `UPDATE integration_sync_state SET consecutive_failures = 0, updated_at = NOW()
       WHERE integration = 'crosschex'`
    );

    const summary = await pollOnce(window);
    return {
      success: true,
      window: { begin: begin_time || 'incremental', end: end_time || 'now' },
      ...summary,
    };
  }

  async function getStatus() {
    const cfg = readCrosschexConfig();
    const [state, today, unmapped, webhooks] = await Promise.all([
      pool.query(`SELECT * FROM integration_sync_state WHERE integration = 'crosschex'`),
      pool.query(`SELECT COUNT(*)::int AS c FROM biometric_punches_raw WHERE punch_date = (NOW() AT TIME ZONE 'Asia/Manila')::date`),
      pool.query(`SELECT COUNT(DISTINCT workno)::int AS c FROM biometric_punches_raw WHERE emp_id IS NULL`),
      pool.query(`SELECT COUNT(*)::int AS c, MAX(created_at) AS last FROM crosschex_webhook_log`),
    ]);
    return {
      enabled: isEnabled(),
      api_url: cfg.apiBase,
      devices: cfg.deviceSerials === null ? 'any' : cfg.deviceSerials,
      sync_state: state.rows[0] || null,
      punches_today: today.rows[0].c,
      unmatched_worknos: unmapped.rows[0].c,
      webhook_log: { deliveries: webhooks.rows[0].c, last_at: webhooks.rows[0].last },
    };
  }

  /** Distinct work numbers with punches but no employee match. */
  async function listUnmatchedWorknos() {
    const result = await pool.query(
      `SELECT workno,
              COUNT(*)::int AS punches,
              MIN(punch_date) AS first_punch,
              MAX(punch_date) AS last_punch
       FROM biometric_punches_raw
       WHERE emp_id IS NULL
       GROUP BY workno
       ORDER BY last_punch DESC`
    );
    return result.rows;
  }

  /**
   * Link a CrossChex workno to an employee (writes employees.biometric_id
   * when unset), backfill punches, recompute days.
   */
  async function resolveWorkno(workno, empId, actorEmpId) {
    const emp = await pool.query(
      `SELECT emp_id, biometric_id FROM employees WHERE emp_id = $1`,
      [empId]
    );
    if (emp.rowCount === 0) {
      const e = new Error('Employee not found.');
      e.status = 404;
      throw e;
    }
    if (emp.rows[0].biometric_id && String(emp.rows[0].biometric_id) !== String(workno)) {
      const e = new Error(`Employee already has biometric_id ${emp.rows[0].biometric_id}; clear it before mapping ${workno}.`);
      e.status = 409;
      throw e;
    }

    const numericWorkno = /^\d+$/.test(String(workno)) ? Number(workno) : null;
    if (numericWorkno !== null && !emp.rows[0].biometric_id) {
      await pool.query(`UPDATE employees SET biometric_id = $1 WHERE emp_id = $2`, [numericWorkno, empId]);
    }

    const result = await punchIngestion.remapWorkno(workno, empId);

    try {
      await pool.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          empId, 'CROSSCHEX_WORKNO_MAPPED', 'biometric_punches_raw', String(workno),
          JSON.stringify({ workno, emp_id: empId, ...result }), actorEmpId,
        ]
      );
    } catch (auditErr) {
      console.error('Audit error:', auditErr.message);
    }

    return { success: true, workno, emp_id: empId, ...result };
  }

  return {
    readCrosschexConfig,
    isEnabled,
    buildEnvelope,
    getToken,
    fetchRecords,
    pollOnce,
    scheduledPoll,
    startPoller,
    stopPoller,
    extractRecords,
    handleWebhook,
    runManualSync,
    getStatus,
    listUnmatchedWorknos,
    resolveWorkno,
  };
}

module.exports = { createCrosschexIntegrationService, readCrosschexConfig };
