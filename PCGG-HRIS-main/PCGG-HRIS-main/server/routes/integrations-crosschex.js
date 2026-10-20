/**
 * CrossChex Cloud (Anviz FaceDeep 3) Integration Routes
 *
 * Attendance punches captured on the FaceDeep 3 terminal sync to CrossChex
 * Cloud, then reach HRIS two ways:
 *   - Push:   POST /api/integrations/crosschex/webhook  (shared-secret auth,
 *             mounted EARLY in index.js — before the global limiter/parser)
 *   - Pull:   scheduled polling of the attendance.record API
 *
 * Admin endpoints — called by HRIS users (JWT + HR role):
 *   POST /api/integrations/crosschex/sync                  manual backfill window
 *   GET  /api/integrations/crosschex/status                sync state + counters
 *   GET  /api/integrations/crosschex/unmatched             punches with no employee match
 *   POST /api/integrations/crosschex/unmatched/:workno/resolve
 *   (legacy aliases /unmapped, /unmapped/:workno/resolve — drop after the
 *   frontend moves to /unmatched)
 */
const express = require('express');
const router = express.Router();
const { Client } = require('pg');
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { createOutboxService } = require('../modules/outbox/outbox-service');
const { createPunchIngestionService } = require('../modules/attendance/punch-ingestion-service');
const {
  createCrosschexIntegrationService,
  readCrosschexConfig,
} = require('../modules/integrations/crosschex-integration-service');

const HR_ROLES = ['Super Administrator', 'HR Administrator'];

// Production requires a device allow-list; development without one accepts
// all devices with a logged warning (see punch-ingestion-service).
const cfg = readCrosschexConfig();
const punchIngestion = createPunchIngestionService({
  pool,
  outbox: createOutboxService(),
  deviceSerials: cfg.deviceSerials,
  requireAllowList: process.env.NODE_ENV === 'production',
});
const service = createCrosschexIntegrationService({
  pool,
  punchIngestion,
  createSyncLockClient: ({ timeoutMs }) => {
    // Session advisory locks require a dedicated direct connection, never the
    // transaction-pooled DATABASE_URL used by the application pool.
    if (!process.env.DATABASE_URL_DIRECT) {
      throw Object.assign(new Error('CrossChex sync is temporarily unavailable.'), {
        status: 503, code: 'CROSSCHEX_SYNC_LOCK_UNAVAILABLE',
      });
    }
    return new Client({
      connectionString: process.env.DATABASE_URL_DIRECT,
      connectionTimeoutMillis: timeoutMs,
      query_timeout: timeoutMs,
      statement_timeout: timeoutMs,
      application_name: 'crosschex-sync-lock',
    });
  },
});

function sendError(res, err) {
  console.error(err.message === 'An internal server error occurred.' ? err : 'CrossChex route error:', err);
  const status = err.status || 500;
  if (status === 503) res.set('Retry-After', '5');
  res.status(status).json({ error: status >= 500 ? 'An internal server error occurred.' : err.message });
}

// Manual poll/backfill. Body: { begin_time, end_time } — ISO timestamps.
// Omit both to run the normal incremental window. Resets failure backoff.
router.post('/sync', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    const out = await service.runManualSync(req.body || {});
    res.json(out);
  } catch (err) {
    if (!err.status || err.status >= 500) err.status = err.status || 502;
    sendError(res, err);
  }
});

router.get('/status', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try { res.json(await service.getStatus()); }
  catch (err) { sendError(res, err); }
});

async function listUnmatched(req, res) {
  try { res.json(await service.listUnmatchedWorknos()); }
  catch (err) { sendError(res, err); }
}

async function resolveUnmatched(req, res) {
  const { workno } = req.params;
  const { emp_id } = req.body || {};
  if (!emp_id) {
    return res.status(400).json({ error: 'emp_id is required.' });
  }
  try {
    res.json(await service.resolveWorkno(workno, emp_id, req.user.emp_id));
  } catch (err) { sendError(res, err); }
}

// Canonical paths (3.5 spec) — AGENTS.md §7.1.
router.get('/unmatched', authenticate, requireRole(...HR_ROLES), listUnmatched);
router.post('/unmatched/:workno/resolve', authenticate, requireRole(...HR_ROLES), resolveUnmatched);

// Legacy aliases — keep until the frontend is switched, then remove.
router.get('/unmapped', authenticate, requireRole(...HR_ROLES), listUnmatched);
router.post('/unmapped/:workno/resolve', authenticate, requireRole(...HR_ROLES), resolveUnmatched);

module.exports = { router, webhookHandler: service.handleWebhook, service };
