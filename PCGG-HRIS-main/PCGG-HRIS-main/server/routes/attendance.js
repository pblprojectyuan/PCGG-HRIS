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
const { HR_ROLES, isHR } = require('../middleware/access');
const {
  WFH_SOURCE,
  getManilaTimeString,
  determineStatus,
  getCurrentShift,
  getTodayAttendance,
  getWfhTodayStatus,
  assertCanClockIn,
  assertCanClockOut,
} = require('../utils/wfh-attendance');

async function logWfhAudit(empId, action, entityId, details, performedBy) {
  try {
    await pool.query(
      `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
      [empId, action, 'attendance', entityId, JSON.stringify(details), performedBy]
    );
  } catch (auditError) {
    console.error('Error logging audit trail:', auditError);
  }
}

// GET /api/attendance?emp_id=PCGG-2024-001&month=2024-11
// GET /api/attendance?emp_id=PCGG-2024-001&date=2026-04-30
router.get('/', authenticate, async (req, res) => {
  try {
    let query = 'SELECT a.* FROM attendance a';
    const params = [];
    let paramCount = 0;
    
    // SECURITY: Department Supervisors can only see their department's attendance
    if (req.user.role === 'Department Supervisor') {
      query += ' JOIN employees e ON a.emp_id = e.emp_id WHERE e.department = $1';
      paramCount++;
      params.push(req.user.department);
    } else if (!isHR(req.user) && req.user.role !== 'Payroll Officer') {
      query += ' WHERE 1=1';
      paramCount++;
      query += ` AND a.emp_id = $${paramCount}`;
      params.push(req.user.emp_id);
    } else {
      query += ' WHERE 1=1';
    }

    if (req.query.emp_id) {
      if (!isHR(req.user) && req.user.role !== 'Payroll Officer' && req.query.emp_id !== req.user.emp_id) {
        return res.status(403).json({ error: 'Access denied.' });
      }
      paramCount++;
      query += ` AND a.emp_id = $${paramCount}`;
      params.push(req.query.emp_id);
    }

    if (req.query.month) {
      paramCount++;
      query += ` AND TO_CHAR(a.date, 'YYYY-MM') = $${paramCount}`;
      params.push(req.query.month);
    }

    // Exact date filter (used by DTR correction lookup)
    if (req.query.date) {
      paramCount++;
      query += ` AND a.date = $${paramCount}`;
      params.push(req.query.date);
    }

    query += ' ORDER BY a.date DESC, a.time_in DESC';

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error('GET /attendance error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});


// GET /api/attendance/wfh/today — Friday WFH clock status for logged-in employee
router.get('/wfh/today', authenticate, async (req, res) => {
  try {
    const status = await getWfhTodayStatus(req.user.emp_id);
    res.json(status);
  } catch (err) {
    console.error('GET /attendance/wfh/today error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/attendance/wfh/clock-in
router.post('/wfh/clock-in', authenticate, async (req, res) => {
  const empId = req.user.emp_id;
  const now = new Date();

  try {
    const status = await assertCanClockIn(empId, now);
    const timeIn = getManilaTimeString(now);
    const shift = await getCurrentShift(empId);
    const attendanceStatus = determineStatus(timeIn, shift);
    const date = status.date;

    let record;
    const existing = await getTodayAttendance(empId, date);

    if (existing) {
      const result = await pool.query(
        `UPDATE attendance
         SET time_in = $1, status = $2, source = $3
         WHERE id = $4
         RETURNING *`,
        [timeIn, attendanceStatus, WFH_SOURCE, existing.id]
      );
      record = result.rows[0];
    } else {
      const log_id = `WFH${Date.now()}`;
      const result = await pool.query(
        `INSERT INTO attendance (log_id, emp_id, date, time_in, time_out, status, source)
         VALUES ($1, $2, $3::date, $4, NULL, $5, $6)
         RETURNING *`,
        [log_id, empId, date, timeIn, attendanceStatus, WFH_SOURCE]
      );
      record = result.rows[0];
    }

    await logWfhAudit(
      empId,
      'WFH_CLOCK_IN',
      record.id.toString(),
      { date, time_in: timeIn, status: attendanceStatus, source: WFH_SOURCE },
      empId
    );

    const updated = await getWfhTodayStatus(empId, now);
    res.status(201).json({ ...updated, record });
  } catch (err) {
    console.error('POST /attendance/wfh/clock-in error:', err);
    const code = err.status || 500;
    res.status(code).json({ error: err.message });
  }
});

// POST /api/attendance/wfh/clock-out
router.post('/wfh/clock-out', authenticate, async (req, res) => {
  const empId = req.user.emp_id;
  const now = new Date();

  try {
    const status = await assertCanClockOut(empId, now);
    const timeOut = getManilaTimeString(now);
    const record = status.record;

    const result = await pool.query(
      `UPDATE attendance SET time_out = $1 WHERE id = $2 RETURNING *`,
      [timeOut, record.id]
    );
    const updatedRecord = result.rows[0];

    await logWfhAudit(
      empId,
      'WFH_CLOCK_OUT',
      updatedRecord.id.toString(),
      { date: status.date, time_out: timeOut, source: WFH_SOURCE },
      empId
    );

    const updated = await getWfhTodayStatus(empId, now);
    res.json({ ...updated, record: updatedRecord });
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
    const log_id = `ATT${Date.now()}`;

    const result = await pool.query(
      `INSERT INTO attendance (log_id, emp_id, date, time_in, time_out, status, source)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [log_id, emp_id, date, time_in, time_out, status, source || 'ZKTeco Biometrics']
    );

    // Audit logging
    try {
      const attendanceRecord = result.rows[0];
      await pool.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          emp_id,
          'ATTENDANCE_LOGGED',
          'attendance',
          attendanceRecord.id.toString(),
          JSON.stringify({ date, time_in, time_out, source: source || 'ZKTeco Biometrics' }),
          req.user.emp_id
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('POST /attendance error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// DELETE /api/attendance/bulk?date=2026-08-31
// DELETE /api/attendance/bulk?month=2026-08
// HR only — clears simulated/test attendance data for a specific date or month
router.delete(
  '/bulk',
  authenticate,
  requireRole(...HR_ROLES),
  async (req, res) => {
    const { date, month } = req.query;

    if (!date && !month) {
      return res.status(400).json({ error: 'Provide either date (YYYY-MM-DD) or month (YYYY-MM) query param.' });
    }

    try {
      let filterQuery, params;

      if (date) {
        filterQuery = 'date = $1';
        params = [date];
      } else {
        filterQuery = `TO_CHAR(date, 'YYYY-MM') = $1`;
        params = [month];
      }

      await pool.query('BEGIN');

      const attendanceResult = await pool.query(
        `SELECT id FROM attendance WHERE ${filterQuery}`,
        params
      );
      const attendanceIds = attendanceResult.rows.map(row => row.id);

      let dtrCorrectionsDeleted = 0;
      let count = 0;

      if (attendanceIds.length > 0) {
        const dtrDelete = await pool.query(
          'DELETE FROM dtr_corrections WHERE attendance_id = ANY($1::int[])',
          [attendanceIds]
        );
        dtrCorrectionsDeleted = dtrDelete.rowCount;

        const deleteResult = await pool.query(
          'DELETE FROM attendance WHERE id = ANY($1::int[]) RETURNING id',
          [attendanceIds]
        );
        count = deleteResult.rowCount;
      }

      // Audit log
      try {
        await pool.query(
          `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
          [
            null,
            'ATTENDANCE_BULK_DELETED',
            'attendance',
            date || month,
            JSON.stringify({ date, month, records_deleted: count, dtr_corrections_deleted: dtrCorrectionsDeleted }),
            req.user.emp_id
          ]
        );
      } catch (auditErr) {
        console.error('Audit error:', auditErr.message);
      }

      await pool.query('COMMIT');

      res.json({ deleted: count, dtr_corrections_deleted: dtrCorrectionsDeleted, date, month });
    } catch (err) {
      try {
        await pool.query('ROLLBACK');
      } catch (rollbackErr) {
        console.error('Attendance bulk delete rollback error:', rollbackErr.message);
      }
      console.error('DELETE /attendance/bulk error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// DELETE /api/attendance/:id — delete a single record (HR only)
router.delete(
  '/:id',
  authenticate,
  requireRole(...HR_ROLES),
  async (req, res) => {
    try {
      await pool.query('BEGIN');

      const dtrDelete = await pool.query(
        'DELETE FROM dtr_corrections WHERE attendance_id = $1',
        [req.params.id]
      );

      const result = await pool.query(
        'DELETE FROM attendance WHERE id = $1 RETURNING *',
        [req.params.id]
      );

      if (result.rowCount === 0) {
        await pool.query('ROLLBACK');
        return res.status(404).json({ error: 'Attendance record not found.' });
      }

      await pool.query('COMMIT');

      res.json({ deleted: true, dtr_corrections_deleted: dtrDelete.rowCount, record: result.rows[0] });
    } catch (err) {
      try {
        await pool.query('ROLLBACK');
      } catch (rollbackErr) {
        console.error('Attendance delete rollback error:', rollbackErr.message);
      }
      console.error('DELETE /attendance/:id error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

module.exports = router;
