jest.mock('../../db', () => ({ query: jest.fn() }));
const clock = require('../../utils/wfh-attendance');
const { createTimeClockService, REGULAR_SOURCE } = require('./time-clock-service');

function fixture() {
  const state = { records: [], onLeave: false, failAudit: false, shift: { shift_type: 'FLEXI', time_in: '09:30' } };
  const query = jest.fn(async (sql, params) => {
    if (/^(BEGIN|COMMIT|ROLLBACK|SET LOCAL)/.test(sql) || /pg_advisory_xact_lock/.test(sql)) return { rows: [] };
    if (/SELECT emp_id FROM employees/.test(sql)) return { rows: [{ emp_id: params[0] }] };
    if (/SELECT \* FROM attendance/.test(sql)) return { rows: state.records };
    if (/FROM leave_requests/.test(sql)) return { rows: state.onLeave ? [{}] : [] };
    if (/FROM employee_shifts/.test(sql)) return { rows: state.shift ? [state.shift] : [] };
    if (/INSERT INTO attendance/.test(sql)) {
      const [log_id, emp_id, date, time_in, status, source] = params;
      const record = { id: 7, log_id, emp_id, date, time_in, time_out: null, status, source };
      state.records = [record];
      return { rows: [record] };
    }
    if (/UPDATE attendance SET time_out/.test(sql)) {
      state.records = [{ ...state.records[0], time_out: params[0] }];
      return { rows: state.records };
    }
    if (/INSERT INTO audit_trail/.test(sql)) {
      if (state.failAudit) throw new Error('Audit write failed');
      return { rows: [] };
    }
    throw new Error(`Unexpected query: ${sql}`);
  });
  const client = { query, release: jest.fn() };
  const pool = { query, connect: jest.fn().mockResolvedValue(client) };
  return { state, client, pool, service: createTimeClockService(pool, clock) };
}

const now = new Date('2026-10-05T09:30:00+08:00');
let previousDebug;
beforeEach(() => {
  previousDebug = process.env.WFH_DEBUG_DAILY;
  process.env.WFH_DEBUG_DAILY = 'true';
});
afterEach(() => {
  if (previousDebug === undefined) delete process.env.WFH_DEBUG_DAILY;
  else process.env.WFH_DEBUG_DAILY = previousDebug;
});

test.each(['regular', 'wfh'])('%s saves shift-aware punches and audit atomically using Manila time', async mode => {
  const { state, client, service } = fixture();
  const punchedIn = await service.clockIn('EMP-1', mode, now);
  expect(punchedIn).toMatchObject({
    date: '2026-10-05', manilaTime: '09:30', canClockIn: false, canClockOut: false,
    record: { emp_id: 'EMP-1', time_in: '09:30', status: 'Present', source: mode === 'wfh' ? clock.WFH_SOURCE : REGULAR_SOURCE },
  });
  const shiftCall = client.query.mock.calls.find(([sql]) => /FROM employee_shifts/.test(sql));
  expect(shiftCall[1]).toEqual(['EMP-1', '2026-10-05']);
  expect(client.query).toHaveBeenCalledWith('SELECT pg_advisory_xact_lock(hashtext($1))', ['crosschex|EMP-1|2026-10-05']);
  await expect(service.clockIn('EMP-1', mode, now)).rejects.toMatchObject({ status: 400 });
  const punchedOut = await service.clockOut('EMP-1', mode, new Date('2026-10-05T18:30:00+08:00'));
  expect(punchedOut).toMatchObject({ canClockIn: false, canClockOut: false, record: { time_out: '18:30' } });
  await expect(service.clockOut('EMP-1', mode, new Date('2026-10-05T18:31:00+08:00'))).rejects.toMatchObject({ status: 400 });
  expect(state.records).toHaveLength(1);
  const audits = client.query.mock.calls.filter(([sql]) => /INSERT INTO audit_trail/.test(sql));
  expect(audits.map(([, params]) => params[1])).toEqual(mode === 'wfh' ? ['WFH_CLOCK_IN', 'WFH_CLOCK_OUT'] : ['TIME_CLOCK_IN', 'TIME_CLOCK_OUT']);
  expect(audits.every(([, params]) => params[0] === 'EMP-1')).toBe(true);
  expect(client.release).toHaveBeenCalledTimes(4);
});

test('regular clocking is available on Sundays and WFH daily access stays configurable', async () => {
  const { service } = fixture();
  const sunday = new Date('2026-11-22T09:30:00+08:00');
  expect(await service.getTodayStatus('EMP-1', 'wfh', sunday)).toMatchObject({ isFriday: false, dailyDebug: true, canClockIn: true });
  process.env.WFH_DEBUG_DAILY = 'false';
  expect(await service.getTodayStatus('EMP-1', 'wfh', sunday)).toMatchObject({ canClockIn: false });
  await expect(service.clockIn('EMP-1', 'wfh', sunday)).rejects.toMatchObject({ status: 403 });
  expect(await service.getTodayStatus('EMP-1', 'regular', sunday)).toMatchObject({ canClockIn: true, blockedReason: null });
});

test.each([
  ['regular', 'Web WFH (Friday)'],
  ['wfh', REGULAR_SOURCE],
  ['regular', 'CSV Import'],
  ['wfh', 'CrossChex FaceDeep 3'],
])('%s cannot change or finish attendance from %s', async (mode, source) => {
  const { state, client, service } = fixture();
  state.records = [{ id: 9, source, time_in: '08:00', time_out: null }];
  expect(await service.getTodayStatus('EMP-1', mode, now)).toMatchObject({ canClockIn: false, canClockOut: false });
  await expect(service.clockIn('EMP-1', mode, now)).rejects.toMatchObject({ status: 403 });
  await expect(service.clockOut('EMP-1', mode, now)).rejects.toMatchObject({ status: 403 });
  expect(client.query.mock.calls.some(([sql]) => /^(UPDATE|INSERT)/.test(sql))).toBe(false);
  expect(state.records[0]).toEqual({ id: 9, source, time_in: '08:00', time_out: null });
});

test('approved leave blocks both clocks without inserting attendance', async () => {
  const { state, client, service } = fixture();
  state.onLeave = true;
  for (const mode of ['regular', 'wfh']) {
    await expect(service.clockIn('EMP-1', mode, now)).rejects.toMatchObject({ status: 403, message: 'You are on approved leave for this date.' });
  }
  expect(client.query.mock.calls.some(([sql]) => /INSERT INTO attendance/.test(sql))).toBe(false);
});

test('time out requires a prior time in and a later server time', async () => {
  const { state, service } = fixture();
  await expect(service.clockOut('EMP-1', 'regular', now)).rejects.toMatchObject({ status: 400, message: 'You must time in before timing out.' });
  state.records = [{ id: 7, source: REGULAR_SOURCE, time_in: '09:30', time_out: null }];
  await expect(service.clockOut('EMP-1', 'regular', now)).rejects.toMatchObject({ status: 400, message: 'Time out must be after time in.' });
});

test.each(['regular', 'wfh'])('%s enforces the five-minute clock-in window and one-minute clock-out minimum', async mode => {
  const { state, service } = fixture();
  state.shift = { shift_type: 'FIXED', time_in: '07:00' };
  const early = new Date('2026-10-05T06:54:00+08:00');
  const earliest = new Date('2026-10-05T06:55:00+08:00');

  expect(await service.getTodayStatus('EMP-1', mode, early)).toMatchObject({
    clockInAvailableAt: '06:55',
    canClockIn: false,
  });
  await expect(service.clockIn('EMP-1', mode, early)).rejects.toMatchObject({
    status: 400,
    message: 'You can clock in starting at 06:55.',
  });
  await expect(service.clockIn('EMP-1', mode, earliest)).resolves.toMatchObject({
    canClockOut: false,
    clockOutAvailableAt: '06:56',
  });
  expect(await service.getTodayStatus('EMP-1', mode, new Date('2026-10-05T06:55:59+08:00'))).toMatchObject({
    canClockOut: false,
    clockOutAvailableAt: '06:56',
  });
  await expect(service.clockOut('EMP-1', mode, new Date('2026-10-05T06:55:59+08:00'))).rejects.toMatchObject({
    status: 400,
    message: 'Time out must be after time in.',
  });
  expect(await service.getTodayStatus('EMP-1', mode, new Date('2026-10-05T06:56:00+08:00'))).toMatchObject({
    canClockOut: true,
  });
  await expect(service.clockOut('EMP-1', mode, new Date('2026-10-05T06:56:00+08:00'))).resolves.toMatchObject({
    canClockOut: false,
    record: { time_out: '06:56' },
  });
});

test('clock-in eligibility follows later shifts without allowing clock-in before 6:55 AM', async () => {
  const { state, service } = fixture();
  state.shift = { shift_type: 'FIXED', time_in: '08:00' };
  expect(await service.getTodayStatus('EMP-1', 'regular', new Date('2026-10-05T07:54:00+08:00'))).toMatchObject({
    clockInAvailableAt: '07:55',
    canClockIn: false,
  });
  state.shift.time_in = '06:00';
  expect(await service.getTodayStatus('EMP-1', 'regular', new Date('2026-10-05T06:55:00+08:00'))).toMatchObject({
    clockInAvailableAt: '06:55',
    canClockIn: true,
  });
});

test('an audit failure rolls back the punch and does not report success', async () => {
  const { state, client, service } = fixture();
  state.failAudit = true;
  await expect(service.clockIn('EMP-1', 'regular', now)).rejects.toThrow('Audit write failed');
  expect(client.query).toHaveBeenCalledWith('ROLLBACK');
  expect(client.query).not.toHaveBeenCalledWith('COMMIT');
  expect(client.release).toHaveBeenCalledTimes(1);
});

test('multiple existing daily records require HR review instead of selecting an arbitrary punch', async () => {
  const { state, service } = fixture();
  state.records = [{ source: REGULAR_SOURCE, time_in: '08:00' }, { source: REGULAR_SOURCE, time_in: '08:01' }];
  const status = await service.getTodayStatus('EMP-1', 'regular', now);
  expect(status).toMatchObject({ canClockIn: false, canClockOut: false });
  expect(status.blockedReason).toMatch(/Multiple attendance records/);
});
