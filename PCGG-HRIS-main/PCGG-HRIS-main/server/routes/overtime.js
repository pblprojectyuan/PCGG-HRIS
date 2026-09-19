/**
 * Overtime Filing Routes
 *
 * GET  /api/overtime                  — List overtime requests (scoped by role)
 * POST /api/overtime                  — File a new overtime request
 * GET  /api/overtime/payroll-pending  — Approved unpaid Pay records (HR/Payroll only)
 * PUT  /api/overtime/:id/approve      — Approve or reject an overtime request
 * PUT  /api/overtime/:id/actual-hours — Record actual hours after completion
 *
 * IMPORTANT: payroll-pending is registered BEFORE /:id/approve so Express does
 * not treat the literal string "payroll-pending" as an :id parameter.
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');

// ---------------------------------------------------------------------------
// GET /api/overtime
// Scope by role: employees see own, Department Supervisors see department,
// HR/Super Admin see all.
// Supports query params: status, overtime_date_from, overtime_date_to,
// compensation_type
// ---------------------------------------------------------------------------
router.get('/', authenticate, async (req, res) => {
  try {
    let query = `
      SELECT
        o.*,
        e.first_name || ' ' || e.last_name AS employee_name,
        e.department,
        a.first_name || ' ' || a.last_name AS approver_name
      FROM overtime_requests o
      JOIN employees e ON o.emp_id = e.emp_id
      LEFT JOIN employees a ON o.approved_by = a.emp_id
    `;
    const params = [];
    let paramCount = 0;

    // Role-based scoping
    if (req.user.role === 'Department Supervisor') {
      paramCount++;
      query += ` WHERE e.department = $${paramCount}`;
      params.push(req.user.department);
    } else if (!['Super Administrator', 'HR Administrator'].includes(req.user.role)) {
      // Regular employee: see only own requests
      paramCount++;
      query += ` WHERE o.emp_id = $${paramCount}`;
      params.push(req.user.emp_id);
    } else {
      query += ' WHERE 1=1';
    }

    // Optional filters
    if (req.query.status) {
      paramCount++;
      query += ` AND o.status = $${paramCount}`;
      params.push(req.query.status);
    }

    if (req.query.overtime_date_from) {
      paramCount++;
      query += ` AND o.overtime_date >= $${paramCount}`;
      params.push(req.query.overtime_date_from);
    }

    if (req.query.overtime_date_to) {
      paramCount++;
      query += ` AND o.overtime_date <= $${paramCount}`;
      params.push(req.query.overtime_date_to);
    }

    if (req.query.compensation_type) {
      paramCount++;
      query += ` AND o.compensation_type = $${paramCount}`;
      params.push(req.query.compensation_type);
    }

    query += ' ORDER BY o.overtime_date DESC';

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error('GET /overtime error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// POST /api/overtime
// File a new overtime request.
// ---------------------------------------------------------------------------
router.post('/', authenticate, async (req, res) => {
  const {
    emp_id,
    overtime_date,
    planned_hours,
    reason,
    work_description,
    compensation_type,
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
  if (!overtime_date) {
    return res.status(400).json({ error: 'overtime_date is required.' });
  }
  if (!planned_hours) {
    return res.status(400).json({ error: 'planned_hours is required.' });
  }
  if (!reason) {
    return res.status(400).json({ error: 'reason is required.' });
  }

  try {
    // Generate overtime_id: OT{empNum}{timestamp}
    const timestamp = Date.now().toString().slice(-8);
    const empNum = emp_id.split('-').pop();
    const overtime_id = `OT${empNum}${timestamp}`;

    // Default compensation_type to 'Pay' if not provided
    const resolvedCompensationType = compensation_type || 'Pay';

    const result = await pool.query(
      `INSERT INTO overtime_requests
         (overtime_id, emp_id, request_date, overtime_date, planned_hours,
          reason, work_description, compensation_type, remarks, status, created_at)
       VALUES ($1, $2, CURRENT_DATE, $3, $4, $5, $6, $7, $8, 'Pending', NOW())
       RETURNING *`,
      [
        overtime_id,
        emp_id,
        overtime_date,
        planned_hours,
        reason,
        work_description || null,
        resolvedCompensationType,
        remarks || null,
      ]
    );

    // Audit logging — wrapped in try/catch so it never fails the main operation
    try {
      await pool.query(
        `INSERT INTO audit_trail
           (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          emp_id,
          'OVERTIME_SUBMITTED',
          'overtime_request',
          overtime_id,
          JSON.stringify({ overtime_date, planned_hours, compensation_type: resolvedCompensationType }),
          req.user.emp_id,
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('POST /overtime error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// GET /api/overtime/payroll-pending
// Returns Approved + Pay + is_paid=false records for payroll processing.
// Registered BEFORE /:id/approve to avoid Express treating "payroll-pending"
// as an :id parameter.
// ---------------------------------------------------------------------------
router.get(
  '/payroll-pending',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator', 'Payroll Officer'),
  async (req, res) => {
    try {
      const result = await pool.query(
        `SELECT
           o.*,
           e.first_name || ' ' || e.last_name AS employee_name,
           e.department
         FROM overtime_requests o
         JOIN employees e ON o.emp_id = e.emp_id
         WHERE o.status = 'Approved'
           AND o.compensation_type = 'Pay'
           AND o.is_paid = FALSE
         ORDER BY o.overtime_date ASC`
      );
      res.json(result.rows);
    } catch (err) {
      console.error('GET /overtime/payroll-pending error:', err);
      res.status(500).json({ error: err.message });
    }
  }
);

// ---------------------------------------------------------------------------
// PUT /api/overtime/:id/approve
// Approve or reject an overtime request.
// ---------------------------------------------------------------------------
router.put(
  '/:id/approve',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator', 'Department Supervisor'),
  async (req, res) => {
    const { status, remarks } = req.body;

    try {
      // Fetch the overtime request
      const fetchResult = await pool.query(
        'SELECT * FROM overtime_requests WHERE id = $1',
        [req.params.id]
      );

      if (fetchResult.rows.length === 0) {
        return res.status(404).json({ error: 'Overtime request not found.' });
      }

      const overtimeRequest = fetchResult.rows[0];

      // UPDATE status, approved_by, approved_date
      const updateResult = await pool.query(
        `UPDATE overtime_requests
         SET status = $2,
             approved_by = $3,
             approved_date = CURRENT_DATE,
             remarks = COALESCE($4, remarks)
         WHERE id = $1
         RETURNING *`,
        [req.params.id, status, req.user.emp_id, remarks || null]
      );

      // Audit logging
      try {
        await pool.query(
          `INSERT INTO audit_trail
             (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
          [
            overtimeRequest.emp_id,
            status === 'Approved' ? 'OVERTIME_APPROVED' : 'OVERTIME_REJECTED',
            'overtime_request',
            overtimeRequest.overtime_id,
            JSON.stringify({ status, remarks, approved_by: req.user.emp_id }),
            req.user.emp_id,
          ]
        );
      } catch (auditError) {
        console.error('Error logging audit trail:', auditError);
      }

      res.json(updateResult.rows[0]);
    } catch (err) {
      console.error('PUT /overtime/:id/approve error:', err);
      res.status(500).json({ error: err.message });
    }
  }
);

// ---------------------------------------------------------------------------
// PUT /api/overtime/:id/actual-hours
// Record actual hours after overtime completion.
// Only allowed when status = 'Approved'.
// If compensation_type = 'CTO': auto-create a CTO Earn request.
// If compensation_type = 'Pay': explicitly set is_paid = false.
// ---------------------------------------------------------------------------
router.put('/:id/actual-hours', authenticate, async (req, res) => {
  const { actual_hours } = req.body;

  try {
    // Fetch the overtime request
    const fetchResult = await pool.query(
      'SELECT * FROM overtime_requests WHERE id = $1',
      [req.params.id]
    );

    if (fetchResult.rows.length === 0) {
      return res.status(404).json({ error: 'Overtime request not found.' });
    }

    const overtimeRequest = fetchResult.rows[0];

    // Validate status = 'Approved'
    if (overtimeRequest.status !== 'Approved') {
      return res.status(400).json({
        error: 'Actual hours can only be recorded on approved overtime requests.',
      });
    }

    // UPDATE actual_hours on the overtime record
    const updateResult = await pool.query(
      `UPDATE overtime_requests
       SET actual_hours = $2
       WHERE id = $1
       RETURNING *`,
      [req.params.id, actual_hours]
    );

    const updatedRecord = updateResult.rows[0];

    if (overtimeRequest.compensation_type === 'CTO') {
      // Generate a cto_id: CTO{empNum}{timestamp}
      const timestamp = Date.now().toString().slice(-8);
      const empNum = overtimeRequest.emp_id.split('-').pop();
      const cto_id = `CTO${empNum}${timestamp}`;

      // INSERT into cto_requests
      await pool.query(
        `INSERT INTO cto_requests
           (cto_id, emp_id, overtime_reference, hours_earned, request_type,
            request_date, reason, status, created_at)
         VALUES ($1, $2, $3, $4, 'Earn', CURRENT_DATE, 'Auto-generated from overtime', 'Pending', NOW())`,
        [
          cto_id,
          overtimeRequest.emp_id,
          overtimeRequest.overtime_id,
          actual_hours,
        ]
      );

      // UPDATE converted_to_cto = true on the overtime record
      await pool.query(
        `UPDATE overtime_requests
         SET converted_to_cto = true
         WHERE id = $1`,
        [req.params.id]
      );
    } else if (overtimeRequest.compensation_type === 'Pay') {
      // Explicitly set is_paid = false (already default, but set it explicitly)
      await pool.query(
        `UPDATE overtime_requests
         SET is_paid = false
         WHERE id = $1`,
        [req.params.id]
      );
    }

    // Return the updated record (re-fetch to get latest state)
    const finalResult = await pool.query(
      'SELECT * FROM overtime_requests WHERE id = $1',
      [req.params.id]
    );

    res.json(finalResult.rows[0]);
  } catch (err) {
    console.error('PUT /overtime/:id/actual-hours error:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
