const { randomBytes } = require('node:crypto');
const { statusForMode } = require('./time-clock-policy');

const REGULAR_SOURCE = 'Web Time Clock';
const EARLIEST_CLOCK_IN_MINUTES = 6 * 60 + 55;
const DEFAULT_SHIFT_START_MINUTES = 7 * 60;
const REQUIRED_WORK_MINUTES = 1;

function formatTime(minutes) {
  const normalized = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(normalized / 60)).padStart(2, '0')}:${String(normalized % 60).padStart(2, '0')}`;
}

function clockError(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function createTimeClockService(pool, clock) {
  function sourceFor(mode) {
    if (mode === 'regular') return REGULAR_SOURCE;
    if (mode === 'wfh') return clock.WFH_SOURCE;
    throw clockError('Unknown time clock mode.');
  }

  async function getTodayStatus(empId, mode = 'regular', now = new Date(), db = pool, flexibleTiming = false) {
    const source = sourceFor(mode);
    const { date, time, dayOfWeek } = clock.getManilaParts(now);
    const isFriday = dayOfWeek === 5;
    const dailyDebug = mode === 'wfh' && process.env.WFH_DEBUG_DAILY !== 'false';
    const availableDay = flexibleTiming || mode === 'regular' || isFriday || dailyDebug;
    const [attendance, leave, shift] = await Promise.all([
      db.query(
        `SELECT * FROM attendance
         WHERE emp_id = $1 AND date = $2::date AND archived_at IS NULL
         ORDER BY created_at DESC, id DESC LIMIT 2`,
        [empId, date]
      ),
      db.query(
        `SELECT 1 FROM leave_requests
         WHERE emp_id = $1 AND status = 'Approved'
           AND start_date <= $2::date AND end_date >= $2::date LIMIT 1`,
        [empId, date]
      ),
      db.query(
        `SELECT st.time_in FROM employee_shifts es
         JOIN shift_templates st ON st.id = es.shift_id
         WHERE es.emp_id = $1 AND es.archived_at IS NULL
           AND st.archived_at IS NULL AND st.is_active
           AND es.effective_date <= $2::date
           AND (es.end_date IS NULL OR es.end_date >= $2::date)
         ORDER BY es.effective_date DESC, es.id DESC LIMIT 1`,
        [empId, date]
      ),
    ]);
    const record = attendance.rows[0] || null;
    const scheduledStart = clock.timeToMinutes(shift.rows[0]?.time_in) ?? DEFAULT_SHIFT_START_MINUTES;
    const clockInAvailableAt = flexibleTiming ? '00:00' : formatTime(Math.max(EARLIEST_CLOCK_IN_MINUTES, scheduledStart - 5));
    const currentMinutes = clock.timeToMinutes(time);
    const timeInMinutes = clock.timeToMinutes(record?.time_in);
    const clockOutAvailableAt = timeInMinutes === null ? null : formatTime(timeInMinutes + (flexibleTiming ? 0 : REQUIRED_WORK_MINUTES));
    let blockedReason = null;
    if (!availableDay) {
      blockedReason = 'WFH time clock is only available on Fridays.';
    } else if (leave.rows.length) {
      blockedReason = 'You are on approved leave for this date.';
    } else if (attendance.rows.length > 1) {
      blockedReason = 'Multiple attendance records exist for today. Contact HR for review.';
    } else if (record && record.source !== source) {
      blockedReason = /zkteco|crosschex|anviz/i.test(record.source || '')
        ? 'Attendance for today was already recorded from biometrics.'
        : 'Attendance for today was already recorded through another source. Use the matching clock or contact HR.';
    } else if (record?.time_out && !record.time_in) {
      blockedReason = 'Today has a time out without a time in. Contact HR for review.';
    }
    return {
      isFriday, dailyDebug, date, manilaTime: time, blockedReason, record,
      flexibleTiming,
      canEditTimes: flexibleTiming && attendance.rows.length === 1 && record?.source === source
        && !record.is_simulated && Boolean(record.time_in && record.time_out),
      clockInAvailableAt, clockOutAvailableAt,
      canClockIn: !blockedReason && !record?.time_in && !record?.time_out
        && currentMinutes !== null && (flexibleTiming || currentMinutes >= clock.timeToMinutes(clockInAvailableAt)),
      canClockOut: !blockedReason && Boolean(record?.time_in) && !record?.time_out
        && currentMinutes !== null && timeInMinutes !== null
        && currentMinutes - timeInMinutes >= (flexibleTiming ? 0 : REQUIRED_WORK_MINUTES),
    };
  }

  async function recordPunch(empId, mode, action, now, flexibleTiming) {
    const source = sourceFor(mode);
    const { date } = clock.getManilaParts(now);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SET LOCAL lock_timeout = '5s'");
      // Share biometric ingestion's employee/day lock to prevent competing daily records.
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`crosschex|${empId}|${date}`]);
      const employee = await client.query('SELECT emp_id FROM employees WHERE emp_id = $1', [empId]);
      if (!employee.rows.length) throw clockError('Employee not found.', 404);
      const status = await getTodayStatus(empId, mode, now, client, flexibleTiming);
      if (status.blockedReason) throw clockError(status.blockedReason, 403);
      if (action === 'in' && !status.canClockIn) {
        if (!status.record?.time_in && !status.record?.time_out
          && clock.timeToMinutes(status.manilaTime) < clock.timeToMinutes(status.clockInAvailableAt)) {
          throw clockError(`You can clock in starting at ${status.clockInAvailableAt}.`);
        }
        throw clockError('You have already timed in for today.');
      }
      if (action === 'out') {
        if (!status.record?.time_in) throw clockError('You must time in before timing out.');
        const start = clock.timeToMinutes(status.record.time_in);
        const end = clock.timeToMinutes(status.manilaTime);
        if (start === null || end === null || (flexibleTiming ? end < start : end <= start)) {
          throw clockError(flexibleTiming ? 'Time out must be at or after time in.' : 'Time out must be after time in.');
        }
        if (!flexibleTiming && end - start < REQUIRED_WORK_MINUTES) {
          throw clockError(`You can only time out after 1 minute. Time out is available at ${status.clockOutAvailableAt}.`);
        }
        if (!status.canClockOut) throw clockError('You have already timed out for today.');
      }

      let result;
      if (action === 'in') {
        const shift = await client.query(
          `SELECT st.time_in, st.shift_type FROM employee_shifts es
           JOIN shift_templates st ON st.id = es.shift_id
           WHERE es.emp_id = $1 AND es.archived_at IS NULL
             AND st.archived_at IS NULL AND st.is_active
             AND es.effective_date <= $2::date
             AND (es.end_date IS NULL OR es.end_date >= $2::date)
           ORDER BY es.effective_date DESC, es.id DESC LIMIT 1`,
          [empId, date]
        );
        const attendanceStatus = statusForMode(mode, status.manilaTime, shift.rows[0]);
        if (status.record) {
          result = await client.query(
            `UPDATE attendance SET time_in = $1, status = $2
             WHERE id = $3 AND emp_id = $4 AND source = $5
               AND time_in IS NULL AND time_out IS NULL AND archived_at IS NULL RETURNING *`,
            [status.manilaTime, attendanceStatus, status.record.id, empId, source]
          );
        } else {
          const logId = `${mode === 'wfh' ? 'WFH' : 'WEB'}${randomBytes(8).toString('hex')}`;
          result = await client.query(
            `INSERT INTO attendance (log_id, emp_id, date, time_in, time_out, status, source)
             VALUES ($1, $2, $3::date, $4, NULL, $5, $6) RETURNING *`,
            [logId, empId, date, status.manilaTime, attendanceStatus, source]
          );
        }
      } else {
        result = await client.query(
          `UPDATE attendance SET time_out = $1
           WHERE id = $2 AND emp_id = $3 AND source = $4 AND time_in = $5
             AND time_out IS NULL AND archived_at IS NULL RETURNING *`,
          [status.manilaTime, status.record.id, empId, source, status.record.time_in]
        );
      }
      const record = result.rows[0];
      if (!record) throw clockError('Attendance changed during clocking. Refresh and try again.', 409);
      const auditAction = `${mode === 'wfh' ? 'WFH_CLOCK' : 'TIME_CLOCK'}_${action === 'in' ? 'IN' : 'OUT'}`;
      await client.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, 'attendance', $3, $4, $1, NOW())`,
        [empId, auditAction, String(record.id), JSON.stringify({
          date, [action === 'in' ? 'time_in' : 'time_out']: status.manilaTime, status: record.status, source,
          flexible_timing: flexibleTiming,
        })]
      );
      await client.query('COMMIT');
      return {
        ...status,
        record,
        clockOutAvailableAt: action === 'in'
          ? formatTime(clock.timeToMinutes(record.time_in) + (flexibleTiming ? 0 : REQUIRED_WORK_MINUTES))
          : status.clockOutAvailableAt,
        canClockIn: false,
        canClockOut: flexibleTiming && action === 'in',
        canEditTimes: flexibleTiming && action === 'out',
      };
    } catch (error) {
      try { await client.query('ROLLBACK'); }
      catch (rollbackError) { console.error('Time clock rollback error:', rollbackError.message); }
      if (error.code === '55P03') throw clockError('Time clock is busy. Please try again.', 503);
      throw error;
    } finally {
      client.release();
    }
  }

  async function editRecord(empId, recordId, mode, timeIn, timeOut, now = new Date()) {
    const source = sourceFor(mode);
    const id = Number(recordId);
    if (!/^\d+$/.test(String(recordId)) || !Number.isSafeInteger(id) || id < 1) throw clockError('Invalid attendance ID.');
    const seconds = value => {
      if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value)) {
        throw clockError('Both saved times must be valid HH:MM or HH:MM:SS values.');
      }
      const [hour, minute, second = 0] = value.split(':').map(Number);
      return hour * 3600 + minute * 60 + second;
    };
    if (seconds(timeOut) < seconds(timeIn)) throw clockError('Time out must be at or after time in on the recorded date.');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SET LOCAL lock_timeout = '5s'");
      const target = await client.query(`SELECT date::text AS date FROM attendance
        WHERE id = $1 AND emp_id = $2 AND source = $3 AND NOT is_simulated AND archived_at IS NULL`, [id, empId, source]);
      if (!target.rows[0]) throw clockError('Own live attendance record not found in this clock.', 404);
      const date = target.rows[0].date;
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`crosschex|${empId}|${date}`]);
      const existing = await client.query(`SELECT * FROM attendance
        WHERE id = $1 AND emp_id = $2 AND source = $3 AND NOT is_simulated AND archived_at IS NULL FOR UPDATE`, [id, empId, source]);
      const previous = existing.rows[0];
      if (!previous) throw clockError('Attendance changed. Refresh and try again.', 409);
      if (!previous.time_in || !previous.time_out) throw clockError('Time in and time out before editing saved live attendance.', 409);
      const corrections = await client.query(`SELECT id FROM dtr_corrections
        WHERE attendance_id = $1 AND archived_at IS NULL LIMIT 1`, [id]);
      if (corrections.rows.length) throw clockError('This attendance has DTR corrections. Ask HR to review them before editing.', 409);
      const shift = await client.query(`SELECT st.time_in, st.shift_type FROM employee_shifts es
        JOIN shift_templates st ON st.id = es.shift_id
        WHERE es.emp_id = $1 AND es.archived_at IS NULL AND st.archived_at IS NULL AND st.is_active
          AND es.effective_date <= $2::date AND (es.end_date IS NULL OR es.end_date >= $2::date)
        ORDER BY es.effective_date DESC, es.id DESC LIMIT 1`, [empId, date]);
      const status = statusForMode(mode, timeIn, shift.rows[0]);
      const result = await client.query(`UPDATE attendance SET time_in = $1, time_out = $2, status = $3
        WHERE id = $4 AND emp_id = $5 AND source = $6 AND NOT is_simulated AND archived_at IS NULL RETURNING *`,
      [timeIn, timeOut, status, id, empId, source]);
      const record = result.rows[0];
      if (!record) throw clockError('Attendance changed. Refresh and try again.', 409);
      await client.query(`INSERT INTO audit_trail
        (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
        VALUES ($1, 'LIVE_TIME_CLOCK_EDIT', 'attendance', $2, $3, $1, NOW())`,
      [empId, String(id), JSON.stringify({
        date, source, before: { time_in: previous.time_in, time_out: previous.time_out, status: previous.status },
        after: { time_in: timeIn, time_out: timeOut, status }, actual_timestamp: now.toISOString(), is_test_edit: true,
      })]);
      await client.query('COMMIT');
      return { record };
    } catch (error) {
      try { await client.query('ROLLBACK'); }
      catch (rollbackError) { console.error('Live attendance edit rollback error:', rollbackError.message); }
      if (error.code === '55P03') throw clockError('Time clock is busy. Please try again.', 503);
      throw error;
    } finally {
      client.release();
    }
  }

  return {
    getTodayStatus,
    editRecord,
    clockIn: (empId, mode = 'regular', now = new Date(), flexibleTiming = false) => recordPunch(empId, mode, 'in', now, flexibleTiming),
    clockOut: (empId, mode = 'regular', now = new Date(), flexibleTiming = false) => recordPunch(empId, mode, 'out', now, flexibleTiming),
  };
}

module.exports = { createTimeClockService, REGULAR_SOURCE };
