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
const { createOvertimeService } = require('../modules/attendance/overtime-service');

const overtimeService = createOvertimeService(pool);

// ---------------------------------------------------------------------------
// GET /api/overtime
// Scope by role: employees see own, Department Supervisors see department,
// HR/Super Admin see all.
// Supports query params: status, overtime_date_from, overtime_date_to,
// compensation_type
// ---------------------------------------------------------------------------
router.get('/', authenticate, async (req, res) => {
  try {
    res.json(await overtimeService.listRequests(req.user, req.query));
  } catch (err) {
    console.error('GET /overtime error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// POST /api/overtime
// File a new overtime request.
// ---------------------------------------------------------------------------
router.post('/', authenticate, async (req, res) => {
  try {
    const request = await overtimeService.createRequest(req.user, req.body);
    res.status(201).json(request);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('POST /overtime error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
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
      res.json(await overtimeService.listPayrollPending());
    } catch (err) {
      console.error('GET /overtime/payroll-pending error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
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
    try {
      const request = await overtimeService.reviewRequest(req.params.id, req.user, req.body);
      if (!request) return res.status(404).json({ error: 'Overtime request not found.' });
      res.json(request);
    } catch (err) {
      console.error('PUT /overtime/:id/approve error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// ---------------------------------------------------------------------------
// PUT /api/overtime/:id/actual-hours
// Record actual hours after overtime completion.
// Only allowed when status = 'Approved'.
// compensation_type is always 'Pay' (CTO Filing has been removed) — explicitly
// set is_paid = false so it is picked up by /overtime/payroll-pending.
// ---------------------------------------------------------------------------
router.put('/:id/actual-hours', authenticate, async (req, res) => {
  try {
    const record = await overtimeService.recordActualHours(req.params.id, req.user, req.body.actual_hours);
    if (!record) return res.status(404).json({ error: 'Overtime request not found.' });
    res.json(record);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('PUT /overtime/:id/actual-hours error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

module.exports = router;
