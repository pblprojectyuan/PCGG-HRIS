const { createAttendanceSimulationService } = require('./attendance-simulation-service');

function fixture() {
  const state = { sessions: [], records: [], corrections: [], shift: null,
    actual: new Date('2026-12-13T11:45:00+08:00'), failAudit: false };
  let snapshot;
  const query = jest.fn(async (sql, params = []) => {
    if (sql === 'BEGIN') {
      snapshot = { sessions: state.sessions.map(row => ({ ...row })), records: state.records.map(row => ({ ...row })) };
      return { rows: [] };
    }
    if (sql === 'ROLLBACK') { state.sessions = snapshot.sessions; state.records = snapshot.records; return { rows: [] }; }
    if (/^(COMMIT|SET LOCAL)/.test(sql) || /pg_advisory_xact_lock/.test(sql)) return { rows: [] };
    if (/INSERT INTO audit_trail/.test(sql)) {
      if (state.failAudit) throw new Error('Audit failed');
      return { rows: [] };
    }
    if (/INSERT INTO attendance_simulation_sessions/.test(sql)) {
      const [emp_id, mode, effective_time_in, actual_time_in] = params;
      const row = { id: state.sessions.length + 1, emp_id, mode, effective_time_in, actual_time_in,
        effective_time_out: null, actual_time_out: null, is_simulated: true, affects_attendance: true };
      state.sessions.push(row);
      return { rows: [{ id: row.id }] };
    }
    if (/UPDATE attendance_simulation_sessions SET archived_at/.test(sql)) {
      const rows = state.sessions.filter(row => row.emp_id === params[0] && !row.archived_at);
      rows.forEach(row => { row.archived_at = state.actual.toISOString(); row.archived_by = params[0]; });
      return { rows: [{ count: rows.length }] };
    }
    if (/SET effective_time_in/.test(sql)) {
      const row = state.sessions.find(session => session.id === params[3] && session.emp_id === params[4]);
      row.effective_time_in = params[0];
      row.effective_time_out = params[1];
      row.actual_time_out = params[1] ? row.actual_time_out || params[2] : null;
      row.affects_attendance = true;
      return { rows: [{ id: row.id }] };
    }
    if (/UPDATE attendance_simulation_sessions/.test(sql)) {
      const row = state.sessions.find(session => session.id === params[2]);
      row.effective_time_out = params[0];
      row.actual_time_out = params[1];
      row.affects_attendance = true;
      return { rows: [{ id: row.id }] };
    }
    if (/FROM employee_shifts/.test(sql)) return { rows: state.shift ? [state.shift] : [] };
    if (/FROM dtr_corrections/.test(sql)) return { rows: state.corrections.filter(row => row.attendance_id === params[0]) };
    if (/FROM attendance\s/.test(sql)) {
      let rows = state.records.filter(row => row.emp_id === params[0] && !row.archived_at);
      if (/SELECT date::text/.test(sql)) rows = rows.filter(row => row.is_simulated);
      else rows = rows.filter(row => row.date === params[1]);
      return { rows: rows.map(row => ({ ...row })) };
    }
    if (/INSERT INTO attendance\s/.test(sql)) {
      const [log_id, emp_id, date, time_in, time_out, status, simulation_minutes] = params;
      const row = { id: state.records.length + 1, log_id, emp_id, date, time_in, time_out, status,
        simulation_minutes, source: 'Admin Simulation', is_simulated: true };
      state.records.push(row);
      return { rows: [{ id: row.id }] };
    }
    if (/UPDATE attendance SET archived_at/.test(sql)) {
      const row = state.records.find(record => record.id === params[0] && record.emp_id === params[1]);
      row.archived_at = state.actual.toISOString();
      row.archived_by = params[1];
      return { rows: [{ id: row.id }] };
    }
    if (/UPDATE attendance\s/.test(sql)) {
      const row = state.records.find(record => record.id === params[4] && record.emp_id === params[5]);
      [row.time_in, row.time_out, row.status, row.simulation_minutes] = params;
      return { rows: [{ id: row.id }] };
    }
    if (/FROM attendance_simulation_sessions/.test(sql)) {
      if (/WHERE id = \$1 AND emp_id/.test(sql)) {
        return { rows: state.sessions.filter(row => row.id === params[0] && row.emp_id === params[1] && row.mode === params[2] && !row.archived_at).map(row => ({ ...row })) };
      }
      let rows = state.sessions.filter(row => row.emp_id === params[0] && !row.archived_at);
      if (/WHERE emp_id = \$1 AND affects_attendance/.test(sql)) {
        rows = rows.filter(row => row.affects_attendance &&
          Date.parse(row.effective_time_in) < Date.parse(params[2]) &&
          (!row.effective_time_out || Date.parse(row.effective_time_out) > Date.parse(params[1]) ||
            (row.effective_time_out === row.effective_time_in && Date.parse(row.effective_time_in) >= Date.parse(params[1]))));
      } else if (/id <> \$2/.test(sql)) {
        rows = rows.filter(row => row.id !== params[1] &&
          Date.parse(row.effective_time_in) < (params[3] ? Date.parse(params[3]) : Infinity) &&
          (row.effective_time_out ? Date.parse(row.effective_time_out) : Infinity) > Date.parse(params[2]));
      } else if (/effective_time_out IS NULL AND/.test(sql)) {
        rows = rows.filter(row => !row.effective_time_out);
      } else if (/SELECT id FROM/.test(sql)) {
        rows = rows.filter(row => Date.parse(row.effective_time_out) > Date.parse(params[1]));
      } else {
        rows = rows.filter(row => row.mode === params[1] &&
          Date.parse(row.effective_time_in) < Date.parse(params[3]) &&
          (!row.effective_time_out || Date.parse(row.effective_time_out) >= Date.parse(params[2]))).reverse();
      }
      return { rows: rows.map(row => ({ ...row })) };
    }
    throw new Error(`Unexpected query: ${sql}`);
  });
  const client = { query, release: jest.fn() };
  const pool = { query, connect: jest.fn().mockResolvedValue(client) };
  return { state, client, pool, service: createAttendanceSimulationService(pool, () => state.actual) };
}

test.each(['regular', 'wfh'])('%s records actual and effective timestamps and computes nine simulated hours', async mode => {
  const { state, client, service } = fixture();
  const opened = await service.clockIn('EMP-1', mode, '2026-12-13T08:00:00+08:00');
  expect(opened).toMatchObject({ canClockIn: false, canClockOut: true,
    record: { actual_time_in: '2026-12-13T03:45:00.000Z', effective_time_in: '2026-12-13T00:00:00.000Z', is_simulated: true } });
  state.actual = new Date('2026-12-13T11:46:00+08:00');
  const closed = await service.clockOut('EMP-1', mode, '2026-12-13T17:00:00+08:00');
  expect(closed).toMatchObject({ canClockIn: true, canClockOut: false, durationMinutes: 540, formattedHours: '9.00 hours',
    record: { status: 'CLOCKED_OUT', actual_time_out: '2026-12-13T03:46:00.000Z', duration_minutes: 540 } });
  expect(state.records).toHaveLength(1);
  expect(state.records[0]).toMatchObject({ date: '2026-12-13', time_in: '08:00:00',
    time_out: '17:00:00', status: 'Present', simulation_minutes: 540, is_simulated: true });
  const audit = client.query.mock.calls.find(([sql]) => /INSERT INTO audit_trail/.test(sql));
  expect(JSON.parse(audit[1][3])).toMatchObject({ actual_timestamp: '2026-12-13T03:45:00.000Z', is_simulated: true });
});

test('allows split sessions and partitions overnight duration across Manila dates', async () => {
  const { service, state } = fixture();
  await service.clockIn('EMP-1', 'regular', '2026-12-13T03:00:00+08:00');
  await service.clockOut('EMP-1', 'regular', '2026-12-13T04:00:00+08:00');
  await service.clockIn('EMP-1', 'regular', '2026-12-13T22:00:00+08:00');
  await service.clockOut('EMP-1', 'regular', '2026-12-14T06:00:00+08:00');
  expect(await service.getState('EMP-1', 'regular', '2026-12-13')).toMatchObject({ durationMinutes: 180 });
  expect(await service.getState('EMP-1', 'regular', '2026-12-14')).toMatchObject({ durationMinutes: 360 });
  expect(state.records).toHaveLength(2);
  expect(state.records[0]).toMatchObject({ date: '2026-12-13', time_in: '03:00:00', time_out: '24:00:00', simulation_minutes: 180 });
  expect(state.records[1]).toMatchObject({ date: '2026-12-14', time_in: '00:00:00', time_out: '06:00:00', simulation_minutes: 360 });
});

test('rejects invalid actions while preserving the open session, and permits equal timestamps', async () => {
  const { service } = fixture();
  await expect(service.clockOut('EMP-1', 'regular', '2026-12-13T08:00:00+08:00')).rejects.toMatchObject({ status: 400 });
  await service.clockIn('EMP-1', 'regular', '2026-12-13T08:00:00+08:00');
  await expect(service.clockIn('EMP-1', 'wfh', '2026-12-13T09:00:00+08:00')).rejects.toMatchObject({ status: 409 });
  await expect(service.clockOut('EMP-1', 'wfh', '2026-12-13T09:00:00+08:00')).rejects.toMatchObject({ status: 409 });
  await expect(service.clockOut('EMP-1', 'regular', '2026-12-13T07:59:00+08:00')).rejects.toMatchObject({ status: 400 });
  expect(await service.clockOut('EMP-1', 'regular', '2026-12-13T08:00:00+08:00')).toMatchObject({ durationMinutes: 0 });
});

test.each(['2026-12-13T08:00:00', '2026-02-30T08:00:00+08:00', 'invalid'])('rejects invalid effective timestamp %s before connecting', async timestamp => {
  const { pool, service } = fixture();
  await expect(service.clockIn('EMP-1', 'regular', timestamp)).rejects.toMatchObject({ status: 400 });
  expect(pool.connect).not.toHaveBeenCalled();
});

test('flags a forgotten clock-out, does not invent its duration, and rolls back failed audit writes', async () => {
  const { state, service } = fixture();
  await service.clockIn('EMP-1', 'regular', '2026-12-12T22:00:00+08:00');
  expect(await service.getState('EMP-1', 'regular')).toMatchObject({
    durationMinutes: 0, canClockOut: true, record: { status: 'INCOMPLETE' },
  });
  state.failAudit = true;
  await expect(service.clockOut('EMP-1', 'regular', '2026-12-13T06:00:00+08:00')).rejects.toThrow('Audit failed');
  expect(state.sessions[0].effective_time_out).toBeNull();
});

test('edits saved effective times, recalculates duration and retains original actual timestamps', async () => {
  const { state, service, client } = fixture();
  await service.clockIn('EMP-1', 'regular', '2026-12-13T08:00:00+08:00');
  state.actual = new Date('2026-12-13T11:46:00+08:00');
  await service.clockOut('EMP-1', 'regular', '2026-12-13T17:00:00+08:00');
  state.actual = new Date('2026-12-13T12:00:00+08:00');
  const result = await service.editSession('EMP-1', '1', 'regular',
    '2026-12-13T09:00:00+08:00', '2026-12-13T18:30:00+08:00');
  expect(result).toMatchObject({ durationMinutes: 570, record: {
    actual_time_in: '2026-12-13T03:45:00.000Z', actual_time_out: '2026-12-13T03:46:00.000Z',
    time_in: '09:00', time_out: '18:30',
  } });
  const audit = client.query.mock.calls.find(([sql]) => sql.includes("'ATTENDANCE_SIMULATION_EDIT'"));
  expect(JSON.parse(audit[1][2])).toMatchObject({
    before: { effective_time_in: '2026-12-13T00:00:00.000Z' },
    after: { effective_time_in: '2026-12-13T01:00:00.000Z' },
    actual_timestamp: '2026-12-13T04:00:00.000Z',
  });
  state.failAudit = true;
  await expect(service.editSession('EMP-1', '1', 'regular',
    '2026-12-13T10:00:00+08:00', '2026-12-13T18:30:00+08:00')).rejects.toThrow('Audit failed');
  expect((await service.getState('EMP-1', 'regular', '2026-12-13')).record.time_in).toBe('09:00');
});

test('rejects reversed, overlapping, non-owned and reopening edits without changing saved sessions', async () => {
  const { state, service } = fixture();
  await service.clockIn('EMP-1', 'regular', '2026-12-13T08:00:00+08:00');
  await service.clockOut('EMP-1', 'regular', '2026-12-13T10:00:00+08:00');
  await service.clockIn('EMP-1', 'regular', '2026-12-13T12:00:00+08:00');
  await service.clockOut('EMP-1', 'regular', '2026-12-13T14:00:00+08:00');
  const before = state.sessions.map(row => ({ ...row }));
  await expect(service.editSession('EMP-1', '1', 'regular', '2026-12-13T09:00:00+08:00', '2026-12-13T08:00:00+08:00'))
    .rejects.toMatchObject({ status: 400 });
  await expect(service.editSession('EMP-1', '1', 'regular', '2026-12-13T09:00:00+08:00', '2026-12-13T13:00:00+08:00'))
    .rejects.toMatchObject({ status: 409 });
  await expect(service.editSession('OTHER', '1', 'regular', '2026-12-13T09:00:00+08:00', '2026-12-13T10:00:00+08:00'))
    .rejects.toMatchObject({ status: 404 });
  await expect(service.editSession('EMP-1', '1', 'regular', '2026-12-13T09:00:00+08:00', null))
    .rejects.toMatchObject({ status: 400 });
  expect(state.sessions).toEqual(before);
});

test('saves open-session edits and closes them only when time-out is supplied', async () => {
  const { service, state } = fixture();
  await service.clockIn('EMP-1', 'wfh', '2026-12-13T08:00:00+08:00');
  const open = await service.editSession('EMP-1', 1, 'wfh', '2026-12-13T22:00:00+08:00', null);
  expect(open.record).toMatchObject({ status: 'CLOCKED_IN', time_in: '22:00', actual_time_out: null });
  state.actual = new Date('2026-12-13T12:00:00+08:00');
  await service.editSession('EMP-1', 1, 'wfh', '2026-12-13T22:00:00+08:00', '2026-12-14T06:00:00+08:00');
  expect((await service.getState('EMP-1', 'wfh', '2026-12-14')).durationMinutes).toBe(360);
});

test('reset archives own logs across both modes and allows the same test date and times again', async () => {
  const { service, state, client } = fixture();
  await service.clockIn('EMP-1', 'regular', '2026-12-13T08:00:00+08:00');
  await service.clockOut('EMP-1', 'regular', '2026-12-13T17:00:00+08:00');
  await expect(service.clockIn('EMP-1', 'regular', '2026-12-13T08:00:00+08:00'))
    .rejects.toThrow('Simulation clock-in must be at or after the previous clock-out.');
  await service.clockIn('EMP-1', 'wfh', '2026-12-13T22:00:00+08:00');
  await service.clockIn('OTHER', 'regular', '2026-12-13T08:00:00+08:00');
  const original = state.sessions.map(row => ({ ...row }));
  expect(await service.reset('EMP-1', 'regular', '2026-12-13')).toMatchObject({
    record: null, sessions: [], durationMinutes: 0, canClockIn: true, canClockOut: false, resetCount: 2,
  });
  expect(state.sessions[0]).toEqual({ ...original[0], archived_at: state.actual.toISOString(), archived_by: 'EMP-1' });
  expect(state.sessions[1]).toEqual({ ...original[1], archived_at: state.actual.toISOString(), archived_by: 'EMP-1' });
  expect(state.sessions[2]).toEqual(original[2]);
  expect(state.records.filter(row => row.emp_id === 'EMP-1').every(row => row.archived_at)).toBe(true);
  expect(state.records.find(row => row.emp_id === 'OTHER').archived_at).toBeUndefined();
  const audit = client.query.mock.calls.find(([sql]) => sql.includes("'ATTENDANCE_SIMULATION_RESET'"));
  expect(JSON.parse(audit[1][1])).toMatchObject({ reset_count: 2, modes: ['regular', 'wfh'] });
  await service.clockIn('EMP-1', 'regular', '2026-12-13T08:00:00+08:00');
  expect(await service.clockOut('EMP-1', 'regular', '2026-12-13T17:00:00+08:00')).toMatchObject({ durationMinutes: 540 });
});

test('reset rolls back archives if auditing fails', async () => {
  const { service, state } = fixture();
  await service.clockIn('EMP-1', 'regular', '2026-12-13T08:00:00+08:00');
  state.failAudit = true;
  await expect(service.reset('EMP-1', 'regular', '2026-12-13')).rejects.toThrow('Audit failed');
  expect(state.sessions[0].archived_at).toBeUndefined();
  expect(state.records[0].archived_at).toBeUndefined();
  expect((await service.getState('EMP-1', 'regular', '2026-12-13')).canClockOut).toBe(true);
});

test('split sessions publish one daily row without counting break gaps and midnight does not add a phantom day', async () => {
  const { service, state } = fixture();
  await service.clockIn('EMP-1', 'regular', '2026-12-13T08:00:00+08:00');
  await service.clockOut('EMP-1', 'regular', '2026-12-13T12:00:00+08:00');
  await service.clockIn('EMP-1', 'wfh', '2026-12-13T14:00:00+08:00');
  await service.clockOut('EMP-1', 'wfh', '2026-12-14T00:00:00+08:00');
  expect(state.records).toHaveLength(1);
  expect(state.records[0]).toMatchObject({ time_in: '08:00:00', time_out: '24:00:00', simulation_minutes: 840 });
});

test('saved edits move the daily attendance row and preserve original punch timestamps', async () => {
  const { service, state } = fixture();
  await service.clockIn('EMP-1', 'regular', '2026-12-13T08:00:00+08:00');
  await service.clockOut('EMP-1', 'regular', '2026-12-13T17:00:00+08:00');
  await service.editSession('EMP-1', '1', 'regular', '2026-12-14T09:00:00+08:00', '2026-12-14T17:00:00+08:00');
  expect(state.records[0].archived_at).toBeTruthy();
  expect(state.records[1]).toMatchObject({ date: '2026-12-14', time_in: '09:00:00', time_out: '17:00:00',
    status: 'Late', simulation_minutes: 480 });
  expect(state.sessions[0].actual_time_in).toBe('2026-12-13T03:45:00.000Z');
});

test('ordinary attendance and DTR corrections block publication/reset atomically', async () => {
  const { service, state } = fixture();
  state.records.push({ id: 10, emp_id: 'EMP-1', date: '2026-12-13', time_in: '09:00', source: 'Anviz CrossChex' });
  await expect(service.clockIn('EMP-1', 'regular', '2026-12-13T08:00:00+08:00')).rejects.toMatchObject({ status: 409 });
  expect(state.sessions).toHaveLength(0);
  expect(state.records[0].time_in).toBe('09:00');
  await service.clockIn('EMP-1', 'regular', '2026-12-14T08:00:00+08:00');
  state.corrections.push({ attendance_id: state.records[1].id });
  await expect(service.reset('EMP-1', 'regular', '2026-12-14')).rejects.toMatchObject({ status: 409 });
  expect(state.sessions[0].archived_at).toBeUndefined();
  expect(state.records[1].archived_at).toBeUndefined();
  expect(state.records[0].archived_at).toBeUndefined();
});

test('an overnight publication conflict rolls back the earlier day and leaves the session open', async () => {
  const { service, state } = fixture();
  await service.clockIn('EMP-1', 'regular', '2026-12-13T22:00:00+08:00');
  state.records.push({ id: 10, emp_id: 'EMP-1', date: '2026-12-14',
    time_in: '09:00', source: 'Anviz CrossChex' });
  await expect(service.clockOut('EMP-1', 'regular', '2026-12-14T06:00:00+08:00'))
    .rejects.toMatchObject({ status: 409 });
  expect(state.sessions[0].effective_time_out).toBeNull();
  expect(state.records[0]).toMatchObject({ time_in: '22:00:00', time_out: null, simulation_minutes: 0 });
  expect(state.records[1].time_in).toBe('09:00');
});

test('saving an old isolated session publishes it without altering actual timestamps', async () => {
  const { service, state } = fixture();
  await service.clockIn('EMP-1', 'regular', '2026-12-13T08:00:00+08:00');
  await service.clockOut('EMP-1', 'regular', '2026-12-13T17:00:00+08:00');
  state.sessions[0].affects_attendance = false;
  state.records = [];
  await service.editSession('EMP-1', '1', 'regular', '2026-12-13T08:00:00+08:00', '2026-12-13T17:00:00+08:00');
  expect(state.records[0]).toMatchObject({ simulation_minutes: 540, is_simulated: true });
  expect(state.sessions[0]).toMatchObject({ affects_attendance: true, actual_time_in: '2026-12-13T03:45:00.000Z' });
});

test('publishes exactly 31 dates but rejects 32 dates without closing the session', async () => {
  const allowed = fixture();
  await allowed.service.clockIn('EMP-1', 'regular', '2026-12-01T00:00:00+08:00');
  await allowed.service.clockOut('EMP-1', 'regular', '2027-01-01T00:00:00+08:00');
  expect(allowed.state.records).toHaveLength(31);
  const rejected = fixture();
  await rejected.service.clockIn('EMP-1', 'regular', '2026-12-01T00:00:00+08:00');
  await expect(rejected.service.clockOut('EMP-1', 'regular', '2027-01-02T00:00:00+08:00'))
    .rejects.toMatchObject({ status: 413 });
  expect(rejected.state.sessions[0].effective_time_out).toBeNull();
  expect(rejected.state.records).toHaveLength(1);
});

test.each([99, 100])('bounds published sessions across both clock modes when %i sessions already exist', async count => {
  const { service, state } = fixture();
  state.sessions = Array.from({ length: count }, (_, index) => ({
    id: index + 1, emp_id: 'EMP-1', mode: 'wfh', affects_attendance: true,
    effective_time_in: '2026-12-13T00:00:00.000Z', effective_time_out: '2026-12-13T00:00:00.000Z',
  }));
  if (count === 99) {
    await service.clockIn('EMP-1', 'regular', '2026-12-13T09:00:00+08:00');
    expect(state.records).toHaveLength(1);
  } else {
    await expect(service.clockIn('EMP-1', 'regular', '2026-12-13T09:00:00+08:00')).rejects.toMatchObject({ status: 413 });
    expect(state.sessions).toHaveLength(100);
    expect(state.records).toHaveLength(0);
  }
});
