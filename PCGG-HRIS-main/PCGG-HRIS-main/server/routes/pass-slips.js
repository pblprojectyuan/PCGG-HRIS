/**
 * Pass Slip Routes
 *
 * GET  /api/pass-slips           — List pass slips (scoped by role)
 * POST /api/pass-slips           — File a new pass slip
 * PUT  /api/pass-slips/:id/approve — Approve or reject a pass slip
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');

// GET /api/pass-slips?date_from=...&date_to=...&status=...
router.get('/', authenticate, async (req, res) => {
  try {
    let query = `
      SELECT
        ps.*,
        e.first_name || ' ' || e.last_name AS employee_name,
        e.department,
        a.first_name || ' ' || a.last_name AS approver_name
      FROM pass_slips ps
      JOIN employees e ON ps.emp_id = e.emp_id
      LEFT JOIN employees a ON ps.approved_by = a.emp_id
    `;
    const params = [];
    let paramCount = 0;

    // Scope by role
    if (req.user.role === 'Department Supervisor') {
      paramCount++;
      query += ` WHERE e.department = $${paramCount}`;
      params.push(req.user.department);
    } else if (!['Super Administrator', 'HR Administrator'].includes(req.user.role)) {
      // Regular employee: see only own requests
      paramCount++;
      query += ` WHERE ps.emp_id = $${paramCount}`;
      params.push(req.user.emp_id);
    } else {
      query += ' WHERE 1=1';
    }

    if (req.query.date_from) {
      paramCount++;
      query += ` AND ps.date >= $${paramCount}`;
      params.push(req.query.date_from);
    }

    if (req.query.date_to) {
      paramCount++;
      query += ` AND ps.date <= $${paramCount}`;
      params.push(req.query.date_to);
    }

    if (req.query.status) {
      paramCount++;
      query += ` AND ps.status = $${paramCount}`;
      params.push(req.query.status);
    }

    query += ' ORDER BY ps.date DESC';

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error('GET /pass-slips error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/pass-slips
router.post('/', authenticate, async (req, res) => {
  const {
    emp_id,
    date,
    time_out,
    time_in,
    destination,
    purpose,
    remarks,
  } = req.body;

  // Ownership check: non-admin cannot file for another employee
  if (
    req.user.emp_id !== emp_id &&
    !['Super Administrator', 'HR Administrator'].includes(req.user.role)
  ) {
    return res.status(403).json({ error: 'Access denied.' });
  }

  // Validate required fields
  if (!date) {
    return res.status(400).json({ error: 'date is required.' });
  }
  if (!time_out) {
    return res.status(400).json({ error: 'time_out is required.' });
  }
  if (!time_in) {
    return res.status(400).json({ error: 'time_in is required.' });
  }
  if (!purpose) {
    return res.status(400).json({ error: 'purpose is required.' });
  }
  if (time_in <= time_out) {
    return res.status(400).json({ error: 'time_in must be later than time_out.' });
  }

  try {
    // "Today" comes from the database so the check does not depend on the
    // server process timezone (the rest of the app uses CURRENT_DATE/NOW() too).
    // Only the date is restricted: a slip filed for today may record a trip
    // that already happened earlier in the day.
    const { rows: [now] } = await pool.query('SELECT CURRENT_DATE::text AS today');
    if (date < now.today) {
      return res.status(400).json({ error: 'date cannot be in the past.' });
    }
  } catch (err) {
    console.error('Error validating pass slip date:', err);
    return res.status(500).json({ error: 'Failed to validate pass slip.' });
  }

  try {
    // Generate pass_slip_id: PS{empNum}{timestamp}
    const timestamp = Date.now().toString().slice(-8);
    const empNum = emp_id.split('-').pop();
    const pass_slip_id = `PS${empNum}${timestamp}`;

    const result = await pool.query(
      `INSERT INTO pass_slips
         (pass_slip_id, emp_id, date, time_out, time_in, destination, purpose, remarks, status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'Pending', NOW())
       RETURNING *`,
      [
        pass_slip_id,
        emp_id,
        date,
        time_out,
        time_in || null,
        destination || null,
        purpose,
        remarks || null,
      ]
    );

    // Audit logging
    try {
      await pool.query(
        `INSERT INTO audit_trail
           (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          emp_id,
          'PASS_SLIP_SUBMITTED',
          'pass_slip',
          pass_slip_id,
          JSON.stringify({ date, time_out, purpose }),
          req.user.emp_id,
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('POST /pass-slips error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// PUT /api/pass-slips/:id/approve
router.put(
  '/:id/approve',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator', 'Department Supervisor'),
  async (req, res) => {
    const { status, remarks } = req.body;

    try {
      // Fetch the pass slip record
      const fetchResult = await pool.query(
        'SELECT * FROM pass_slips WHERE id = $1',
        [req.params.id]
      );

      if (fetchResult.rows.length === 0) {
        return res.status(404).json({ error: 'Pass slip not found.' });
      }

      const passSlip = fetchResult.rows[0];

      // UPDATE status, approved_by, approved_date
      const updateResult = await pool.query(
        `UPDATE pass_slips
         SET status = $2,
             approved_by = $3,
             approved_date = CURRENT_DATE,
             remarks = COALESCE($4, remarks)
         WHERE id = $1
         RETURNING *`,
        [req.params.id, status, req.user.emp_id, remarks || null]
      );

      // On Approved: mark attendance record as official business using the status column
      if (status === 'Approved') {
        await pool.query(
          `UPDATE attendance
           SET status = 'Official Business'
           WHERE emp_id = $1 AND date = $2 AND archived_at IS NULL`,
          [passSlip.emp_id, passSlip.date]
        );
      }

      // Audit logging
      try {
        await pool.query(
          `INSERT INTO audit_trail
             (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
          [
            passSlip.emp_id,
            status === 'Approved' ? 'PASS_SLIP_APPROVED' : 'PASS_SLIP_REJECTED',
            'pass_slip',
            passSlip.pass_slip_id,
            JSON.stringify({ status, remarks, approved_by: req.user.emp_id }),
            req.user.emp_id,
          ]
        );
      } catch (auditError) {
        console.error('Error logging audit trail:', auditError);
      }

      res.json(updateResult.rows[0]);
    } catch (err) {
      console.error('PUT /pass-slips/:id/approve error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

module.exports = router;
