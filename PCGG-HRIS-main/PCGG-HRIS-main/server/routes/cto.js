/**
 * CTO (Compensatory Time-Off) Routes
 *
 * GET  /api/cto/balance/:emp_id       — Get CTO balance (auto-creates if missing)
 * GET  /api/cto/requests              — List CTO requests (scoped by role)
 * POST /api/cto/requests              — File a new CTO request
 * PUT  /api/cto/requests/:id/approve  — Approve or reject a CTO request
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');

// GET /api/cto/balance/:emp_id
router.get('/balance/:emp_id', authenticate, async (req, res) => {
  const { emp_id } = req.params;

  // Ownership check: employees can only see their own balance
  if (
    req.user.emp_id !== emp_id &&
    !['Super Administrator', 'HR Administrator'].includes(req.user.role)
  ) {
    return res.status(403).json({ error: 'Access denied.' });
  }

  try {
    // Auto-create balance record with 0 hours if none exists
    await pool.query(
      `INSERT INTO cto_balances (emp_id, balance_hours, updated_at)
       VALUES ($1, 0, NOW())
       ON CONFLICT (emp_id) DO NOTHING`,
      [emp_id]
    );

    const result = await pool.query(
      'SELECT * FROM cto_balances WHERE emp_id = $1',
      [emp_id]
    );

    res.json(result.rows[0]);
  } catch (err) {
    console.error('GET /cto/balance/:emp_id error:', err);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/cto/requests?emp_id=...&status=...
router.get('/requests', authenticate, async (req, res) => {
  try {
    let query = `
      SELECT
        cr.*,
        e.first_name || ' ' || e.last_name AS employee_name,
        e.department,
        a.first_name || ' ' || a.last_name AS approver_name
      FROM cto_requests cr
      JOIN employees e ON cr.emp_id = e.emp_id
      LEFT JOIN employees a ON cr.approved_by = a.emp_id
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
      query += ` WHERE cr.emp_id = $${paramCount}`;
      params.push(req.user.emp_id);
    } else {
      query += ' WHERE 1=1';
    }

    if (req.query.emp_id) {
      paramCount++;
      query += ` AND cr.emp_id = $${paramCount}`;
      params.push(req.query.emp_id);
    }

    if (req.query.status) {
      paramCount++;
      query += ` AND cr.status = $${paramCount}`;
      params.push(req.query.status);
    }

    query += ' ORDER BY cr.created_at DESC';

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error('GET /cto/requests error:', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/cto/requests
router.post('/requests', authenticate, async (req, res) => {
  const {
    emp_id,
    request_type,
    overtime_reference,
    hours_earned,
    hours_to_use,
    request_date,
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

  // Validate request_type
  if (!request_type || !['Earn', 'Use'].includes(request_type)) {
    return res.status(400).json({ error: 'request_type must be "Earn" or "Use".' });
  }

  try {
    // For "Use" requests: validate hours_to_use <= balance_hours
    if (request_type === 'Use') {
      if (!hours_to_use || hours_to_use <= 0) {
        return res.status(400).json({ error: 'hours_to_use is required for Use requests.' });
      }

      // Auto-create balance if missing, then fetch
      await pool.query(
        `INSERT INTO cto_balances (emp_id, balance_hours, updated_at)
         VALUES ($1, 0, NOW())
         ON CONFLICT (emp_id) DO NOTHING`,
        [emp_id]
      );

      const balanceResult = await pool.query(
        'SELECT balance_hours FROM cto_balances WHERE emp_id = $1',
        [emp_id]
      );

      const balance = parseFloat(balanceResult.rows[0].balance_hours);
      const requested = parseFloat(hours_to_use);

      if (requested > balance) {
        return res.status(400).json({
          error: `Insufficient CTO balance. Available hours: ${balance}`,
          available_hours: balance,
        });
      }
    }

    // Generate cto_id: CTO{empNum}{timestamp}
    const timestamp = Date.now().toString().slice(-8);
    const empNum = emp_id.split('-').pop();
    const cto_id = `CTO${empNum}${timestamp}`;

    const result = await pool.query(
      `INSERT INTO cto_requests
         (cto_id, emp_id, overtime_reference, hours_earned, hours_to_use,
          request_type, request_date, reason, remarks, status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7, CURRENT_DATE), $8, $9, 'Pending', NOW())
       RETURNING *`,
      [
        cto_id,
        emp_id,
        overtime_reference || null,
        hours_earned || null,
        hours_to_use || null,
        request_type,
        request_date || null,
        reason || null,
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
          'CTO_SUBMITTED',
          'cto_request',
          cto_id,
          JSON.stringify({ request_type, hours_earned, hours_to_use }),
          req.user.emp_id,
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('POST /cto/requests error:', err);
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/cto/requests/:id/approve
router.put(
  '/requests/:id/approve',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator', 'Department Supervisor'),
  async (req, res) => {
    const { status, remarks } = req.body;

    try {
      // Fetch the CTO request
      const fetchResult = await pool.query(
        'SELECT * FROM cto_requests WHERE id = $1',
        [req.params.id]
      );

      if (fetchResult.rows.length === 0) {
        return res.status(404).json({ error: 'CTO request not found.' });
      }

      const ctoRequest = fetchResult.rows[0];

      // UPDATE status, approved_by, approved_date
      const updateResult = await pool.query(
        `UPDATE cto_requests
         SET status = $2,
             approved_by = $3,
             approved_date = CURRENT_DATE,
             remarks = COALESCE($4, remarks)
         WHERE id = $1
         RETURNING *`,
        [req.params.id, status, req.user.emp_id, remarks || null]
      );

      // Apply balance side effects on Approved
      if (status === 'Approved') {
        if (ctoRequest.request_type === 'Earn' && ctoRequest.hours_earned) {
          await pool.query(
            `UPDATE cto_balances
             SET balance_hours = balance_hours + $2,
                 updated_at = NOW()
             WHERE emp_id = $1`,
            [ctoRequest.emp_id, ctoRequest.hours_earned]
          );
        } else if (ctoRequest.request_type === 'Use' && ctoRequest.hours_to_use) {
          await pool.query(
            `UPDATE cto_balances
             SET balance_hours = balance_hours - $2,
                 updated_at = NOW()
             WHERE emp_id = $1`,
            [ctoRequest.emp_id, ctoRequest.hours_to_use]
          );
        }
      }

      // Audit logging
      try {
        await pool.query(
          `INSERT INTO audit_trail
             (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
          [
            ctoRequest.emp_id,
            status === 'Approved' ? 'CTO_APPROVED' : 'CTO_REJECTED',
            'cto_request',
            ctoRequest.cto_id,
            JSON.stringify({ status, remarks, approved_by: req.user.emp_id }),
            req.user.emp_id,
          ]
        );
      } catch (auditError) {
        console.error('Error logging audit trail:', auditError);
      }

      res.json(updateResult.rows[0]);
    } catch (err) {
      console.error('PUT /cto/requests/:id/approve error:', err);
      res.status(500).json({ error: err.message });
    }
  }
);

module.exports = router;
