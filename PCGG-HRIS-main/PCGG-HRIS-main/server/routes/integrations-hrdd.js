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

// ---------------------------------------------------------------------------
// POST /api/integrations/hrdd/leave-balance
// HRDD calls this whenever an employee's vacation/sick leave balance changes.
// Body: { emp_id, vacation_leave, sick_leave }  — either balance is optional,
// only the fields provided are updated.
// ---------------------------------------------------------------------------
router.post('/leave-balance', verifyHrddApiKey, async (req, res) => {
  const { emp_id, vacation_leave, sick_leave } = req.body;

  if (!emp_id) {
    return res.status(400).json({ error: 'emp_id is required.' });
  }
  if (vacation_leave === undefined && sick_leave === undefined) {
    return res.status(400).json({ error: 'At least one of vacation_leave or sick_leave is required.' });
  }

  try {
    const result = await pool.query(
      `INSERT INTO leave_balances (emp_id, vacation_leave, sick_leave, updated_at)
       VALUES ($1, COALESCE($2::numeric, 0), COALESCE($3::numeric, 0), NOW())
       ON CONFLICT (emp_id) DO UPDATE SET
         vacation_leave = COALESCE($2::numeric, leave_balances.vacation_leave),
         sick_leave     = COALESCE($3::numeric, leave_balances.sick_leave),
         updated_at     = NOW()
       RETURNING *`,
      [emp_id, vacation_leave, sick_leave]
    );

    try {
      await pool.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          emp_id,
          'HRDD_LEAVE_BALANCE_SYNCED',
          'leave_balance',
          emp_id,
          JSON.stringify({ vacation_leave, sick_leave }),
          'HRDD_SYSTEM',
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.json(result.rows[0]);
  } catch (err) {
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
  const { emp_id, balance_hours } = req.body;

  if (!emp_id || balance_hours === undefined) {
    return res.status(400).json({ error: 'emp_id and balance_hours are required.' });
  }

  try {
    const result = await pool.query(
      `INSERT INTO cto_balances (emp_id, balance_hours, updated_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (emp_id) DO UPDATE SET
         balance_hours = $2,
         updated_at    = NOW()
       RETURNING *`,
      [emp_id, balance_hours]
    );
    res.json(result.rows[0]);
  } catch (err) {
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
  const {
    external_id,
    emp_id,
    leave_type,
    start_date,
    end_date,
    days_with_pay,
    days_without_pay,
    status,
  } = req.body;

  if (!external_id || !emp_id || !start_date || !end_date) {
    return res.status(400).json({ error: 'external_id, emp_id, start_date, and end_date are required.' });
  }
  if (status && !['Approved', 'Rejected', 'Cancelled'].includes(status)) {
    return res.status(400).json({ error: "status must be 'Approved', 'Rejected', or 'Cancelled'." });
  }

  try {
    const result = await pool.query(
      `INSERT INTO external_leave_records
         (external_id, emp_id, leave_type, start_date, end_date, days_with_pay, days_without_pay, status, synced_at)
       VALUES ($1, $2, $3, $4, $5, COALESCE($6, 0), COALESCE($7, 0), COALESCE($8, 'Approved'), NOW())
       ON CONFLICT (external_id) DO UPDATE SET
         leave_type       = EXCLUDED.leave_type,
         start_date       = EXCLUDED.start_date,
         end_date         = EXCLUDED.end_date,
         days_with_pay    = EXCLUDED.days_with_pay,
         days_without_pay = EXCLUDED.days_without_pay,
         status           = EXCLUDED.status,
         synced_at        = NOW()
       RETURNING *`,
      [external_id, emp_id, leave_type || 'Leave', start_date, end_date, days_with_pay, days_without_pay, status]
    );

    try {
      await pool.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          emp_id,
          'HRDD_LEAVE_RECORD_SYNCED',
          'external_leave_record',
          external_id,
          JSON.stringify({ leave_type, start_date, end_date, status }),
          'HRDD_SYSTEM',
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.json(result.rows[0]);
  } catch (err) {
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
      let query = `SELECT * FROM external_leave_records WHERE status = 'Approved'`;
      const params = [];

      if (req.query.emp_id) {
        params.push(req.query.emp_id);
        query += ` AND emp_id = $${params.length}`;
      }

      query += ' ORDER BY start_date DESC';

      const result = await pool.query(query, params);

      // Reshape into the same "leave request" object payrollEngine.js's LWOP
      // logic already reads: status + start_date/end_date + hr_action with
      // approved_days_with_pay / approved_days_without_pay.
      const records = result.rows.map(r => ({
        emp_id: r.emp_id,
        leave_type: r.leave_type,
        start_date: r.start_date,
        end_date: r.end_date,
        status: 'Approved',
        hr_action: {
          approved_days_with_pay: parseFloat(r.days_with_pay || 0),
          approved_days_without_pay: parseFloat(r.days_without_pay || 0),
        },
      }));

      res.json(records);
    } catch (err) {
      console.error('GET /integrations/hrdd/leave-records error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

module.exports = router;
