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
const SYNC_LOCK_KEY = 1128814675; // fixed CrossChex session advisory lock
const DAY_MS = 24 * 3600 * 1000;
let syncActive = false;
const warnedNumericConfig = new Set();

function boundedInteger(name, fallback, maximum) {
  const configured = envVar(name);
  const value = Number(configured);
  const bounded = Number.isFinite(value) && value >= 1
    ? Math.min(Math.floor(value), maximum) : fallback;
  if (configured !== undefined && value !== bounded && !warnedNumericConfig.has(name)) {
    warnedNumericConfig.add(name);
    console.warn(`[CrossChex] ${name} must be an integer between 1 and ${maximum}; using ${bounded}.`);
  }
  return bounded;
}

function syncError(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

function unavailable(code = 'CROSSCHEX_SYNC_FAILED') {
  return syncError(503, code, 'CrossChex sync is temporarily unavailable.');
}

function safeSyncError(err) {
  return typeof err?.code === 'string' && err.code.startsWith('CROSSCHEX_') ? err : unavailable();
}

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
    syncIntervalMinutes: boundedInteger('CROSSCHEX_SYNC_INTERVAL_MINUTES', 15, 1440),
    lookbackHours: boundedInteger('CROSSCHEX_LOOKBACK_HOURS', 24, 31 * 24),
    requestTimeoutMs: boundedInteger('CROSSCHEX_REQUEST_TIMEOUT_MS', 15000, 15000),
    syncTimeoutMs: boundedInteger('CROSSCHEX_SYNC_TIMEOUT_MS', 120000, 120000),
    maxPages: boundedInteger('CROSSCHEX_SYNC_MAX_PAGES', 50, 50),
    maxRecords: boundedInteger('CROSSCHEX_SYNC_MAX_RECORDS', 10000, 10000),
    maxWindowDays: boundedInteger('CROSSCHEX_BACKFILL_MAX_DAYS', 31, 31),
    pageSize: boundedInteger('CROSSCHEX_SYNC_PAGE_SIZE', 500, 500),
  };
}

function createCrosschexIntegrationService({
  pool, punchIngestion, createSyncLockClient, now = Date.now,
  request = (...args) => axios.post(...args),
}) {
  if (!pool?.query) throw new Error('A pool with .query() is required.');
  if (!punchIngestion?.ingestPunches) {
    throw new Error('A punchIngestion service (modules/attendance) is required.');
  }

  let cachedToken = null;      // { token, expiresAt: ms epoch }
  let pollTimer = null;

  function createContext() {
    const cfg = readCrosschexConfig();
    const controller = new AbortController();
    const deadline = now() + cfg.syncTimeoutMs;
    return {
      cfg, controller,
      check() {
        if (!controller.signal.aborted && now() >= deadline) {
          controller.abort(unavailable('CROSSCHEX_SYNC_DEADLINE'));
        }
        if (controller.signal.aborted) throw controller.signal.reason;
        return deadline - now();
      },
    };
  }

  async function post(context, envelope) {
    let target;
    try { target = new URL(context.cfg.apiBase); } catch {
      throw syncError(503, 'CROSSCHEX_INVALID_URL', 'CrossChex requires a valid HTTPS API URL.');
    }
    if (target.protocol !== 'https:' || target.username || target.password) {
      throw syncError(503, 'CROSSCHEX_INVALID_URL', 'CrossChex requires a valid HTTPS API URL.');
    }
    const timeout = Math.min(context.cfg.requestTimeoutMs, context.check());
    const response = await request(context.cfg.apiBase, envelope, {
      timeout, signal: context.controller.signal, maxRedirects: 0,
    });
    context.check();
    return response;
  }

  function validateWindow(begin, end, cfg) {
    const validTimestamp = (value) => {
      if (typeof value !== 'string'
          || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
          || !Number.isFinite(Date.parse(value))) return false;
      return new Date(`${value.slice(0, 19)}Z`).toISOString().slice(0, 19) === value.slice(0, 19);
    };
    if (!validTimestamp(begin) || !validTimestamp(end) || Date.parse(begin) >= Date.parse(end)) {
      throw syncError(400, 'CROSSCHEX_INVALID_WINDOW', 'A valid begin_time and end_time in increasing ISO timestamp order are required.');
    }
    if (Date.parse(end) - Date.parse(begin) > cfg.maxWindowDays * DAY_MS) {
      throw syncError(400, 'CROSSCHEX_INVALID_WINDOW', `CrossChex sync windows must not exceed ${cfg.maxWindowDays} days.`);
    }
  }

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

  async function getToken(context = createContext()) {
    const { cfg } = context;
    context.check();
    const credentials = crypto.createHash('sha256')
      .update(JSON.stringify([cfg.apiBase, cfg.apiKey, cfg.apiSecret])).digest('hex');
    if (cachedToken && cachedToken.credentials === credentials && now() < cachedToken.expiresAt - TOKEN_REFRESH_MARGIN_MS) {
      return cachedToken.token;
    }

    const res = await post(context,
      buildEnvelope('authorize.token', 'token', {
        api_key: cfg.apiKey,
        api_secret: cfg.apiSecret,
      })
    );

    const payload = res.data?.payload || res.data?.data?.payload || {};
    if (!payload.token) {
      throw unavailable('CROSSCHEX_TOKEN_FAILED');
    }

    const expiresAt = payload.expires ? new Date(payload.expires).getTime() : now() + DAY_MS;
    if (!Number.isFinite(expiresAt)) throw unavailable('CROSSCHEX_TOKEN_FAILED');
    cachedToken = { token: payload.token, expiresAt, credentials };

    await pool.query(
      `UPDATE integration_sync_state SET token_cached_until = $1, updated_at = NOW()
       WHERE integration = 'crosschex'`,
      [new Date(expiresAt)]
    );
    context.check();

    return cachedToken.token;
  }

  /**
   * Fetch attendance records for [beginISO, endISO], handling pagination.
   * Returns an array of raw punch records.
   */
  async function fetchRecords(beginISO, endISO, context = createContext()) {
    const { cfg } = context;
    validateWindow(beginISO, endISO, cfg);
    const records = [];
    let page = 1;
    let expectedPages = 0;
    let expectedCount = 0;

    for (;;) {
      context.check();
      if (page > cfg.maxPages) throw unavailable('CROSSCHEX_SYNC_PAGE_LIMIT');
      const token = await getToken(context);
      const res = await post(context,
        buildEnvelope('attendance.record', 'getrecord', {
          token,
          begin_time: beginISO,
          end_time: endISO,
          order: 'asc',
          page,
          per_page: cfg.pageSize,
        })
      );

      const data = res.data?.payload || res.data?.data?.payload || res.data?.data || {};
      const list = data.list ?? data.records ?? (Array.isArray(data) ? data : null);
      if (!Array.isArray(list)) throw unavailable('CROSSCHEX_INVALID_RESPONSE');
      const totalPages = Number(data.pages ?? data.total_page ?? data.pageCount ?? 0);
      const count = Number(data.count ?? 0);
      if (!Number.isSafeInteger(totalPages) || totalPages < 0
          || !Number.isSafeInteger(count) || count < 0) {
        throw unavailable('CROSSCHEX_INVALID_RESPONSE');
      }
      if (totalPages > cfg.maxPages) throw unavailable('CROSSCHEX_SYNC_PAGE_LIMIT');
      if (count > cfg.maxRecords || records.length + list.length > cfg.maxRecords) {
        throw unavailable('CROSSCHEX_SYNC_RECORD_LIMIT');
      }
      if ((expectedPages && totalPages && expectedPages !== totalPages)
          || (expectedCount && count && expectedCount !== count)) {
        throw unavailable('CROSSCHEX_INVALID_RESPONSE');
      }
      expectedPages = totalPages || expectedPages;
      expectedCount = count || expectedCount;
      records.push(...list);

      const more = expectedPages ? page < expectedPages
        : expectedCount ? records.length < expectedCount : list.length >= cfg.pageSize;
      if ((more && list.length === 0)
          || (expectedCount && (records.length > expectedCount || (!more && records.length < expectedCount)))) {
        throw unavailable('CROSSCHEX_INVALID_RESPONSE');
      }
      if (more) { page++; continue; }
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
  async function performPoll(window, context) {
    const { cfg } = context;
    let beginISO;
    let endISO = window?.end || new Date(now()).toISOString();

    if (window && window.begin && window.end) {
      beginISO = window.begin;
    } else {
      const state = await pool.query(
        `SELECT poll_watermark FROM integration_sync_state WHERE integration = 'crosschex'`
      );
      const watermark = state.rows[0]?.poll_watermark;
      const begin = watermark
        ? new Date(new Date(watermark).getTime() - POLL_OVERLAP_MS)
        : new Date(now() - cfg.lookbackHours * 3600 * 1000);
      beginISO = begin.toISOString();
      // Catch up stale watermarks in complete bounded windows, never by dropping
      // the older part of a gap.
      endISO = new Date(Math.min(Date.parse(endISO), begin.getTime() + cfg.maxWindowDays * DAY_MS)).toISOString();
    }

    context.check();
    const records = await fetchRecords(beginISO, endISO, context);
    context.check();
    const summary = await punchIngestion.ingestPunches(records, { source: 'crosschex-poll' });
    context.check();

    // Advance the watermark to the newest punch seen (or the poll end).
    let maxTime = null;
    const { parseCheckTime } = require('../attendance/punch-ingestion-service');
    for (const r of records) {
      const t = parseCheckTime(r.checktime || r.check_time || r.time || r.check_time_utc);
      if (t && (!maxTime || t > maxTime)) maxTime = t;
    }
    const newWatermark = maxTime || new Date(endISO);
    context.check();
    await pool.query(
      `UPDATE integration_sync_state
       SET last_poll_at = NOW(), last_poll_status = 'ok', last_poll_count = $1,
           poll_watermark = $2, last_error = NULL, consecutive_failures = 0, updated_at = NOW()
       WHERE integration = 'crosschex'`,
      [records.length, newWatermark]
    );
    context.check();

    return { fetched: records.length, ...summary };
  }

  async function pollOnce(window = null, { manual = false, scheduled = false } = {}) {
    if (syncActive) {
      throw syncError(409, 'CROSSCHEX_SYNC_BUSY', 'A CrossChex sync is already running.');
    }
    const context = createContext();
    if (window) validateWindow(window.begin, window.end, context.cfg);
    syncActive = true;
    let timer;
    const deadline = new Promise((resolve, reject) => {
      timer = setTimeout(() => {
        const error = unavailable('CROSSCHEX_SYNC_DEADLINE');
        context.controller.abort(error);
        reject(error);
      }, context.cfg.syncTimeoutMs);
    });
    const operation = (async () => {
      let client;
      let acquired = false;
      const connectionLost = () => context.controller.abort(unavailable('CROSSCHEX_SYNC_LOCK_LOST'));
      try {
        if (!createSyncLockClient) throw unavailable('CROSSCHEX_SYNC_LOCK_UNAVAILABLE');
        client = createSyncLockClient({
          timeoutMs: Math.min(context.cfg.requestTimeoutMs, context.check()),
        });
        client.on('error', connectionLost);
        await client.connect();
        context.check();
        const lock = await client.query('SELECT pg_try_advisory_lock($1) AS acquired', [SYNC_LOCK_KEY]);
        acquired = lock.rows[0]?.acquired === true;
        if (!acquired) throw syncError(409, 'CROSSCHEX_SYNC_BUSY', 'A CrossChex sync is already running.');
        context.check();
        if (scheduled) {
          const state = await pool.query(
            `SELECT consecutive_failures FROM integration_sync_state WHERE integration = 'crosschex'`
          );
          context.check();
          if ((state.rows[0]?.consecutive_failures || 0) >= MAX_CONSECUTIVE_FAILURES) return;
        }
        if (manual) {
          await pool.query(
            `UPDATE integration_sync_state SET consecutive_failures = 0, updated_at = NOW()
             WHERE integration = 'crosschex'`
          );
          context.check();
        }
        return await performPoll(window, context);
      } catch (err) {
        const error = safeSyncError(context.controller.signal.aborted ? context.controller.signal.reason : err);
        if (acquired) {
          try {
            await pool.query(
              `UPDATE integration_sync_state
               SET last_poll_at = NOW(), last_poll_status = 'error', last_error = $1,
                   consecutive_failures = consecutive_failures + 1, updated_at = NOW()
               WHERE integration = 'crosschex'`,
              [error.code]
            );
          } catch (logError) {
            console.error('[CrossChex] Failed to record sync failure.');
          }
        }
        throw error;
      } finally {
        try {
          if (client) {
            try {
              if (acquired) await client.query('SELECT pg_advisory_unlock($1)', [SYNC_LOCK_KEY]);
            } finally {
              try { await client.end(); }
              finally { client.removeListener('error', connectionLost); }
            }
          }
        } finally {
          syncActive = false;
          clearTimeout(timer);
        }
      }
    })().catch((err) => { throw safeSyncError(err); });

    // A non-cancellable DB/ingestion call may still be settling after the HTTP
    // deadline. Its finally owns the lock and mutex until that work has stopped.
    return Promise.race([operation, deadline]);
  }

  /**
   * Scheduled poll wrapper — records failures, backs off after repeated
   * errors, never throws into the caller.
   */
  async function scheduledPoll() {
    try {
      const summary = await pollOnce(null, { scheduled: true });
      if (!summary) return;
      console.log(`[CrossChex] Poll ok: fetched=${summary.fetched} inserted=${summary.inserted} dupes=${summary.duplicates} unmapped=${summary.unmapped.length}`);
    } catch (err) {
      if (err.status === 409) console.warn('[CrossChex] Poll skipped: another sync is running.');
      else console.error('[CrossChex] Poll failed:', safeSyncError(err).code);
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
    const hasWindow = begin_time !== undefined || end_time !== undefined;
    const window = hasWindow ? { begin: begin_time, end: end_time } : null;
    let summary;
    try {
      summary = await pollOnce(window, { manual: true });
    } catch (err) {
      const error = safeSyncError(err);
      console.error('[CrossChex] Manual sync failed:', error.code);
      throw error;
    }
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
