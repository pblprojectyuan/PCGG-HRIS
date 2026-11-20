const { createHolidayCalendarSync } = require('./holiday-calendar-sync');

describe('holiday calendar sync', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test('runs on start and then on every interval', async () => {
    const service = { ensureCalendar: jest.fn().mockResolvedValue({ years: [2026, 2027, 2028], inserted: 0 }) };
    const sync = createHolidayCalendarSync(service, { intervalMs: 1000, logger: { log: jest.fn(), error: jest.fn() } });

    sync.start();
    expect(service.ensureCalendar).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(3000);
    expect(service.ensureCalendar).toHaveBeenCalledTimes(4);

    sync.stop();
    await jest.advanceTimersByTimeAsync(3000);
    expect(service.ensureCalendar).toHaveBeenCalledTimes(4);
  });

  test('does not start twice', () => {
    const service = { ensureCalendar: jest.fn().mockResolvedValue({ years: [], inserted: 0 }) };
    const sync = createHolidayCalendarSync(service, { logger: { log: jest.fn(), error: jest.fn() } });

    sync.start();
    sync.start();
    sync.stop();

    expect(service.ensureCalendar).toHaveBeenCalledTimes(1);
  });

  test('logs failures without throwing so the timer keeps running', async () => {
    const logger = { log: jest.fn(), error: jest.fn() };
    const service = { ensureCalendar: jest.fn().mockRejectedValue(new Error('db down')) };
    const sync = createHolidayCalendarSync(service, { logger });

    await expect(sync.run()).resolves.toBeUndefined();
    expect(logger.error).toHaveBeenCalledWith('[Holidays] Calendar sync failed:', 'db down');
  });

  test('reports generated holidays', async () => {
    const logger = { log: jest.fn(), error: jest.fn() };
    const service = { ensureCalendar: jest.fn().mockResolvedValue({ years: [2026, 2027, 2028], inserted: 46 }) };

    await createHolidayCalendarSync(service, { logger }).run();

    expect(logger.log).toHaveBeenCalledWith('[Holidays] Generated 46 Philippine holidays for 2026, 2027, 2028.');
  });
});
