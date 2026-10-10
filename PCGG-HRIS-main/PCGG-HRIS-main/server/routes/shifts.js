/**
 * Flexible Shifts Management Routes
 *
 * Manages shift templates and employee shift assignments.
 * Static sub-paths (/templates, /assignments, /current/:emp_id) are registered
 * BEFORE any /:id routes to avoid Express path conflicts.
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { createShiftTemplateService } = require('../modules/attendance/shift-template-service');
const { createShiftAssignmentService } = require('../modules/attendance/shift-assignment-service');

const ADMIN_ROLES = ['Super Administrator', 'HR Administrator'];
const shiftTemplateService = createShiftTemplateService(pool);
const shiftAssignmentService = createShiftAssignmentService(pool);

// ---------------------------------------------------------------------------
// GET /api/shifts/templates — List shift templates
// Query params: active_only (boolean)
router.get('/templates', authenticate, async (req, res) => {
  try {
    res.json(await shiftTemplateService.list(req.query));
  } catch (err) {
    console.error('GET /shifts/templates error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// POST /api/shifts/templates — Create shift template
router.post('/templates', authenticate, requireRole(...ADMIN_ROLES), async (req, res) => {
  try {
    const result = await shiftTemplateService.create(req.body, req.user.emp_id);
    res.status(201).json(result);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A shift template with this shift_code already exists.' });
    }
    console.error('POST /shifts/templates error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// PUT /api/shifts/templates/:id — Update shift template
router.put('/templates/:id', authenticate, requireRole(...ADMIN_ROLES), async (req, res) => {
  try {
    const result = await shiftTemplateService.update(req.params.id, req.body, req.user.emp_id);
    if (!result) return res.status(404).json({ error: 'Shift template not found.' });
    res.json(result);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('PUT /shifts/templates/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// PUT /api/shifts/templates/:id/archive — Archive shift template
// Blocked if any employee assignments reference this template.
router.put('/templates/:id/archive', authenticate, requireRole(...ADMIN_ROLES), async (req, res) => {
  try {
    const result = await shiftTemplateService.archive(req.params.id, req.user.emp_id);
    if (!result) return res.status(404).json({ error: 'Shift template not found.' });
    res.json(result);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('PUT /shifts/templates/:id/archive error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/shifts/assignments — List shift assignments
// HR sees all; employees see own only.
// Query params: emp_id, date_from, date_to
router.get('/assignments', authenticate, async (req, res) => {
  try {
    res.json(await shiftAssignmentService.list(req.user, req.query));
  } catch (err) {
    console.error('GET /shifts/assignments error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/shifts/assignments — Assign shift to employee
// Runs overlap check before insert.
router.post('/assignments', authenticate, requireRole(...ADMIN_ROLES), async (req, res) => {
  try {
    const result = await shiftAssignmentService.create(req.body, req.user.emp_id);
    res.status(201).json(result);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('POST /shifts/assignments error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// PUT /api/shifts/assignments/:id — Update shift assignment
router.put('/assignments/:id', authenticate, requireRole(...ADMIN_ROLES), async (req, res) => {
  try {
    const result = await shiftAssignmentService.update(req.params.id, req.body, req.user.emp_id);
    if (!result) return res.status(404).json({ error: 'Shift assignment not found.' });
    res.json(result);
  } catch (err) {
    console.error('PUT /shifts/assignments/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// PUT /api/shifts/assignments/:id/archive — Archive shift assignment
router.put('/assignments/:id/archive', authenticate, requireRole(...ADMIN_ROLES), async (req, res) => {
  try {
    const result = await shiftAssignmentService.archive(req.params.id, req.user.emp_id);
    if (!result) return res.status(404).json({ error: 'Shift assignment not found.' });
    res.json(result);
  } catch (err) {
    console.error('PUT /shifts/assignments/:id/archive error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/shifts/unassigned — Employees with no active shift assignment
// Returns active employees who have no current shift assignment.
router.get('/unassigned', authenticate, requireRole(...ADMIN_ROLES), async (req, res) => {
  try {
    res.json(await shiftAssignmentService.unassigned());
  } catch (err) {
    console.error('GET /shifts/unassigned error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/shifts/assignments/batch — Batch assign a shift to multiple employees
// Body: { shift_id, emp_ids: [], effective_date, end_date? }
// Skips employees who already have an overlapping assignment (returns skip list).
router.post('/assignments/batch', authenticate, requireRole(...ADMIN_ROLES), async (req, res) => {
  try {
    const result = await shiftAssignmentService.batchCreate(req.body, req.user.emp_id);
    res.status(201).json(result);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('POST /shifts/assignments/batch error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/shifts/calendar — Shift assignments for a given month
// Query params: year (YYYY), month (MM)
// Returns assignments active during that month with employee + shift info.
router.get('/calendar', authenticate, requireRole(...ADMIN_ROLES), async (req, res) => {
  try {
    res.json(await shiftAssignmentService.calendar(req.query));
  } catch (err) {
    console.error('GET /shifts/calendar error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/shifts/current/:emp_id — Get current active shift for an employee
// Returns the assignment where effective_date <= NOW() AND
// (end_date IS NULL OR end_date >= NOW()), joined with shift_template details.
// Returns null/empty object if no active assignment found.
router.get('/current/:emp_id', authenticate, async (req, res) => {
  try {
    res.json(await shiftAssignmentService.current(req.params.emp_id));
  } catch (err) {
    console.error('GET /shifts/current/:emp_id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

module.exports = router;
