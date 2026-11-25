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
const { createShiftChangeService } = require('../modules/attendance/shift-change-service');

const shiftChangeService = createShiftChangeService(pool);

router.use(authenticate, (req, res) => {
  res.status(410).json({ error: 'Shift change requests are temporarily retired.' });
});

// GET /api/shift-changes?status=...&change_type=...
router.get('/', authenticate, async (req, res) => {
  try {
    res.json(await shiftChangeService.list(req.user, req.query));
  } catch (err) {
    console.error('GET /shift-changes error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/shift-changes
router.post('/', authenticate, async (req, res) => {
  try {
    const result = await shiftChangeService.create(req.user, req.body);
    res.status(201).json(result);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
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
    try {
      const result = await shiftChangeService.decide(req.params.id, req.user, req.body);
      if (!result) return res.status(404).json({ error: 'Shift change request not found.' });
      res.json(result);
    } catch (err) {
      console.error('PUT /shift-changes/:id/approve error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

module.exports = router;
