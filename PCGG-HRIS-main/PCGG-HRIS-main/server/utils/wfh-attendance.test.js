jest.mock('../db', () => ({ query: jest.fn() }));
const { buildWfhStatus } = require('./wfh-attendance');
const pool = require('../db');
const { assertCanClockIn, assertCanClockOut } = require('./wfh-attendance');

test('daily debugging permits non-Friday clocking without overriding leave or biometric conflicts', () => {
  const options = { date: '2026-10-01', time: '08:00', isFriday: false, dailyDebug: true };
  expect(buildWfhStatus('E1', null, options).canClockIn).toBe(true);
  expect(buildWfhStatus('E1', null, { ...options, onLeave: true }).canClockIn).toBe(false);
  expect(buildWfhStatus('E1', { source: 'CrossChex', time_in: '08:00' }, options).canClockIn).toBe(false);
  expect(buildWfhStatus('E1', null, { ...options, dailyDebug: false }).canClockIn).toBe(false);
});

test('daily debug gate applies to clock-in and clock-out and can be disabled', async () => {
  const previous = process.env.WFH_DEBUG_DAILY;
  const monday = new Date('2026-10-05T09:00:00+08:00');
  try {
    process.env.WFH_DEBUG_DAILY = 'true';
    pool.query.mockReset().mockResolvedValueOnce({ rows: [], rowCount: 0 }).mockResolvedValueOnce({ rows: [], rowCount: 0 });
    await expect(assertCanClockIn('E1', monday)).resolves.toMatchObject({ canClockIn: true, isFriday: false });
    pool.query.mockReset().mockResolvedValueOnce({ rows: [{ time_in: '08:00', source: 'Web WFH (Friday)' }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 });
    await expect(assertCanClockOut('E1', monday)).resolves.toMatchObject({ canClockOut: true });
    process.env.WFH_DEBUG_DAILY = 'false';
    pool.query.mockReset().mockResolvedValue({ rows: [], rowCount: 0 });
    await expect(assertCanClockIn('E1', monday)).rejects.toMatchObject({ status: 403 });
  } finally {
    if (previous === undefined) delete process.env.WFH_DEBUG_DAILY;
    else process.env.WFH_DEBUG_DAILY = previous;
  }
});
