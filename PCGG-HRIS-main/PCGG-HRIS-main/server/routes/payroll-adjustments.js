/**
 * Payroll Adjustments Routes
 *
 * GET    /api/payroll-adjustments?payroll_id=PAY-...   — List adjustments for a payroll record
 * POST   /api/payroll-adjustments                      — Create a new adjustment
 * PUT    /api/payroll-adjustments/:id                  — Update an adjustment
 * DELETE /api/payroll-adjustments/:id                  — Delete an adjustment
 *
 * After every write the route recalculates and persists the adjusted_net_pay
 * on the parent payroll_records row so the list page always shows the live figure.
 *
 * Access: Super Administrator, HR Administrator, Payroll Officer only.
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { createPayrollAdjustmentService } = require('../modules/compensation/payroll-adjustment-service');

const HR_ROLES = ['Super Administrator', 'HR Administrator', 'Payroll Officer'];
const payrollAdjustmentService = createPayrollAdjustmentService(pool);

// GET /api/payroll-adjustments?payroll_id=...
router.get('/', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  const { payroll_id } = req.query;
  if (!payroll_id) {
    return res.status(400).json({ error: 'payroll_id query param is required.' });
  }

  try {
    res.json(await payrollAdjustmentService.list(payroll_id));
  } catch (err) {
    console.error('GET /payroll-adjustments error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/payroll-adjustments
router.post('/', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    const adjustment = await payrollAdjustmentService.create(req.body, req.user);
    res.status(201).json(adjustment);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('POST /payroll-adjustments error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// PUT /api/payroll-adjustments/:id
router.put('/:id', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    const adjustment = await payrollAdjustmentService.update(req.params.id, req.body, req.user);
    res.json(adjustment);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('PUT /payroll-adjustments/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// PUT /api/payroll-adjustments/:id/archive — archive (never hard-delete, §5)
router.put('/:id/archive', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    res.json(await payrollAdjustmentService.archive(req.params.id, req.user));
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('PUT /payroll-adjustments/:id/archive error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

module.exports = router;
