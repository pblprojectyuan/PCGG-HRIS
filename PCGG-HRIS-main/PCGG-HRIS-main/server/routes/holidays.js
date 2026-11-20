/**
 * Holidays & Work Suspensions Routes
 *
 * Manages public holidays and work suspension announcements.
 * Integrates with attendance (paid non-working days) and payroll (holiday pay).
 *
 * IMPORTANT: Static sub-paths (/suspensions, /check/:date) are registered
 * BEFORE the dynamic /:id route to prevent Express from matching them as IDs.
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { createHolidayService } = require('../modules/attendance/holiday-service');

const holidayService = createHolidayService(pool);

// ---------------------------------------------------------------------------
// GET /api/holidays — List holidays
// Query params: year, type, date_from, date_to
// ---------------------------------------------------------------------------
router.get('/', authenticate, async (req, res) => {
  try {
    res.json(await holidayService.listHolidays(req.query));
  } catch (err) {
    console.error('GET /holidays error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// GET /api/holidays/suspensions — List work suspensions
// Query params: year
// NOTE: Must be registered BEFORE /:id to avoid Express matching "suspensions" as an id
// ---------------------------------------------------------------------------
router.get('/suspensions', authenticate, async (req, res) => {
  try {
    res.json(await holidayService.listSuspensions(req.query));
  } catch (err) {
    console.error('GET /holidays/suspensions error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// GET /api/holidays/check/:date — Check if a date is a holiday or suspension
// Returns: { is_holiday: bool, is_suspension: bool, holiday_type: string | null }
// Used by the attendance system to mark paid non-working days.
// NOTE: Must be registered BEFORE /:id to avoid Express matching "check" as an id
// ---------------------------------------------------------------------------
router.get('/check/:date', authenticate, async (req, res) => {
  try {
    res.json(await holidayService.checkDate(req.params.date));
  } catch (err) {
    console.error('GET /holidays/check/:date error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// POST /api/holidays — Create a holiday
// ---------------------------------------------------------------------------
router.post(
  '/',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    try {
      const holiday = await holidayService.createHoliday(req.body, req.user.emp_id);
      res.status(201).json(holiday);
    } catch (err) {
      if (err.status === 400) return res.status(400).json({ error: err.message });
      // Unique constraint violation on holiday_date
      if (err.code === '23505') {
        return res.status(409).json({ error: 'A holiday already exists on this date.' });
      }
      console.error('POST /holidays error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// ---------------------------------------------------------------------------
// POST /api/holidays/suspensions — Create a work suspension
// NOTE: Must be registered BEFORE /:id to avoid Express matching "suspensions" as an id
// ---------------------------------------------------------------------------
router.post(
  '/suspensions',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    try {
      const suspension = await holidayService.createSuspension(req.body, req.user.emp_id);
      res.status(201).json(suspension);
    } catch (err) {
      if (err.status === 400) return res.status(400).json({ error: err.message });
      console.error('POST /holidays/suspensions error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// ---------------------------------------------------------------------------
// PUT /api/holidays/suspensions/:id/archive — Archive a work suspension
// NOTE: Must be registered BEFORE /:id to avoid Express matching "suspensions" as an id
// ---------------------------------------------------------------------------
router.put(
  '/suspensions/:id/archive',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    try {
      const result = await holidayService.archiveSuspension(req.params.id, req.user.emp_id);
      if (!result) return res.status(404).json({ error: 'Work suspension not found.' });
      res.json(result);
    } catch (err) {
      console.error('PUT /holidays/suspensions/:id/archive error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// ---------------------------------------------------------------------------
// PUT /api/holidays/:id — Update a holiday
// ---------------------------------------------------------------------------
router.put(
  '/:id',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    try {
      const holiday = await holidayService.updateHoliday(req.params.id, req.body, req.user.emp_id);
      if (!holiday) return res.status(404).json({ error: 'Holiday not found.' });
      res.json(holiday);
    } catch (err) {
      if (err.status === 400) return res.status(400).json({ error: err.message });
      // Unique constraint violation on holiday_date
      if (err.code === '23505') {
        return res.status(409).json({ error: 'A holiday already exists on this date.' });
      }
      console.error('PUT /holidays/:id error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// ---------------------------------------------------------------------------
// PUT /api/holidays/:id/archive — Archive a holiday
// ---------------------------------------------------------------------------
router.put(
  '/:id/archive',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    try {
      const result = await holidayService.archiveHoliday(req.params.id, req.user.emp_id);
      if (!result) return res.status(404).json({ error: 'Holiday not found.' });
      res.json(result);
    } catch (err) {
      console.error('PUT /holidays/:id/archive error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

module.exports = router;
