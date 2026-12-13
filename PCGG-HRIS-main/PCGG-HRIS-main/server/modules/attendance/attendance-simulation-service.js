const DAY_MS = 86_400_000;
const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;
const SESSION_COLUMNS = `id, emp_id, mode, is_simulated, duration_minutes,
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
      if (action === 'in') {
        if (active.rows.length) throw simulationError('You already have an open simulation session.', 409);
        const overlap = await client.query(`SELECT id FROM attendance_simulation_sessions
          WHERE emp_id = $1 AND archived_at IS NULL AND effective_time_out > $2::timestamptz LIMIT 1`,
        [empId, effective.toISOString()]);
        if (overlap.rows.length) throw simulationError('Simulation clock-in must be at or after the previous clock-out.');
        result = await client.query(`INSERT INTO attendance_simulation_sessions
          (emp_id, mode, effective_time_in, actual_time_in)
          VALUES ($1, $2, $3, $4) RETURNING id`,
        [empId, mode, effective.toISOString(), actual.toISOString()]);
      } else {
        const open = active.rows[0];
        if (!open) throw simulationError('Time in before timing out of simulation.');
        if (open.mode !== mode) throw simulationError('Use the matching simulation clock to time out.', 409);
        if (effective.getTime() < Date.parse(open.effective_time_in)) {
          throw simulationError('Effective time out must be at or after effective time in.');
        }
        result = await client.query(`UPDATE attendance_simulation_sessions
          SET effective_time_out = $1, actual_time_out = $2
          WHERE id = $3 AND emp_id = $4 AND effective_time_out IS NULL AND archived_at IS NULL RETURNING id`,
        [effective.toISOString(), actual.toISOString(), open.id, empId]);
      }
      if (!result.rows[0]) throw simulationError('Simulation session changed. Refresh and try again.', 409);
      await client.query(`INSERT INTO audit_trail
        (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
        VALUES ($1, $2, 'attendance_simulation', $3, $4, $1, NOW())`,
      [empId, `ATTENDANCE_SIMULATION_${action.toUpperCase()}`, String(result.rows[0].id),
        JSON.stringify({ mode, effective_timestamp: effective.toISOString(), actual_timestamp: actual.toISOString(), is_simulated: true })]);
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
      const overlap = await client.query(`SELECT id FROM attendance_simulation_sessions
        WHERE emp_id = $1 AND id <> $2 AND archived_at IS NULL
          AND effective_time_in < COALESCE($4::timestamptz, 'infinity'::timestamptz)
          AND COALESCE(effective_time_out, 'infinity'::timestamptz) > $3::timestamptz LIMIT 1`,
      [empId, id, start.toISOString(), end ? end.toISOString() : null]);
      if (overlap.rows.length) throw simulationError('Edited times overlap another simulation session.', 409);
      const result = await client.query(`UPDATE attendance_simulation_sessions
        SET effective_time_in = $1, effective_time_out = $2,
          actual_time_out = CASE WHEN $2::timestamptz IS NULL THEN NULL ELSE COALESCE(actual_time_out, $3::timestamptz) END
        WHERE id = $4 AND emp_id = $5 AND mode = $6 AND archived_at IS NULL RETURNING id`,
      [start.toISOString(), end ? end.toISOString() : null, actual.toISOString(), id, empId, mode]);
      if (!result.rows[0]) throw simulationError('Simulation session changed. Refresh and try again.', 409);
      await client.query(`INSERT INTO audit_trail
        (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
        VALUES ($1, 'ATTENDANCE_SIMULATION_EDIT', 'attendance_simulation', $2, $3, $1, NOW())`,
      [empId, String(id), JSON.stringify({
        before: { effective_time_in: previous.effective_time_in, effective_time_out: previous.effective_time_out },
        after: { effective_time_in: start.toISOString(), effective_time_out: end ? end.toISOString() : null },
        actual_timestamp: actual.toISOString(), is_simulated: true,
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
      const result = await client.query(`WITH archived AS (
        UPDATE attendance_simulation_sessions SET archived_at = NOW(), archived_by = $1
        WHERE emp_id = $1 AND archived_at IS NULL RETURNING id
      ) SELECT COUNT(*)::int AS count FROM archived`, [empId]);
      const resetCount = result.rows[0].count;
      await client.query(`INSERT INTO audit_trail
        (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
        VALUES ($1, 'ATTENDANCE_SIMULATION_RESET', 'attendance_simulation', $1, $2, $1, NOW())`,
      [empId, JSON.stringify({ reset_count: resetCount, modes: ['regular', 'wfh'],
        actual_timestamp: actual.toISOString(), is_simulated: true })]);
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
