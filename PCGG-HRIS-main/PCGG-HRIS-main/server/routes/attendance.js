/**
 * Attendance Routes
 * 
 * GET    /api/attendance            — Get attendance records (filters: emp_id, month, date)
 * POST   /api/attendance            — Add new attendance record
 * DELETE /api/attendance/:id        — Delete a single attendance record (HR only)
 * DELETE /api/attendance/bulk       — Delete all records for a date or month (HR only)
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { HR_ROLES } = require('../middleware/access');
const wfhAttendance = require('../utils/wfh-attendance');
const { createAttendanceService } = require('../modules/attendance/attendance-service');

const attendanceService = createAttendanceService(pool, wfhAttendance);

// GET /api/attendance?emp_id=PCGG-2024-001&month=2024-11
// GET /api/attendance?emp_id=PCGG-2024-001&date=2026-04-30
router.get('/', authenticate, async (req, res) => {
  try {
    res.json(await attendanceService.listAttendance(req.user, req.query));
  } catch (err) {
    if (err.status === 413 && err.code === 'RESOURCE_LIMIT') {
      return res.status(413).json({ error: err.message, code: 'RESOURCE_LIMIT' });
    }
    if (err.status === 403) return res.status(403).json({ error: err.message });
    console.error('GET /attendance error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/attendance/wfh/today — Friday WFH clock status for logged-in employee
router.get('/wfh/today', authenticate, async (req, res) => {
  try {
    res.json(await attendanceService.getWfhStatus(req.user.emp_id));
  } catch (err) {
    console.error('GET /attendance/wfh/today error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/attendance/wfh/clock-in
router.post('/wfh/clock-in', authenticate, async (req, res) => {
  try {
    const result = await attendanceService.clockIn(req.user.emp_id, new Date());
    res.status(201).json(result);
  } catch (err) {
    console.error('POST /attendance/wfh/clock-in error:', err);
    const code = err.status || 500;
    res.status(code).json({ error: err.message });
  }
});

// POST /api/attendance/wfh/clock-out
router.post('/wfh/clock-out', authenticate, async (req, res) => {
  try {
    res.json(await attendanceService.clockOut(req.user.emp_id, new Date()));
  } catch (err) {
    console.error('POST /attendance/wfh/clock-out error:', err);
    const code = err.status || 500;
    res.status(code).json({ error: err.message });
  }
});

// POST /api/attendance
router.post('/', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  const { emp_id, date, time_in, time_out, status, source } = req.body;

  if (!emp_id || !date) {
    return res.status(400).json({ error: 'emp_id and date are required.' });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) {
    return res.status(400).json({ error: 'date must be YYYY-MM-DD.' });
  }

  try {
    const record = await attendanceService.createAttendance(
      { emp_id, date, time_in, time_out, status, source },
      req.user.emp_id
    );
    res.status(201).json(record);
  } catch (err) {
    console.error('POST /attendance error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// PUT /api/attendance/bulk-archive?date=2026-08-31
// PUT /api/attendance/bulk-archive?month=2026-08
// HR only — archives simulated/test attendance data for a specific date or
// month. Records are archived (soft delete), never destroyed (AGENTS.md §5).
router.put(
  '/bulk-archive',
  authenticate,
  requireRole(...HR_ROLES),
  async (req, res) => {
    const { date, month } = req.query;

    if (!date && !month) {
      return res.status(400).json({ error: 'Provide either date (YYYY-MM-DD) or month (YYYY-MM) query param.' });
    }

    try {
      res.json(await attendanceService.bulkArchive({ date, month }, req.user.emp_id));
    } catch (err) {
      console.error('PUT /attendance/bulk-archive error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// PUT /api/attendance/:id/archive — archive a single record (HR only)
router.put(
  '/:id/archive',
  authenticate,
  requireRole(...HR_ROLES),
  async (req, res) => {
    try {
      const result = await attendanceService.archiveAttendance(req.params.id, req.user.emp_id);
      if (!result) {
        return res.status(404).json({ error: 'Attendance record not found.' });
      }
      res.json(result);
    } catch (err) {
      console.error('PUT /attendance/:id/archive error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

module.exports = router;
