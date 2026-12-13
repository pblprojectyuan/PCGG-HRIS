const { createAttendanceSimulationService } = require('./attendance-simulation-service');

function fixture() {
  const state = { sessions: [], actual: new Date('2026-12-13T11:45:00+08:00'), failAudit: false };
  let snapshot;
  const query = jest.fn(async (sql, params = []) => {
    if (sql === 'BEGIN') { snapshot = state.sessions.map(row => ({ ...row })); return { rows: [] }; }
    if (sql === 'ROLLBACK') { state.sessions = snapshot; return { rows: [] }; }
    if (/^(COMMIT|SET LOCAL)/.test(sql) || /pg_advisory_xact_lock/.test(sql)) return { rows: [] };
    if (/INSERT INTO audit_trail/.test(sql)) {
      if (state.failAudit) throw new Error('Audit failed');
      return { rows: [] };
    }
    if (/INSERT INTO attendance_simulation_sessions/.test(sql)) {
      const [emp_id, mode, effective_time_in, actual_time_in] = params;
      const row = { id: state.sessions.length + 1, emp_id, mode, effective_time_in, actual_time_in,
        effective_time_out: null, actual_time_out: null, is_simulated: true };
      state.sessions.push(row);
      return { rows: [{ id: row.id }] };
    }
    if (/UPDATE attendance_simulation_sessions/.test(sql)) {
      const row = state.sessions.find(session => session.id === params[2]);
      row.effective_time_out = params[0];
      row.actual_time_out = params[1];
      return { rows: [{ id: row.id }] };
    }
    if (/FROM attendance_simulation_sessions/.test(sql)) {
      let rows = state.sessions.filter(row => row.emp_id === params[0]);
      if (/effective_time_out IS NULL AND/.test(sql)) {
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
  expect(client.query.mock.calls.some(([sql]) => /INSERT INTO attendance \(/.test(sql))).toBe(false);
  const audit = client.query.mock.calls.find(([sql]) => /INSERT INTO audit_trail/.test(sql));
  expect(JSON.parse(audit[1][3])).toMatchObject({ actual_timestamp: '2026-12-13T03:45:00.000Z', is_simulated: true });
});

test('allows split sessions and partitions overnight duration across Manila dates', async () => {
  const { service } = fixture();
  await service.clockIn('EMP-1', 'regular', '2026-12-13T03:00:00+08:00');
  await service.clockOut('EMP-1', 'regular', '2026-12-13T04:00:00+08:00');
  await service.clockIn('EMP-1', 'regular', '2026-12-13T22:00:00+08:00');
  await service.clockOut('EMP-1', 'regular', '2026-12-14T06:00:00+08:00');
  expect(await service.getState('EMP-1', 'regular', '2026-12-13')).toMatchObject({ durationMinutes: 180 });
  expect(await service.getState('EMP-1', 'regular', '2026-12-14')).toMatchObject({ durationMinutes: 360 });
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
