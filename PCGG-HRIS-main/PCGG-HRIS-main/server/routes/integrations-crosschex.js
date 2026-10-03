/**
 * CrossChex Cloud (Anviz FaceDeep 3) Integration Routes
 *
 * Attendance punches captured on the FaceDeep 3 terminal sync to CrossChex
 * Cloud, then reach HRIS two ways:
 *   - Push:   POST /api/integrations/crosschex/webhook  (shared-secret auth)
 *   - Pull:   scheduled polling of the attendance.record API (utils/crosschex-sync.js)
 *
 * Inbound endpoint — called BY CrossChex:
 *   POST /api/integrations/crosschex/webhook
 *
 * Admin endpoints — called by HRIS users (JWT + HR role):
 *   POST /api/integrations/crosschex/sync                  manual backfill window
 *   GET  /api/integrations/crosschex/status                sync state + counters
 *   GET  /api/integrations/crosschex/unmapped              punches with no employee match
 *   POST /api/integrations/crosschex/unmapped/:workno/resolve
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { verifyCrosschexSecret } = require('../middleware/crosschex-integration');
const { ingestPunches, remapWorkno } = require('../utils/crosschex-attendance');
const crosschexSync = require('../utils/crosschex-sync');

const HR_ROLES = ['Super Administrator', 'HR Administrator'];

async function logWebhook(req, accepted, rejectReason) {
  try {
    await pool.query(
      `INSERT INTO crosschex_webhook_log (headers, body, accepted, reject_reason)
       VALUES ($1, $2, $3, $4)`,
      [JSON.stringify(req.headers), JSON.stringify(req.body ?? null), accepted, rejectReason || null]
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

// ---------------------------------------------------------------------------
// POST /api/integrations/crosschex/webhook
// CrossChex pushes punch events here. Ack fast (CrossChex retries on non-2xx);
// body is always logged for payload-shape verification.
// ---------------------------------------------------------------------------
router.post('/webhook', verifyCrosschexSecret, async (req, res) => {
  try {
    const records = extractRecords(req.body);
    if (records.length === 0) {
      await logWebhook(req, false, 'no_records_found');
      return res.status(202).json({ received: 0 });
    }

    const summary = await ingestPunches(records, { source: 'crosschex-webhook' });
    await logWebhook(req, true, null);
    res.status(200).json({ received: records.length, ...summary });
  } catch (err) {
    console.error('POST /integrations/crosschex/webhook error:', err);
    await logWebhook(req, false, String(err.message).substring(0, 200));
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// POST /api/integrations/crosschex/sync
// Manual poll/backfill. Body: { begin_time, end_time } — ISO timestamps.
// Omit both to run the normal incremental window. Resets failure backoff.
// ---------------------------------------------------------------------------
router.post('/sync', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    if (!crosschexSync.isEnabled()) {
      return res.status(503).json({ error: 'CrossChex API credentials are not configured (CROSSCHEX_ENABLED/API_KEY/API_SECRET).' });
    }

    const { begin_time, end_time } = req.body || {};
    const window = begin_time && end_time ? { begin: begin_time, end: end_time } : null;

    await pool.query(
      `UPDATE integration_sync_state SET consecutive_failures = 0, updated_at = NOW()
       WHERE integration = 'crosschex'`
    );

    const summary = await crosschexSync.pollOnce(window);
    res.json({ success: true, window: { begin: begin_time || 'incremental', end: end_time || 'now' }, ...summary });
  } catch (err) {
    console.error('POST /integrations/crosschex/sync error:', err);
    res.status(502).json({ error: 'CrossChex sync failed — check server logs and sync status.' });
  }
});

// ---------------------------------------------------------------------------
// GET /api/integrations/crosschex/status
// ---------------------------------------------------------------------------
router.get('/status', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    const [state, today, unmapped, webhooks] = await Promise.all([
      pool.query(`SELECT * FROM integration_sync_state WHERE integration = 'crosschex'`),
      pool.query(`SELECT COUNT(*)::int AS c FROM biometric_punches WHERE punch_date = (NOW() AT TIME ZONE 'Asia/Manila')::date`),
      pool.query(`SELECT COUNT(DISTINCT workno)::int AS c FROM biometric_punches WHERE emp_id IS NULL`),
      pool.query(`SELECT COUNT(*)::int AS c, MAX(created_at) AS last FROM crosschex_webhook_log`),
    ]);
    res.json({
      enabled: crosschexSync.isEnabled(),
      api_url: crosschexSync.API_URL,
      sync_state: state.rows[0] || null,
      punches_today: today.rows[0].c,
      unmapped_worknos: unmapped.rows[0].c,
      webhook_log: { deliveries: webhooks.rows[0].c, last_at: webhooks.rows[0].last },
    });
  } catch (err) {
    console.error('GET /integrations/crosschex/status error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// GET /api/integrations/crosschex/unmapped
// Distinct work numbers with punches but no employee match.
// ---------------------------------------------------------------------------
router.get('/unmapped', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT workno,
              COUNT(*)::int AS punches,
              MIN(punch_date) AS first_punch,
              MAX(punch_date) AS last_punch
       FROM biometric_punches
       WHERE emp_id IS NULL
       GROUP BY workno
       ORDER BY last_punch DESC`
    );
    res.json(result.rows);
  } catch (err) {
    console.error('GET /integrations/crosschex/unmapped error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// POST /api/integrations/crosschex/unmapped/:workno/resolve
// Body: { emp_id }. Links the work number to the employee (writes
// employees.biometric_id when unset), backfills punches, recomputes days.
// ---------------------------------------------------------------------------
router.post('/unmapped/:workno/resolve', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  const { workno } = req.params;
  const { emp_id } = req.body || {};
  if (!emp_id) {
    return res.status(400).json({ error: 'emp_id is required.' });
  }

  try {
    const emp = await pool.query(
      `SELECT emp_id, biometric_id FROM employees WHERE emp_id = $1`,
      [emp_id]
    );
    if (emp.rowCount === 0) {
      return res.status(404).json({ error: 'Employee not found.' });
    }
    if (emp.rows[0].biometric_id && String(emp.rows[0].biometric_id) !== String(workno)) {
      return res.status(409).json({
        error: `Employee already has biometric_id ${emp.rows[0].biometric_id}; clear it before mapping ${workno}.`,
      });
    }

    const numericWorkno = /^\d+$/.test(String(workno)) ? Number(workno) : null;
    if (numericWorkno !== null && !emp.rows[0].biometric_id) {
      await pool.query(`UPDATE employees SET biometric_id = $1 WHERE emp_id = $2`, [numericWorkno, emp_id]);
    }

    const result = await remapWorkno(workno, emp_id);

    try {
      await pool.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          emp_id, 'CROSSCHEX_WORKNO_MAPPED', 'biometric_punches', String(workno),
          JSON.stringify({ workno, emp_id, ...result }), req.user.emp_id,
        ]
      );
    } catch (auditErr) {
      console.error('Audit error:', auditErr.message);
    }

    res.json({ success: true, workno, emp_id, ...result });
  } catch (err) {
    console.error('POST /integrations/crosschex/unmapped/resolve error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

module.exports = router;
