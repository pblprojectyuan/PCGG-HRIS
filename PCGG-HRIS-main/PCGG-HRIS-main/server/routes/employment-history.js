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
const {
  createEmploymentHistoryService,
  EMPLOYMENT_HISTORY_HR_ROLES: HR_ROLES,
} = require('../modules/core-hr/employment-history-service');

const employmentHistoryService = createEmploymentHistoryService(pool);

// ---------------------------------------------------------------------------
// GET /api/employment-history/:emp_id
// Returns all history entries for an employee, newest first.
// ---------------------------------------------------------------------------
router.get('/:emp_id', authenticate, async (req, res) => {
  try {
    res.json(await employmentHistoryService.listByEmployee(req.user, req.params.emp_id));
  } catch (err) {
    if (err.status === 403) return res.status(403).json({ error: err.message });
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
    const { emp_id, change_type, new_value } = req.body;

    if (!emp_id)       return res.status(400).json({ error: 'emp_id is required.' });
    if (!change_type)  return res.status(400).json({ error: 'change_type is required.' });
    if (!new_value)    return res.status(400).json({ error: 'new_value is required.' });

    try {
      res.status(201).json(await employmentHistoryService.create(req.user, req.body));
    } catch (err) {
      console.error('POST /employment-history error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

module.exports = router;
