/**
 * CrossChex Cloud API polling client.
 *
 * CrossChex API envelope (all calls are POST to the region host):
 *   {
 *     header: { nameSpace, nameAction, version: '1.0', requestId, timestamp },
 *     payload: { ... }
 *   }
 * Token:     nameSpace 'authorize.token',   nameAction 'token'
 * Records:   nameSpace 'attendance.record', nameAction 'getrecord'
 *
 * NOTE: the request payload field names for getrecord pagination
 * (page/per_page vs page/size) and begin/end time format are only
 * community-documented — verify against a live account and adjust
 * RECORD_PAGE_FIELDS if needed.
 */
const axios = require('axios');
const crypto = require('crypto');
const pool = require('../db');
const { ingestPunches, parseCheckTime } = require('./crosschex-attendance');

const API_URL = process.env.CROSSCHEX_API_URL || 'https://api.ap.crosschexcloud.com';
const TOKEN_REFRESH_MARGIN_MS = 5 * 60 * 1000; // refresh 5 min before expiry
const POLL_OVERLAP_MS = 10 * 60 * 1000;        // re-fetch last 10 min for late arrivals
const MAX_CONSECUTIVE_FAILURES = 5;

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

async function getToken() {
  if (cachedToken && Date.now() < cachedToken.expiresAt - TOKEN_REFRESH_MARGIN_MS) {
    return cachedToken.token;
  }

  const res = await axios.post(
    API_URL,
    buildEnvelope('authorize.token', 'token', {
      api_key: process.env.CROSSCHEX_API_KEY,
      api_secret: process.env.CROSSCHEX_API_SECRET,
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
  const records = [];
  let page = 1;

  for (;;) {
    const token = await getToken();
    const res = await axios.post(
      API_URL,
      buildEnvelope('attendance.record', 'getrecord', {
        token,
        begin_time: beginISO,
        end_time: endISO,
        order: 'asc',
        page,
        per_page: 100,
      }),
      { timeout: 30000 }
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

async function updateSyncState(fields) {
  const sets = [];
  const params = [];
  for (const [k, v] of Object.entries(fields)) {
    params.push(v);
    sets.push(`${k} = $${params.length}`);
  }
  sets.push('updated_at = NOW()');
  await pool.query(
    `UPDATE integration_sync_state SET ${sets.join(', ')} WHERE integration = 'crosschex'`,
    params
  );
}

/**
 * One poll cycle.
 * - Incremental: from poll_watermark minus overlap to now (watermark falls
 *   back to 24h ago on first run).
 * - Explicit window: pass {begin, end} ISO strings (used by manual /sync).
 * Dedupe in ingestPunches makes overlap re-ingestion free.
 */
async function pollOnce(window = null) {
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
      : new Date(Date.now() - 24 * 3600 * 1000);
    beginISO = begin.toISOString();
  }

  const records = await fetchRecords(beginISO, window?.end || endISO);
  const summary = await ingestPunches(records, { source: 'crosschex-poll' });

  // Advance the watermark to the newest punch seen (or the poll end).
  let maxTime = null;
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

/**
 * Start the polling loop. Only called when integration is enabled.
 * Returns the interval handle (kept for tests / shutdown).
 */
function startPoller() {
  const minutes = Number(process.env.CROSSCHEX_POLL_INTERVAL_MINUTES || 15);
  const intervalMs = Math.max(1, minutes) * 60 * 1000;
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(scheduledPoll, intervalMs);
  pollTimer.unref?.(); // don't keep the process alive solely for polling
  scheduledPoll();   // immediate first run on boot
  console.log(`[CrossChex] Polling enabled every ${minutes} min → ${API_URL}`);
  return pollTimer;
}

function stopPoller() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
}

/** True when credentials + opt-in flag are present. */
function isEnabled() {
  return (
    process.env.CROSSCHEX_ENABLED === 'true' &&
    !!process.env.CROSSCHEX_API_KEY &&
    !!process.env.CROSSCHEX_API_SECRET
  );
}

module.exports = {
  buildEnvelope,
  getToken,
  fetchRecords,
  pollOnce,
  scheduledPoll,
  startPoller,
  stopPoller,
  isEnabled,
  API_URL,
};
