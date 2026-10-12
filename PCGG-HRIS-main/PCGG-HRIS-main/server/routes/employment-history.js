/**
 * Employment History Routes (Service Record)
 *
 * GET  /api/employment-history/:emp_id  — Get full history for an employee
 * POST /api/employment-history          — Manually add a history entry (HR only)
 */
const express = require('express');
const router  = express.Router();
const pool    = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');

const HR_ROLES = ['Super Administrator', 'HR Administrator'];

// ---------------------------------------------------------------------------
// GET /api/employment-history/:emp_id
// Returns all history entries for an employee, newest first.
// ---------------------------------------------------------------------------
router.get('/:emp_id', authenticate, async (req, res) => {
  try {
    // Employees can only see their own history; HR sees all
    const isHR = HR_ROLES.includes(req.user.role);
    if (!isHR && req.user.emp_id !== req.params.emp_id) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    const result = await pool.query(
      `SELECT
         eh.*,
         e.first_name AS recorded_by_first,
         e.last_name  AS recorded_by_last
       FROM employment_history eh
       LEFT JOIN employees e ON e.emp_id = eh.recorded_by
       WHERE eh.emp_id = $1
       ORDER BY eh.effective_date DESC, eh.created_at DESC`,
      [req.params.emp_id]
    );

    res.json(result.rows);
  } catch (err) {
    console.error('GET /employment-history/:emp_id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// POST /api/employment-history — Manually add a note or correction (HR only)
// ---------------------------------------------------------------------------
router.post(
  '/',
  authenticate,
  requireRole(...HR_ROLES),
  async (req, res) => {
    const { emp_id, change_type, old_value, new_value, effective_date, notes } = req.body;

    if (!emp_id)       return res.status(400).json({ error: 'emp_id is required.' });
    if (!change_type)  return res.status(400).json({ error: 'change_type is required.' });
    if (!new_value)    return res.status(400).json({ error: 'new_value is required.' });

    try {
      const result = await pool.query(
        `INSERT INTO employment_history
           (emp_id, change_type, old_value, new_value, effective_date, notes, recorded_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [
          emp_id,
          change_type,
          old_value ? JSON.stringify(old_value) : null,
          JSON.stringify(new_value),
          effective_date || new Date().toISOString().split('T')[0],
          notes || null,
          req.user.emp_id
        ]
      );

      res.status(201).json(result.rows[0]);
    } catch (err) {
      console.error('POST /employment-history error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

module.exports = router;
