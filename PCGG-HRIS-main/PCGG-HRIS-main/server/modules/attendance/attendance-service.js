const { isHR } = require('../../middleware/access');
const { boundedRows } = require('../../utils/resource-limits');

// Result budgets (docs/api/openapi.yaml "Availability limits"). A query bounded
// to a short date window is bounded by headcount x days, so it may return more
// rows than an open-ended one: an org-wide month at 400 staff is ~8,800 rows.
const ATTENDANCE_MAX_ROWS = 5000;
const ATTENDANCE_WINDOW_MAX_ROWS = 20000;
const ATTENDANCE_MAX_WINDOW_DAYS = 31;

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

function validationError(message) {
  const err = new Error(message);
  err.status = 400;
  err.code = 'VALIDATION_FAILED';
  return err;
}

function dayNumber(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
}

// Role scope shared by list and month-index queries. Returns the FROM/WHERE
// prefix plus its bound parameters.
function scopedAttendanceQuery(user, select) {
  if (user.role === 'Department Supervisor') {
    return {
      sql: `SELECT ${select} FROM attendance a JOIN employees e ON a.emp_id = e.emp_id WHERE e.department = $1`,
      params: [user.department],
    };
  }
  if (!isHR(user) && user.role !== 'Payroll Officer') {
    return { sql: `SELECT ${select} FROM attendance a WHERE a.emp_id = $1`, params: [user.emp_id] };
  }
  return { sql: `SELECT ${select} FROM attendance a WHERE 1=1`, params: [] };
}

function createAttendanceService(pool) {
  async function listAttendance(user, filters = {}) {
    const { month, date, from, to } = filters;
    if (month !== undefined && !MONTH_RE.test(month)) throw validationError('month must be YYYY-MM.');
    if (date !== undefined && !DATE_RE.test(date)) throw validationError('date must be YYYY-MM-DD.');
    if ((from === undefined) !== (to === undefined)) throw validationError('from and to must be supplied together.');
    if (from !== undefined) {
      if (!DATE_RE.test(from) || !DATE_RE.test(to)) throw validationError('from and to must be YYYY-MM-DD.');
      const days = dayNumber(to) - dayNumber(from) + 1;
      if (days < 1) throw validationError('from must not be after to.');
      if (days > ATTENDANCE_MAX_WINDOW_DAYS) {
        throw validationError(`from/to may span at most ${ATTENDANCE_MAX_WINDOW_DAYS} days.`);
      }
    }

    const scoped = scopedAttendanceQuery(user, 'a.*');
    let query = scoped.sql;
    const params = [...scoped.params];
    let paramCount = params.length;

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

    // Plain range predicates on a.date (never a function of a.date) so the
    // (emp_id, date) and (date) indexes can be used.
    if (month) {
      paramCount++;
      query += ` AND a.date >= $${paramCount}::date AND a.date < ($${paramCount}::date + INTERVAL '1 month')`;
      params.push(`${month}-01`);
    }

    if (from) {
      query += ` AND a.date BETWEEN $${paramCount + 1}::date AND $${paramCount + 2}::date`;
      params.push(from, to);
      paramCount += 2;
    }

    // Exact date filter (used by DTR correction lookup)
    if (date) {
      paramCount++;
      query += ` AND a.date = $${paramCount}`;
      params.push(date);
    }

    const bounded = Boolean(month || date || from);
    const maxRows = bounded ? ATTENDANCE_WINDOW_MAX_ROWS : ATTENDANCE_MAX_ROWS;

    query += ' AND a.archived_at IS NULL';
    query += ` ORDER BY a.date DESC, a.time_in DESC LIMIT ${maxRows + 1}`;
    const result = await pool.query(query, params);
    return boundedRows(result.rows, maxRows, 'Attendance list');
  }

  // Months (YYYY-MM, newest first) that hold at least one visible attendance
  // row. Walks month boundaries and probes each with an index-backed EXISTS
  // instead of reading every attendance row.
  async function listMonths(user, filters = {}) {
    const scoped = scopedAttendanceQuery(user, '1');
    const params = [...scoped.params];
    let probe = `${scoped.sql} AND a.archived_at IS NULL`;
    if (filters.emp_id) {
      if (!isHR(user) && user.role !== 'Payroll Officer' && filters.emp_id !== user.emp_id) {
        const err = new Error('Access denied.');
        err.status = 403;
        throw err;
      }
      params.push(filters.emp_id);
      probe += ` AND a.emp_id = $${params.length}`;
    }
    const result = await pool.query(
      `WITH bounds AS (
         SELECT date_trunc('month', MIN(date))::date AS first_month, MAX(date) AS last_day
         FROM attendance WHERE archived_at IS NULL
       )
       SELECT to_char(m, 'YYYY-MM') AS month
       FROM bounds, generate_series(bounds.first_month, bounds.last_day, INTERVAL '1 month') AS m
       WHERE EXISTS (${probe} AND a.date >= m::date AND a.date < (m + INTERVAL '1 month')::date)
       ORDER BY m DESC`,
      params
    );
    return result.rows.map(row => row.month);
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
    if (date && !DATE_RE.test(date)) throw validationError('date must be YYYY-MM-DD.');
    if (!date && !MONTH_RE.test(month || '')) throw validationError('month must be YYYY-MM.');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const filterQuery = date
        ? 'date = $1 AND archived_at IS NULL'
        : `date >= $1::date AND date < ($1::date + INTERVAL '1 month') AND archived_at IS NULL`;
      const filterValue = date || `${month}-01`;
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

  // Sets the status of one attendance record (HR roles; the route checks the role
  // and resolves the name against the attendance status list first).
  async function updateStatus(id, status, performedBy) {
    const found = await pool.query(
      'SELECT id, emp_id, date::text AS date, time_in, time_out, status FROM attendance WHERE id = $1 AND archived_at IS NULL',
      [id]
    );
    const row = found.rows[0];
    if (!row) return null;
    if (status === 'Absent' && (row.time_in || row.time_out)) {
      const err = new Error('This record has clock times, so it cannot be marked Absent. Correct the time record first.');
      err.status = 400;
      throw err;
    }
    if (row.status === status) return row;
    const updated = await pool.query(
      'UPDATE attendance SET status = $2 WHERE id = $1 AND archived_at IS NULL RETURNING *',
      [id, status]
    );
    if (!updated.rows.length) return null;
    try {
      await pool.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [row.emp_id, 'ATTENDANCE_STATUS_CHANGED', 'attendance', String(id),
          JSON.stringify({ date: row.date, previous_status: row.status, status }), performedBy]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }
    return updated.rows[0];
  }

  return {
    listAttendance,
    listMonths,
    createAttendance,
    updateStatus,
    bulkArchive,
    archiveAttendance,
  };
}

module.exports = {
  createAttendanceService,
  ATTENDANCE_MAX_ROWS,
  ATTENDANCE_WINDOW_MAX_ROWS,
  ATTENDANCE_MAX_WINDOW_DAYS,
};
