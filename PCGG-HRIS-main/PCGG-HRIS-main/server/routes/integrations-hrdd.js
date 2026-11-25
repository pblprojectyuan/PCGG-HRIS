/**
 * HRDD Leave/CTO Integration Routes
 *
 * The client's HR Development Division (HRDD) runs a separate system for
 * filing and approving leave and CTO — HRIS no longer does this itself (see
 * removed routes/leaves.js and routes/cto.js). This module only mirrors data
 * HRDD pushes here, used for:
 *   - Employee leave/CTO balance display (leave_balances, cto_balances)
 *   - Payroll's LWOP (leave-without-pay) calculation (external_leave_records)
 *
 * Inbound endpoints — called BY HRDD, secured with a shared API key:
 *   POST /api/integrations/hrdd/leave-balance
 *   POST /api/integrations/hrdd/cto-balance
 *   POST /api/integrations/hrdd/leave-record
 *
 * Outbound/read endpoint — called by HRIS itself (normal JWT auth):
 *   GET  /api/integrations/hrdd/leave-records   (used by Payroll Generation)
 *
 * NOTE: The exact payload shape here is a reasonable placeholder pending
 * HRDD's actual API contract. Field names/validation may need to change
 * once that spec is finalized.
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { verifyHrddApiKey } = require('../middleware/hrdd-integration');
const { createHrddIntegrationService } = require('../modules/integrations/hrdd-integration-service');

const hrddIntegrationService = createHrddIntegrationService(pool);

// ---------------------------------------------------------------------------
// POST /api/integrations/hrdd/leave-balance
// HRDD calls this whenever an employee's vacation/sick leave balance changes.
// Body: { emp_id, vacation_leave, sick_leave }  — either balance is optional,
// only the fields provided are updated.
// ---------------------------------------------------------------------------
router.post('/leave-balance', verifyHrddApiKey, async (req, res) => {
  try {
    res.json(await hrddIntegrationService.syncLeaveBalance(req.body));
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message });
    console.error('POST /integrations/hrdd/leave-balance error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// POST /api/integrations/hrdd/cto-balance
// HRDD calls this whenever an employee's CTO balance changes.
// Body: { emp_id, balance_hours }
// ---------------------------------------------------------------------------
router.post('/cto-balance', verifyHrddApiKey, async (req, res) => {
  try {
    res.json(await hrddIntegrationService.syncCtoBalance(req.body));
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message });
    console.error('POST /integrations/hrdd/cto-balance error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// POST /api/integrations/hrdd/leave-record
// HRDD calls this whenever a leave request is approved/rejected/cancelled,
// so Payroll can correctly mark absences as paid leave vs. LWOP.
// Body: {
//   external_id,       // HRDD's own record ID — used as the upsert key
//   emp_id, leave_type, start_date, end_date,
//   days_with_pay, days_without_pay, status
// }
// Idempotent: re-sending the same external_id updates the existing row
// instead of duplicating it, so HRDD can safely retry failed deliveries.
// ---------------------------------------------------------------------------
router.post('/leave-record', verifyHrddApiKey, async (req, res) => {
  try {
    res.json(await hrddIntegrationService.syncLeaveRecord(req.body));
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message });
    console.error('POST /integrations/hrdd/leave-record error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// GET /api/integrations/hrdd/leave-records
// Read-only, called by HRIS itself (Payroll Generation) to feed the existing
// LWOP calculation in payrollEngine.js. Shaped to match the "leave" object
// that function already expects, so payrollEngine.js needs no changes.
// ---------------------------------------------------------------------------
router.get(
  '/leave-records',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator', 'Payroll Officer'),
  async (req, res) => {
    try {
      res.json(await hrddIntegrationService.listApprovedLeaveRecords(req.query.emp_id));
    } catch (err) {
      console.error('GET /integrations/hrdd/leave-records error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

module.exports = router;
