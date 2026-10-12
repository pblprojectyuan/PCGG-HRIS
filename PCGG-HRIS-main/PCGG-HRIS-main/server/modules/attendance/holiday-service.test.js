const { createHolidayService } = require('./holiday-service');

describe('attendance holiday service', () => {
  let pool;
  let service;

  beforeEach(() => {
    pool = { query: jest.fn() };
    service = createHolidayService(pool);
  });

  test('lists holidays with optional year, type, and date-range filters', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 1, holiday_name: 'Founders Day' }] });

    await expect(service.listHolidays({
      year: '2026', type: 'Regular Holiday', date_from: '2026-01-01', date_to: '2026-12-31',
    })).resolves.toEqual([{ id: 1, holiday_name: 'Founders Day' }]);

    expect(pool.query.mock.calls[0][1]).toEqual([2026, 'Regular Holiday', '2026-01-01', '2026-12-31']);
    expect(pool.query.mock.calls[0][0]).toContain('EXTRACT(YEAR FROM holiday_date) = $1');
    expect(pool.query.mock.calls[0][0]).toContain('ORDER BY holiday_date ASC');
  });

  test('lists suspensions filtered by year', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 2, suspension_date: '2026-10-01' }] });

    await expect(service.listSuspensions({ year: '2026' })).resolves.toEqual([{ id: 2, suspension_date: '2026-10-01' }]);
    expect(pool.query.mock.calls[0][1]).toEqual([2026]);
    expect(pool.query.mock.calls[0][0]).toContain('EXTRACT(YEAR FROM suspension_date) = $1');
  });

  test('checks both holiday and suspension state for a date', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ holiday_type: 'Special Non-Working Holiday' }] })
      .mockResolvedValueOnce({ rows: [{ id: 4 }] });

    await expect(service.checkDate('2026-10-01')).resolves.toEqual({
      is_holiday: true,
      is_suspension: true,
      holiday_type: 'Special Non-Working Holiday',
    });
  });

  test('creates a holiday with existing defaults and best-effort audit logging', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 1, holiday_type: 'Regular Holiday', is_nationwide: true }] })
      .mockResolvedValueOnce({ rows: [] });

    await expect(service.createHoliday({ holiday_date: '2026-12-25', holiday_name: 'Christmas' }, 'HR-1'))
      .resolves.toEqual({ id: 1, holiday_type: 'Regular Holiday', is_nationwide: true });

    expect(pool.query.mock.calls[0][1]).toEqual([
      '2026-12-25', 'Christmas', 'Regular Holiday', true, null, 'HR-1',
    ]);
    expect(pool.query.mock.calls[1][1][1]).toBe('HOLIDAY_CREATED');
  });

  test('validates required holiday fields and preserves explicit nationwide false', async () => {
    await expect(service.createHoliday({ holiday_name: 'Holiday' }, 'HR-1'))
      .rejects.toMatchObject({ status: 400, message: 'holiday_date is required.' });
    await expect(service.createHoliday({ holiday_date: '2026-12-25' }, 'HR-1'))
      .rejects.toMatchObject({ status: 400, message: 'holiday_name is required.' });

    pool.query.mockResolvedValueOnce({ rows: [{ id: 2 }] }).mockResolvedValueOnce({ rows: [] });
    await service.createHoliday({ holiday_date: '2026-12-25', holiday_name: 'Regional', is_nationwide: false }, 'HR-1');
    expect(pool.query.mock.calls[0][1][3]).toBe(false);
  });

  test('creates work suspension with optional fields normalized to null', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 3, suspension_type: 'Typhoon' }] })
      .mockResolvedValueOnce({ rows: [] });

    await expect(service.createSuspension({ suspension_date: '2026-10-01', suspension_type: 'Typhoon' }, 'HR-1'))
      .resolves.toEqual({ id: 3, suspension_type: 'Typhoon' });
    expect(pool.query.mock.calls[0][1]).toEqual(['2026-10-01', 'Typhoon', null, null, 'HR-1']);
    expect(pool.query.mock.calls[1][1][1]).toBe('SUSPENSION_CREATED');
  });

  test('archives a suspension and returns null when no suspension exists', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 3, suspension_date: '2026-10-01', suspension_type: 'Typhoon' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    await expect(service.archiveSuspension('3', 'HR-1')).resolves.toEqual({
      message: 'Work suspension archived successfully.',
    });
    await expect(service.archiveSuspension('missing', 'HR-1')).resolves.toBeNull();
  });

  test('updates a holiday and records its old/new audit summary', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 1, holiday_date: '2026-12-25', holiday_name: 'Christmas', holiday_type: 'Regular Holiday', is_nationwide: true }] })
      .mockResolvedValueOnce({ rows: [{ id: 1, holiday_date: '2026-12-26', holiday_name: 'Christmas', holiday_type: 'Regular Holiday', is_nationwide: false }] })
      .mockResolvedValueOnce({ rows: [] });

    const result = await service.updateHoliday('1', { holiday_date: '2026-12-26', is_nationwide: false }, 'HR-1');

    expect(result.holiday_date).toBe('2026-12-26');
    expect(pool.query.mock.calls[2][1][1]).toBe('HOLIDAY_UPDATED');
    expect(JSON.parse(pool.query.mock.calls[2][1][4])).toMatchObject({ holiday_date: '2026-12-25', is_nationwide: true });
    expect(JSON.parse(pool.query.mock.calls[2][1][5])).toMatchObject({ holiday_date: '2026-12-26', is_nationwide: false });
  });

  test('returns null for missing holiday updates and deletes', async () => {
    pool.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] });

    await expect(service.updateHoliday('missing', {}, 'HR-1')).resolves.toBeNull();
    await expect(service.archiveHoliday('missing', 'HR-1')).resolves.toBeNull();
  });

  test('archives a holiday and returns its established response', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 1, holiday_date: '2026-12-25', holiday_name: 'Christmas', holiday_type: 'Regular Holiday' }] })
      .mockResolvedValueOnce({ rows: [] });

    await expect(service.archiveHoliday('1', 'HR-1')).resolves.toEqual({ message: 'Holiday archived successfully.' });
    expect(pool.query.mock.calls[1][1][1]).toBe('HOLIDAY_ARCHIVED');
  });
})
