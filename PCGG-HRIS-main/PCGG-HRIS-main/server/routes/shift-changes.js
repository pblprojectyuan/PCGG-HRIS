/**
 * Shift Change Request Routes
 *
 * GET  /api/shift-changes          — List shift change requests (scoped by role)
 * POST /api/shift-changes          — File a new shift change request
 * PUT  /api/shift-changes/:id/approve — Approve or reject a shift change request
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');

// GET /api/shift-changes?status=...&change_type=...
router.get('/', authenticate, async (req, res) => {
  try {
    let query = `
      SELECT
        scr.*,
        e.first_name || ' ' || e.last_name AS employee_name,
        e.department,
        a.first_name || ' ' || a.last_name AS approver_name,
        cs.shift_name AS current_shift_name,
        rs.shift_name AS requested_shift_name
      FROM shift_change_requests scr
      JOIN employees e ON scr.emp_id = e.emp_id
      LEFT JOIN employees a ON scr.approved_by = a.emp_id
      LEFT JOIN shift_templates cs ON scr.current_shift_id = cs.id
      LEFT JOIN shift_templates rs ON scr.requested_shift_id = rs.id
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
      query += ` WHERE scr.emp_id = $${paramCount}`;
      params.push(req.user.emp_id);
    } else {
      query += ' WHERE 1=1';
    }

    if (req.query.status) {
      paramCount++;
      query += ` AND scr.status = $${paramCount}`;
      params.push(req.query.status);
    }

    if (req.query.change_type) {
      paramCount++;
      query += ` AND scr.change_type = $${paramCount}`;
      params.push(req.query.change_type);
    }

    query += ' ORDER BY scr.created_at DESC';

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error('GET /shift-changes error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/shift-changes
router.post('/', authenticate, async (req, res) => {
  const {
    emp_id,
    current_shift_id,
    requested_shift_id,
    change_type,
    effective_date,
    end_date,
    reason,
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
  if (!current_shift_id) {
    return res.status(400).json({ error: 'current_shift_id is required.' });
  }
  if (!requested_shift_id) {
    return res.status(400).json({ error: 'requested_shift_id is required.' });
  }
  if (!effective_date) {
    return res.status(400).json({ error: 'effective_date is required.' });
  }
  if (!reason) {
    return res.status(400).json({ error: 'reason is required.' });
  }

  // Validate effective_date > TODAY
  // Use string comparison on YYYY-MM-DD format for reliability
  const todayStr = new Date().toISOString().split('T')[0]; // 'YYYY-MM-DD'
  // Normalize effective_date to YYYY-MM-DD string for comparison
  const effectiveDateStr = String(effective_date).split('T')[0];

  if (effectiveDateStr <= todayStr) {
    return res.status(400).json({ error: 'effective_date must be a future date.' });
  }

  // For Temporary change_type: validate end_date is provided
  const resolvedChangeType = change_type || 'Temporary';
  if (resolvedChangeType === 'Temporary' && !end_date) {
    return res.status(400).json({ error: 'end_date is required for Temporary shift changes.' });
  }

  try {
    // Generate request_id: SCR{empNum}{timestamp}
    const timestamp = Date.now().toString().slice(-8);
    const empNum = emp_id.split('-').pop();
    const request_id = `SCR${empNum}${timestamp}`;

    const result = await pool.query(
      `INSERT INTO shift_change_requests
         (request_id, emp_id, current_shift_id, requested_shift_id, change_type,
          effective_date, end_date, reason, remarks, status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'Pending', NOW())
       RETURNING *`,
      [
        request_id,
        emp_id,
        current_shift_id,
        requested_shift_id,
        resolvedChangeType,
        effective_date,
        end_date || null,
        reason,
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
          'SHIFT_CHANGE_SUBMITTED',
          'shift_change_request',
          request_id,
          JSON.stringify({ change_type: resolvedChangeType, requested_shift_id, effective_date }),
          req.user.emp_id,
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('POST /shift-changes error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// PUT /api/shift-changes/:id/approve
router.put(
  '/:id/approve',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator', 'Department Supervisor'),
  async (req, res) => {
    const { status, remarks } = req.body;

    try {
      // Fetch the shift change request
      const fetchResult = await pool.query(
        'SELECT * FROM shift_change_requests WHERE id = $1',
        [req.params.id]
      );

      if (fetchResult.rows.length === 0) {
        return res.status(404).json({ error: 'Shift change request not found.' });
      }

      const shiftChangeRequest = fetchResult.rows[0];

      // UPDATE status, approved_by, approved_date
      const updateResult = await pool.query(
        `UPDATE shift_change_requests
         SET status = $2,
             approved_by = $3,
             approved_date = CURRENT_DATE,
             remarks = COALESCE($4, remarks)
         WHERE id = $1
         RETURNING *`,
        [req.params.id, status, req.user.emp_id, remarks || null]
      );

      // On Approved: INSERT into employee_shifts
      if (status === 'Approved') {
        await pool.query(
          `INSERT INTO employee_shifts (emp_id, shift_id, effective_date, end_date, assigned_by, created_at)
           VALUES ($1, $2, $3, $4, $5, NOW())`,
          [
            shiftChangeRequest.emp_id,
            shiftChangeRequest.requested_shift_id,
            shiftChangeRequest.effective_date,
            shiftChangeRequest.end_date || null,
            req.user.emp_id,
          ]
        );
      }

      // Audit logging
      try {
        await pool.query(
          `INSERT INTO audit_trail
             (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
          [
            shiftChangeRequest.emp_id,
            status === 'Approved' ? 'SHIFT_CHANGE_APPROVED' : 'SHIFT_CHANGE_REJECTED',
            'shift_change_request',
            shiftChangeRequest.request_id,
            JSON.stringify({ status, remarks, approved_by: req.user.emp_id }),
            req.user.emp_id,
          ]
        );
      } catch (auditError) {
        console.error('Error logging audit trail:', auditError);
      }

      res.json(updateResult.rows[0]);
    } catch (err) {
      console.error('PUT /shift-changes/:id/approve error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

module.exports = router;
