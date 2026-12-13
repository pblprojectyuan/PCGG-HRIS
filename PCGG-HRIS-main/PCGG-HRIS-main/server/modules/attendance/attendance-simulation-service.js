const { randomBytes } = require('node:crypto');
const { determineStatus } = require('./time-clock-policy');
const DAY_MS = 86_400_000;
const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;
const SESSION_COLUMNS = `id, emp_id, mode, is_simulated, affects_attendance, duration_minutes,
  to_char(effective_time_in AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS effective_time_in,
  to_char(effective_time_out AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS effective_time_out,
  to_char(actual_time_in AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS actual_time_in,
  to_char(actual_time_out AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS actual_time_out`;

function simulationError(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function validMode(mode) {
  if (!['regular', 'wfh'].includes(mode)) throw simulationError('Unknown simulation clock mode.');
}

function dateStart(date) {
  const parsed = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? Date.parse(`${date}T00:00:00Z`) : NaN;
  if (!Number.isFinite(parsed) || date.startsWith('0000-') || new Date(parsed).toISOString().slice(0, 10) !== date) {
    throw simulationError('Simulation date must be a valid YYYY-MM-DD date.');
  }
  return parsed - MANILA_OFFSET_MS;
}

function effectiveInstant(value) {
  if (typeof value !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value)) {
    throw simulationError('Select an effective timestamp with an explicit UTC offset.');
  }
  dateStart(value.slice(0, 10));
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) throw simulationError('Invalid effective timestamp.');
  return parsed;
}

function manilaDate(value) {
  return new Date(value.getTime() + MANILA_OFFSET_MS).toISOString().slice(0, 10);
}

function attendanceDates(timeIn, timeOut) {
  const first = dateStart(manilaDate(new Date(timeIn)));
  const lastInstant = timeOut ? Math.max(Date.parse(timeIn), Date.parse(timeOut) - 1) : Date.parse(timeIn);
  const last = dateStart(manilaDate(new Date(lastInstant)));
  if ((last - first) / DAY_MS >= 31) throw simulationError('A published simulation session may span at most 31 Manila dates.', 413);
  const dates = [];
  for (let day = first; day <= last; day += DAY_MS) dates.push(manilaDate(new Date(day)));
  return dates;
}

function sessionView(row, today) {
  const start = new Date(row.effective_time_in);
  const end = row.effective_time_out ? new Date(row.effective_time_out) : null;
  return {
    ...row,
    date: manilaDate(start),
    time_in: new Date(start.getTime() + MANILA_OFFSET_MS).toISOString().slice(11, 16),
    time_out: end ? new Date(end.getTime() + MANILA_OFFSET_MS).toISOString().slice(11, 16) : null,
    source: row.mode === 'wfh' ? 'Web WFH (Friday)' : 'Web Time Clock',
    status: end ? 'CLOCKED_OUT' : manilaDate(start) < today ? 'INCOMPLETE' : 'CLOCKED_IN',
    duration_minutes: end ? (end - start) / 60_000 : null,
  };
}

function createAttendanceSimulationService(pool, now = () => new Date()) {
  async function syncAttendance(empId, dates, client) {
    const days = [...new Set(dates)].sort();
    for (const date of days) {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`crosschex|${empId}|${date}`]);
    }
    for (const date of days) {
      const start = dateStart(date);
      const end = start + DAY_MS;
      const result = await client.query(`SELECT ${SESSION_COLUMNS} FROM attendance_simulation_sessions
        WHERE emp_id = $1 AND affects_attendance AND archived_at IS NULL
          AND effective_time_in < $3::timestamptz
          AND (effective_time_out IS NULL OR effective_time_out > $2::timestamptz
            OR (effective_time_out = effective_time_in AND effective_time_in >= $2::timestamptz))
        ORDER BY effective_time_in, id LIMIT 101`,
      [empId, new Date(start).toISOString(), new Date(end).toISOString()]);
      if (result.rows.length > 100) throw simulationError('More than 100 published simulation sessions on a date. Reset simulation first.', 413);
      const existing = await client.query(`SELECT id, is_simulated FROM attendance
        WHERE emp_id = $1 AND date = $2::date AND archived_at IS NULL ORDER BY id LIMIT 2 FOR UPDATE`, [empId, date]);
      const record = existing.rows[0];
      if (result.rows.length && (existing.rows.length > 1 || (record && !record.is_simulated))) {
        throw simulationError(`Real attendance already exists for ${date}. Simulation cannot overwrite it; choose another date or ask HR to review it.`, 409);
      }
      const simulated = existing.rows.find(row => row.is_simulated);
      if (simulated) {
        const corrections = await client.query(`SELECT id FROM dtr_corrections
          WHERE attendance_id = $1 AND archived_at IS NULL LIMIT 1`, [simulated.id]);
        if (corrections.rows.length) throw simulationError(`Attendance for ${date} has DTR corrections. Ask HR to review them before changing simulation.`, 409);
      }
      if (!result.rows.length) {
        if (simulated) {
          await client.query(`UPDATE attendance SET archived_at = NOW(), archived_by = $2
            WHERE id = $1 AND emp_id = $2 AND is_simulated AND archived_at IS NULL`, [simulated.id, empId]);
        }
        continue;
      }
      const sessions = result.rows;
      const first = Math.min(...sessions.map(row => Math.max(Date.parse(row.effective_time_in), start)));
      const last = sessions.some(row => !row.effective_time_out) ? null :
        Math.max(...sessions.map(row => Math.min(Date.parse(row.effective_time_out), end)));
      const timeIn = new Date(first + MANILA_OFFSET_MS).toISOString().slice(11, 19);
      const timeOut = last === null ? null : last === end ? '24:00:00' :
        new Date(last + MANILA_OFFSET_MS).toISOString().slice(11, 19);
      const minutes = sessions.reduce((total, row) => total + (row.effective_time_out ?
        Math.max(0, Math.min(Date.parse(row.effective_time_out), end) -
          Math.max(Date.parse(row.effective_time_in), start)) / 60_000 : 0), 0);
      const shift = await client.query(`SELECT st.time_in, st.shift_type FROM employee_shifts es
        JOIN shift_templates st ON st.id = es.shift_id
        WHERE es.emp_id = $1 AND es.archived_at IS NULL AND st.archived_at IS NULL AND st.is_active
          AND es.effective_date <= $2::date AND (es.end_date IS NULL OR es.end_date >= $2::date)
        ORDER BY es.effective_date DESC, es.id DESC LIMIT 1`, [empId, date]);
      const status = determineStatus(timeIn, shift.rows[0]);
      const written = record ? await client.query(`UPDATE attendance
        SET time_in = $1, time_out = $2, status = $3, simulation_minutes = $4
        WHERE id = $5 AND emp_id = $6 AND is_simulated AND archived_at IS NULL RETURNING id`,
      [timeIn, timeOut, status, minutes, record.id, empId]) :
        await client.query(`INSERT INTO attendance
          (log_id, emp_id, date, time_in, time_out, status, source, is_simulated, simulation_minutes)
          VALUES ($1, $2, $3::date, $4, $5, $6, 'Admin Simulation', TRUE, $7) RETURNING id`,
        [`SIM${randomBytes(8).toString('hex')}`, empId, date, timeIn, timeOut, status, minutes]);
      if (!written.rows.length) throw simulationError('Attendance changed. Refresh and try again.', 409);
    }
  }

  async function getState(empId, mode = 'regular', selectedDate, db = pool) {
    validMode(mode);
    const actual = now();
    const today = manilaDate(actual);
    const date = selectedDate || today;
    const start = dateStart(date);
    const end = start + DAY_MS;
    const [activeResult, sessionsResult] = await Promise.all([
      db.query(`SELECT ${SESSION_COLUMNS} FROM attendance_simulation_sessions
        WHERE emp_id = $1 AND effective_time_out IS NULL AND archived_at IS NULL LIMIT 1`, [empId]),
      db.query(`SELECT ${SESSION_COLUMNS} FROM attendance_simulation_sessions
        WHERE emp_id = $1 AND mode = $2 AND archived_at IS NULL
          AND effective_time_in < $4::timestamptz
          AND (effective_time_out >= $3::timestamptz OR effective_time_out IS NULL)
        ORDER BY effective_time_in DESC, id DESC LIMIT 101`,
      [empId, mode, new Date(start).toISOString(), new Date(end).toISOString()]),
    ]);
    if (sessionsResult.rows.length > 100) throw simulationError('More than 100 simulation sessions. Select another date.', 413);
    const active = activeResult.rows[0] ? sessionView(activeResult.rows[0], today) : null;
    const sessions = sessionsResult.rows.map(row => sessionView(row, today));
    const durationMinutes = sessions.reduce((total, row) => {
      if (!row.effective_time_out) return total;
      return total + Math.max(0, Math.min(Date.parse(row.effective_time_out), end) -
        Math.max(Date.parse(row.effective_time_in), start)) / 60_000;
    }, 0);
    return {
      date, manilaTime: new Date(actual.getTime() + MANILA_OFFSET_MS).toISOString().slice(11, 16),
      record: active || sessions[0] || null, sessions, isSimulation: true,
      blockedReason: active && active.mode !== mode ? 'Finish your open simulation session in the matching clock first.' : null,
      canClockIn: !active, canClockOut: Boolean(active && active.mode === mode),
      durationMinutes, formattedHours: `${(durationMinutes / 60).toFixed(2)} hours`,
    };
  }

  async function punch(empId, mode, action, effectiveTimestamp) {
    validMode(mode);
    const effective = effectiveInstant(effectiveTimestamp);
    const actual = now();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SET LOCAL lock_timeout = '5s'");
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`attendance-simulation|${empId}`]);
      const active = await client.query(`SELECT id, mode,
        to_char(effective_time_in AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS effective_time_in
        FROM attendance_simulation_sessions
        WHERE emp_id = $1 AND effective_time_out IS NULL AND archived_at IS NULL FOR UPDATE`, [empId]);
      let result;
      let dates;
      if (action === 'in') {
        if (active.rows.length) throw simulationError('You already have an open simulation session.', 409);
        const overlap = await client.query(`SELECT id FROM attendance_simulation_sessions
          WHERE emp_id = $1 AND archived_at IS NULL AND effective_time_out > $2::timestamptz LIMIT 1`,
        [empId, effective.toISOString()]);
        if (overlap.rows.length) throw simulationError('Simulation clock-in must be at or after the previous clock-out.');
        result = await client.query(`INSERT INTO attendance_simulation_sessions
          (emp_id, mode, effective_time_in, actual_time_in, affects_attendance)
          VALUES ($1, $2, $3, $4, TRUE) RETURNING id`,
        [empId, mode, effective.toISOString(), actual.toISOString()]);
        dates = attendanceDates(effective.toISOString(), null);
      } else {
        const open = active.rows[0];
        if (!open) throw simulationError('Time in before timing out of simulation.');
        if (open.mode !== mode) throw simulationError('Use the matching simulation clock to time out.', 409);
        if (effective.getTime() < Date.parse(open.effective_time_in)) {
          throw simulationError('Effective time out must be at or after effective time in.');
        }
        result = await client.query(`UPDATE attendance_simulation_sessions
          SET effective_time_out = $1, actual_time_out = $2, affects_attendance = TRUE
          WHERE id = $3 AND emp_id = $4 AND effective_time_out IS NULL AND archived_at IS NULL RETURNING id`,
        [effective.toISOString(), actual.toISOString(), open.id, empId]);
        dates = attendanceDates(open.effective_time_in, effective.toISOString());
      }
      if (!result.rows[0]) throw simulationError('Simulation session changed. Refresh and try again.', 409);
      await syncAttendance(empId, dates, client);
      await client.query(`INSERT INTO audit_trail
        (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
        VALUES ($1, $2, 'attendance_simulation', $3, $4, $1, NOW())`,
      [empId, `ATTENDANCE_SIMULATION_${action.toUpperCase()}`, String(result.rows[0].id),
        JSON.stringify({ mode, effective_timestamp: effective.toISOString(), actual_timestamp: actual.toISOString(),
          is_simulated: true, attendance_dates: dates })]);
      const state = await getState(empId, mode, manilaDate(effective), client);
      await client.query('COMMIT');
      return state;
    } catch (error) {
      try { await client.query('ROLLBACK'); }
      catch (rollbackError) { console.error('Attendance simulation rollback failed:', rollbackError.message); }
      if (error.code === '55P03') throw simulationError('Simulation clock is busy. Try again.', 503);
      if (error.code === '23505') throw simulationError('You already have an open simulation session.', 409);
      throw error;
    } finally {
      client.release();
    }
  }

  async function editSession(empId, sessionId, mode, timeIn, timeOut) {
    validMode(mode);
    const id = Number(sessionId);
    if (!/^\d+$/.test(String(sessionId)) || !Number.isSafeInteger(id) || id < 1) {
      throw simulationError('Invalid simulation session ID.');
    }
    const start = effectiveInstant(timeIn);
    const end = timeOut === null ? null : effectiveInstant(timeOut);
    if (end && end < start) throw simulationError('Effective time out must be at or after effective time in.');
    const actual = now();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SET LOCAL lock_timeout = '5s'");
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`attendance-simulation|${empId}`]);
      const existing = await client.query(`SELECT ${SESSION_COLUMNS} FROM attendance_simulation_sessions
        WHERE id = $1 AND emp_id = $2 AND mode = $3 AND archived_at IS NULL FOR UPDATE`, [id, empId, mode]);
      const previous = existing.rows[0];
      if (!previous) throw simulationError('Simulation session not found in this clock.', 404);
      if (previous.effective_time_out && !end) throw simulationError('A completed simulation session cannot be reopened.');
      const dates = [...attendanceDates(start.toISOString(), end?.toISOString()),
        ...(previous.affects_attendance ? attendanceDates(previous.effective_time_in, previous.effective_time_out) : [])];
      const overlap = await client.query(`SELECT id FROM attendance_simulation_sessions
        WHERE emp_id = $1 AND id <> $2 AND archived_at IS NULL
          AND effective_time_in < COALESCE($4::timestamptz, 'infinity'::timestamptz)
          AND COALESCE(effective_time_out, 'infinity'::timestamptz) > $3::timestamptz LIMIT 1`,
      [empId, id, start.toISOString(), end ? end.toISOString() : null]);
      if (overlap.rows.length) throw simulationError('Edited times overlap another simulation session.', 409);
      const result = await client.query(`UPDATE attendance_simulation_sessions
        SET effective_time_in = $1, effective_time_out = $2, affects_attendance = TRUE,
          actual_time_out = CASE WHEN $2::timestamptz IS NULL THEN NULL ELSE COALESCE(actual_time_out, $3::timestamptz) END
        WHERE id = $4 AND emp_id = $5 AND mode = $6 AND archived_at IS NULL RETURNING id`,
      [start.toISOString(), end ? end.toISOString() : null, actual.toISOString(), id, empId, mode]);
      if (!result.rows[0]) throw simulationError('Simulation session changed. Refresh and try again.', 409);
      await syncAttendance(empId, dates, client);
      await client.query(`INSERT INTO audit_trail
        (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
        VALUES ($1, 'ATTENDANCE_SIMULATION_EDIT', 'attendance_simulation', $2, $3, $1, NOW())`,
      [empId, String(id), JSON.stringify({
        before: { effective_time_in: previous.effective_time_in, effective_time_out: previous.effective_time_out },
        after: { effective_time_in: start.toISOString(), effective_time_out: end ? end.toISOString() : null },
        actual_timestamp: actual.toISOString(), is_simulated: true, attendance_dates: [...new Set(dates)],
      })]);
      const state = await getState(empId, mode, manilaDate(start), client);
      await client.query('COMMIT');
      return state;
    } catch (error) {
      try { await client.query('ROLLBACK'); }
      catch (rollbackError) { console.error('Attendance simulation edit rollback failed:', rollbackError.message); }
      if (error.code === '55P03') throw simulationError('Simulation clock is busy. Try again.', 503);
      if (error.code === '23505') throw simulationError('You already have an open simulation session.', 409);
      throw error;
    } finally {
      client.release();
    }
  }

  async function reset(empId, mode, selectedDate) {
    validMode(mode);
    const actual = now();
    const date = selectedDate === undefined ? manilaDate(actual) : selectedDate;
    dateStart(date);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SET LOCAL lock_timeout = '5s'");
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`attendance-simulation|${empId}`]);
      const linked = await client.query(`SELECT date::text AS date FROM attendance
        WHERE emp_id = $1 AND is_simulated AND archived_at IS NULL ORDER BY date LIMIT 5001`, [empId]);
      if (linked.rows.length > 5000) throw simulationError('More than 5000 linked attendance dates. Ask HR to archive a smaller date range.', 413);
      const result = await client.query(`WITH archived AS (
        UPDATE attendance_simulation_sessions SET archived_at = NOW(), archived_by = $1
        WHERE emp_id = $1 AND archived_at IS NULL RETURNING id
      ) SELECT COUNT(*)::int AS count FROM archived`, [empId]);
      const resetCount = result.rows[0].count;
      await syncAttendance(empId, linked.rows.map(row => row.date), client);
      await client.query(`INSERT INTO audit_trail
        (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
        VALUES ($1, 'ATTENDANCE_SIMULATION_RESET', 'attendance_simulation', $1, $2, $1, NOW())`,
      [empId, JSON.stringify({ reset_count: resetCount, modes: ['regular', 'wfh'],
        actual_timestamp: actual.toISOString(), is_simulated: true,
        attendance_dates: linked.rows.map(row => row.date) })]);
      const state = await getState(empId, mode, date, client);
      await client.query('COMMIT');
      return { ...state, resetCount };
    } catch (error) {
      try { await client.query('ROLLBACK'); }
      catch (rollbackError) { console.error('Attendance simulation reset rollback failed:', rollbackError.message); }
      if (error.code === '55P03') throw simulationError('Simulation clock is busy. Try again.', 503);
      throw error;
    } finally {
      client.release();
    }
  }

  return {
    getState,
    reset,
    editSession,
    clockIn: (empId, mode, timestamp) => punch(empId, mode, 'in', timestamp),
    clockOut: (empId, mode, timestamp) => punch(empId, mode, 'out', timestamp),
  };
}

module.exports = { createAttendanceSimulationService };
