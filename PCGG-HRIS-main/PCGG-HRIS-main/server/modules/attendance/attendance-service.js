const { isHR } = require('../../middleware/access');
const { boundedRows } = require('../../utils/resource-limits');

function createAttendanceService(pool, wfh) {
  async function listAttendance(user, filters = {}) {
    let query = 'SELECT a.* FROM attendance a';
    const params = [];
    let paramCount = 0;

    // SECURITY: Department Supervisors can only see their department's attendance
    if (user.role === 'Department Supervisor') {
      query += ' JOIN employees e ON a.emp_id = e.emp_id WHERE e.department = $1';
      paramCount++;
      params.push(user.department);
    } else if (!isHR(user) && user.role !== 'Payroll Officer') {
      query += ' WHERE 1=1';
      paramCount++;
      query += ` AND a.emp_id = $${paramCount}`;
      params.push(user.emp_id);
    } else {
      query += ' WHERE 1=1';
    }

    if (filters.emp_id) {
      if (!isHR(user) && user.role !== 'Payroll Officer' && filters.emp_id !== user.emp_id) {
        const err = new Error('Access denied.');
        err.status = 403;
        throw err;
      }
      paramCount++;
      query += ` AND a.emp_id = $${paramCount}`;
      params.push(filters.emp_id);
    }

    if (filters.month) {
      paramCount++;
      query += ` AND TO_CHAR(a.date, 'YYYY-MM') = $${paramCount}`;
      params.push(filters.month);
    }

    // Exact date filter (used by DTR correction lookup)
    if (filters.date) {
      paramCount++;
      query += ` AND a.date = $${paramCount}`;
      params.push(filters.date);
    }

    query += ' AND a.archived_at IS NULL';
    query += ' ORDER BY a.date DESC, a.time_in DESC LIMIT 5001';
    const result = await pool.query(query, params);
    return boundedRows(result.rows, 5000, 'Attendance list');
  }

  async function getWfhStatus(empId) {
    return wfh.getWfhTodayStatus(empId);
  }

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

  async function clockIn(empId, now = new Date()) {
    const status = await wfh.assertCanClockIn(empId, now);
    const timeIn = wfh.getManilaTimeString(now);
    const shift = await wfh.getCurrentShift(empId);
    const attendanceStatus = wfh.determineStatus(timeIn, shift);
    const date = status.date;

    let record;
    const existing = await wfh.getTodayAttendance(empId, date);

    if (existing) {
      const result = await pool.query(
        `UPDATE attendance
         SET time_in = $1, status = $2, source = $3
         WHERE id = $4
         RETURNING *`,
        [timeIn, attendanceStatus, wfh.WFH_SOURCE, existing.id]
      );
      record = result.rows[0];
    } else {
      const logId = `WFH${Date.now()}`;
      const result = await pool.query(
        `INSERT INTO attendance (log_id, emp_id, date, time_in, time_out, status, source)
         VALUES ($1, $2, $3::date, $4, NULL, $5, $6)
         RETURNING *`,
        [logId, empId, date, timeIn, attendanceStatus, wfh.WFH_SOURCE]
      );
      record = result.rows[0];
    }

    await logWfhAudit(
      empId,
      'WFH_CLOCK_IN',
      record.id.toString(),
      { date, time_in: timeIn, status: attendanceStatus, source: wfh.WFH_SOURCE },
      empId
    );

    const updated = await wfh.getWfhTodayStatus(empId, now);
    return { ...updated, record };
  }

  async function clockOut(empId, now = new Date()) {
    const status = await wfh.assertCanClockOut(empId, now);
    const timeOut = wfh.getManilaTimeString(now);
    const record = status.record;

    const result = await pool.query(
      'UPDATE attendance SET time_out = $1 WHERE id = $2 RETURNING *',
      [timeOut, record.id]
    );
    const updatedRecord = result.rows[0];

    await logWfhAudit(
      empId,
      'WFH_CLOCK_OUT',
      updatedRecord.id.toString(),
      { date: status.date, time_out: timeOut, source: wfh.WFH_SOURCE },
      empId
    );

    const updated = await wfh.getWfhTodayStatus(empId, now);
    return { ...updated, record: updatedRecord };
  }

  async function createAttendance({ emp_id, date, time_in, time_out, status, source }, performedBy) {
    const logId = `ATT${Date.now()}`;
    const recordResult = await pool.query(
      `INSERT INTO attendance (log_id, emp_id, date, time_in, time_out, status, source)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [logId, emp_id, date, time_in, time_out, status, source || 'ZKTeco Biometrics']
    );
    const record = recordResult.rows[0];

    // Audit logging
    try {
      await pool.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          emp_id,
          'ATTENDANCE_LOGGED',
          'attendance',
          record.id.toString(),
          JSON.stringify({ date, time_in, time_out, source: source || 'ZKTeco Biometrics' }),
          performedBy,
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    return record;
  }

  // Records are archived, never hard-deleted (AGENTS.md §5). Approved DTR
  // corrections are archived together with their attendance row — nothing is
  // destroyed, and both stay recoverable for NAP-authorised review.
  async function bulkArchive({ date, month }, performedBy) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const filterQuery = date ? 'date = $1 AND archived_at IS NULL' : `TO_CHAR(date, 'YYYY-MM') = $1 AND archived_at IS NULL`;
      const filterValue = date || month;
      const attendanceResult = await client.query(
        `SELECT id FROM attendance WHERE ${filterQuery}`,
        [filterValue]
      );
      const attendanceIds = attendanceResult.rows.map(row => row.id);

      let dtrCorrectionsArchived = 0;
      let count = 0;

      if (attendanceIds.length > 0) {
        const dtrArchive = await client.query(
          `UPDATE dtr_corrections SET archived_at = NOW(), archived_by = $2
           WHERE attendance_id = ANY($1::int[]) AND archived_at IS NULL`,
          [attendanceIds, performedBy]
        );
        dtrCorrectionsArchived = dtrArchive.rowCount;

        const archiveResult = await client.query(
          `UPDATE attendance SET archived_at = NOW(), archived_by = $2
           WHERE id = ANY($1::int[]) AND archived_at IS NULL RETURNING id`,
          [attendanceIds, performedBy]
        );
        count = archiveResult.rowCount;
      }

      // Audit log
      await client.query('SAVEPOINT attendance_audit');
      try {
        await client.query(
          `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
          [
            null,
            'ATTENDANCE_BULK_ARCHIVED',
            'attendance',
            filterValue,
            JSON.stringify({ date, month, records_archived: count, dtr_corrections_archived: dtrCorrectionsArchived }),
            performedBy,
          ]
        );
      } catch (auditErr) {
        await client.query('ROLLBACK TO SAVEPOINT attendance_audit');
        console.error('Audit error:', auditErr.message);
      }

      await client.query('COMMIT');
      return { archived: count, dtr_corrections_archived: dtrCorrectionsArchived, date, month };
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackErr) {
        console.error('Attendance bulk delete rollback error:', rollbackErr.message);
      }
      throw err;
    } finally {
      client.release();
    }
  }

  async function archiveAttendance(id, performedBy) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const dtrArchive = await client.query(
        `UPDATE dtr_corrections SET archived_at = NOW(), archived_by = $2
         WHERE attendance_id = $1 AND archived_at IS NULL`,
        [id, performedBy]
      );
      const result = await client.query(
        `UPDATE attendance SET archived_at = NOW(), archived_by = $2
         WHERE id = $1 AND archived_at IS NULL RETURNING *`,
        [id, performedBy]
      );

      if (result.rowCount === 0) {
        await client.query('ROLLBACK');
        return null;
      }

      await client.query('COMMIT');
      return { archived: true, dtr_corrections_archived: dtrArchive.rowCount, record: result.rows[0] };
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackErr) {
        console.error('Attendance delete rollback error:', rollbackErr.message);
      }
      throw err;
    } finally {
      client.release();
    }
  }

  return {
    listAttendance,
    getWfhStatus,
    clockIn,
    clockOut,
    createAttendance,
    bulkArchive,
    archiveAttendance,
  };
}

module.exports = { createAttendanceService };
