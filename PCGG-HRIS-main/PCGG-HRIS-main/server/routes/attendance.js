/**
 * Attendance Routes
 * 
 * GET    /api/attendance            — Get attendance records (filters: emp_id, month, date, from+to)
 * GET    /api/attendance/months     — Months that hold attendance (newest first)
 * POST   /api/attendance            — Add new attendance record
 * PUT    /api/attendance/:id/status   — Set a record's status from the attendance status list (HR only)
 * PUT    /api/attendance/:id/archive  — Archive a single record + its DTR corrections (HR only)
 * PUT    /api/attendance/bulk-archive — Archive all records for a date or month (HR only)
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { HR_ROLES, isSuperAdmin, requireSuperAdmin } = require('../middleware/access');
const wfhAttendance = require('../utils/wfh-attendance');
const { createAttendanceService } = require('../modules/attendance/attendance-service');
const { createAttendanceCsvService } = require('../modules/attendance/attendance-csv-service');
const { createTimeClockService } = require('../modules/attendance/time-clock-service');
const multer = require('multer');

const { createAttendanceStatusService } = require('../modules/attendance/attendance-status-service');

const attendanceStatusService = createAttendanceStatusService(pool);
const attendanceService = createAttendanceService(pool);
const attendanceCsvService = createAttendanceCsvService(pool);
const timeClockService = createTimeClockService(pool, wfhAttendance);
const csvUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 4, fieldSize: 8 * 1024, parts: 6 } });

router.post('/csv-import', authenticate, requireRole(...HR_ROLES), (req, res, next) => {
  csvUpload.single('file')(req, res, error => {
    if (error) return res.status(400).json({ error: 'CSV upload must be a single file of at most 2 MiB.' });
    next();
  });
}, async (req, res) => {
  if (!req.file || !req.file.originalname.toLowerCase().endsWith('.csv')) {
    return res.status(400).json({ error: 'Select a CSV file.' });
  }
  try {
    res.status(201).json(await attendanceCsvService.importCsv(req.file.buffer, req.user.emp_id));
  } catch (error) {
    if (error.status === 400) return res.status(400).json({ error: error.message });
    console.error('POST /attendance/csv-import error:', error);
    res.status(500).json({ error: 'Attendance CSV import failed.' });
  }
});

// GET /api/attendance?emp_id=PCGG-2024-001&month=2024-11
// GET /api/attendance?emp_id=PCGG-2024-001&date=2026-04-30
// GET /api/attendance?from=2026-10-01&to=2026-10-15   (window <= 31 days)
router.get('/', authenticate, async (req, res) => {
  try {
    res.json(await attendanceService.listAttendance(req.user, req.query));
  } catch (err) {
    if (err.status === 413 && err.code === 'RESOURCE_LIMIT') {
      return res.status(413).json({ error: err.message, code: 'RESOURCE_LIMIT' });
    }
    if (err.status === 400) return res.status(400).json({ error: err.message, code: err.code });
    if (err.status === 403) return res.status(403).json({ error: err.message });
    // Pool/concurrency backpressure (utils/resource-config capacityError): a
    // retryable 503, not a server fault.
    if (err.status === 503) {
      res.set('Retry-After', '5');
      return res.status(503).json({ error: err.message, code: 'UNAVAILABLE' });
    }
    console.error('GET /attendance error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/attendance/months[?emp_id=] — months that hold attendance, newest first
router.get('/months', authenticate, async (req, res) => {
  try {
    res.json(await attendanceService.listMonths(req.user, req.query));
  } catch (err) {
    if (err.status === 403) return res.status(403).json({ error: err.message, code: 'FORBIDDEN' });
    if (err.status === 503) {
      res.set('Retry-After', '5');
      return res.status(503).json({ error: err.message, code: 'UNAVAILABLE' });
    }
    console.error('GET /attendance/months error:', err);
    res.status(500).json({ error: 'An internal server error occurred.', code: 'INTERNAL' });
  }
});

// GET /api/attendance/wfh/today — WFH clock status for logged-in employee
router.get('/wfh/today', authenticate, async (req, res) => {
  try {
    res.json(await timeClockService.getTodayStatus(req.user.emp_id, 'wfh', undefined, undefined, isSuperAdmin(req.user)));
  } catch (err) {
    sendClockError(res, err, 'GET /attendance/wfh/today');
  }
});

// Clock policy rejections (outside the Friday window, already clocked in, …) are
// client-safe 4xx messages; anything else is logged and returned generically
// so database/internal error text never reaches the client (AGENTS.md §4).
function sendClockError(res, err, label) {
  if (err.status >= 400 && err.status < 500) return res.status(err.status).json({ error: err.message });
  if (err.status === 503) {
    res.set('Retry-After', '5');
    return res.status(503).json({ error: err.message, code: 'UNAVAILABLE' });
  }
  console.error(`${label} error:`, err);
  return res.status(500).json({ error: 'An internal server error occurred.' });
}

// POST /api/attendance/wfh/clock-in
router.post('/wfh/clock-in', authenticate, async (req, res) => {
  try {
    const result = await timeClockService.clockIn(req.user.emp_id, 'wfh', undefined, isSuperAdmin(req.user));
    res.status(201).json(result);
  } catch (err) {
    sendClockError(res, err, 'POST /attendance/wfh/clock-in');
  }
});

// POST /api/attendance/wfh/clock-out
router.post('/wfh/clock-out', authenticate, async (req, res) => {
  try {
    res.json(await timeClockService.clockOut(req.user.emp_id, 'wfh', undefined, isSuperAdmin(req.user)));
  } catch (err) {
    sendClockError(res, err, 'POST /attendance/wfh/clock-out');
  }
});

router.get('/clock/today', authenticate, async (req, res) => {
  try {
    res.json(await timeClockService.getTodayStatus(req.user.emp_id, 'regular', undefined, undefined, isSuperAdmin(req.user)));
  } catch (err) {
    sendClockError(res, err, 'GET /attendance/clock/today');
  }
});

router.post('/clock/clock-in', authenticate, async (req, res) => {
  try {
    res.status(201).json(await timeClockService.clockIn(req.user.emp_id, 'regular', undefined, isSuperAdmin(req.user)));
  } catch (err) {
    sendClockError(res, err, 'POST /attendance/clock/clock-in');
  }
});

router.post('/clock/clock-out', authenticate, async (req, res) => {
  try {
    res.json(await timeClockService.clockOut(req.user.emp_id, 'regular', undefined, isSuperAdmin(req.user)));
  } catch (err) {
    sendClockError(res, err, 'POST /attendance/clock/clock-out');
  }
});

router.put('/clock/records/:id', authenticate, requireSuperAdmin, async (req, res) => {
  try {
    res.json(await timeClockService.editRecord(req.user.emp_id, req.params.id,
      req.body.mode || 'regular', req.body.time_in, req.body.time_out));
  } catch (err) {
    sendClockError(res, err, 'PUT /attendance/clock/records/:id');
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
    let resolvedStatus = status;
    if (status !== undefined && status !== null && status !== '') {
      resolvedStatus = await attendanceStatusService.resolveAssignable(status);
      if (!resolvedStatus) {
        return res.status(400).json({ error: 'Unknown attendance status. Choose one from the attendance status list.' });
      }
    }
    const record = await attendanceService.createAttendance(
      { emp_id, date, time_in, time_out, status: resolvedStatus, source },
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
      if (err.status === 400) return res.status(400).json({ error: err.message, code: err.code });
      console.error('PUT /attendance/bulk-archive error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// PUT /api/attendance/:id/status — set a record's status (HR roles only)
router.put('/:id/status', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    if (!/^\d+$/.test(req.params.id)) return res.status(404).json({ error: 'Attendance record not found.' });
    const status = await attendanceStatusService.resolveAssignable(req.body?.status);
    if (!status) {
      return res.status(400).json({ error: 'Unknown attendance status. Choose one from the attendance status list.' });
    }
    if (status === 'Late') {
      return res.status(400).json({ error: '"Late" is calculated from the time-in and cannot be set by hand.' });
    }
    const record = await attendanceService.updateStatus(Number(req.params.id), status, req.user.emp_id);
    if (!record) return res.status(404).json({ error: 'Attendance record not found.' });
    res.json(record);
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message });
    console.error('PUT /attendance/:id/status error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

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
