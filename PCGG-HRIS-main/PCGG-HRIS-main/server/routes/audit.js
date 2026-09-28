/**
 * Audit Trail Routes (legacy audit_logs table)
 *
 * GET  /api/audit    — Get all audit logs (HR only)
 * POST /api/audit    — Add audit log entry (HR / Payroll only, server-trusted actor)
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { HR_ROLES, PAYROLL_ROLES } = require('../middleware/access');

// GET /api/audit
router.get('/', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM audit_logs ORDER BY timestamp DESC'
    );
    res.json(result.rows);
  } catch (err) {
    console.error('GET /audit error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/audit
router.post('/', authenticate, requireRole(...PAYROLL_ROLES), async (req, res) => {
  const { action, target, timestamp, ip } = req.body;
  const emp_id = req.user.emp_id;

  if (!action || typeof action !== 'string' || action.length > 200) {
    return res.status(400).json({ error: 'A valid action is required.' });
  }

  try {
    const countResult = await pool.query('SELECT COUNT(*) FROM audit_logs');
    const nextNum = parseInt(countResult.rows[0].count, 10) + 1;
    const resolvedLogId = `LOG-${String(nextNum).padStart(6, '0')}`;

    const result = await pool.query(
      `INSERT INTO audit_logs (log_id, emp_id, action, target, timestamp, ip)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [
        resolvedLogId,
        emp_id,
        action.slice(0, 200),
        target ? String(target).slice(0, 500) : null,
        timestamp || new Date().toISOString(),
        ip || req.ip || null,
      ]
    );

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('POST /audit error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

module.exports = router;
