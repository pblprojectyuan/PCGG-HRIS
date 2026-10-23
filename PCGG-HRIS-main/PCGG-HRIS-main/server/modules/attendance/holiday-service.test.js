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

  test('creates a holiday with a selected type and optional description', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 1, holiday_type: 'Regular Holiday', is_nationwide: true }] })
      .mockResolvedValueOnce({ rows: [] });

    await expect(service.createHoliday({
      holiday_date: '2026-12-25', holiday_name: 'Christmas', holiday_type: 'Regular Holiday',
    }, 'HR-1'))
      .resolves.toEqual({ id: 1, holiday_type: 'Regular Holiday', is_nationwide: true });

    expect(pool.query.mock.calls[0][1]).toEqual([
      '2026-12-25', 'Christmas', 'Regular Holiday', true, null, 'HR-1',
    ]);
    expect(pool.query.mock.calls[1][1][1]).toBe('HOLIDAY_CREATED');
  });

  test('validates required holiday fields and preserves explicit nationwide false', async () => {
    await expect(service.createHoliday({ holiday_name: 'Holiday' }, 'HR-1'))
      .rejects.toMatchObject({ status: 400, message: 'Holiday date is required.' });
    await expect(service.createHoliday({ holiday_date: '2026-12-25' }, 'HR-1'))
      .rejects.toMatchObject({ status: 400, message: 'Holiday name is required.' });

    pool.query.mockResolvedValueOnce({ rows: [{ id: 2 }] }).mockResolvedValueOnce({ rows: [] });
    await service.createHoliday({
      holiday_date: '2026-12-25', holiday_name: 'Regional', holiday_type: 'Local Holiday', is_nationwide: false,
    }, 'HR-1');
    expect(pool.query.mock.calls[0][1][3]).toBe(false);
  });

  test.each([
    [{ holiday_date: '' }, 'Holiday date is required.'],
    [{ holiday_date: '2026-02-30' }, 'Holiday date must be a valid date.'],
    [{ holiday_name: '   ' }, 'Holiday name is required.'],
    [{ holiday_name: null }, 'Holiday name is required.'],
    [{ holiday_name: 'a'.repeat(201) }, 'Holiday name must be 200 characters or fewer.'],
    [{ holiday_type: undefined }, 'Select a valid holiday type.'],
    [{ holiday_type: '' }, 'Select a valid holiday type.'],
    [{ holiday_type: 'Invalid' }, 'Select a valid holiday type.'],
    [{ is_nationwide: 'false' }, 'Nationwide must be true or false.'],
    [{ description: {} }, 'Description must be text or null.'],
  ])('rejects invalid holiday input %j without writing data', async (overrides, message) => {
    await expect(service.createHoliday({
      holiday_date: '2026-12-25', holiday_name: 'Christmas',
      holiday_type: 'Regular Holiday', ...overrides,
    }, 'HR-1')).rejects.toMatchObject({ status: 400, message });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test.each([undefined, null, '', '   '])('allows optional description %j', async description => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 1 }] }).mockResolvedValueOnce({ rows: [] });
    await service.createHoliday({
      holiday_date: '2026-12-25', holiday_name: '  Christmas  ',
      holiday_type: 'Regular Holiday', description,
    }, 'HR-1');
    expect(pool.query.mock.calls[0][1][1]).toBe('Christmas');
    expect(pool.query.mock.calls[0][1][4]).toBeNull();
  });

  test.each(['Weather', 'Emergency', 'Government Order', 'Other'])(
    'creates a complete %s suspension with trimmed text and a historical date',
    async suspension_type => {
      const row = {
        id: 3, suspension_date: '2020-10-01', suspension_type,
        reason: 'Heavy rain', affected_areas: 'Metro Manila',
      };
      pool.query.mockResolvedValueOnce({ rows: [row] })
        .mockResolvedValueOnce({ rows: [] });

      await expect(service.createSuspension({
        suspension_date: '2020-10-01', suspension_type,
        reason: '  Heavy rain  ', affected_areas: '  Metro Manila  ',
      }, 'HR-1')).resolves.toEqual(row);
      expect(pool.query.mock.calls[0][1]).toEqual([
        '2020-10-01', suspension_type, 'Heavy rain', 'Metro Manila', 'HR-1',
      ]);
      expect(pool.query.mock.calls[1][1][1]).toBe('SUSPENSION_CREATED');
    }
  );

  test('rejects an empty suspension payload without writing data', async () => {
    await expect(service.createSuspension()).rejects.toMatchObject({
      status: 400, message: 'Suspension date is required.',
    });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test.each([
    [{ suspension_date: undefined }, 'Suspension date is required.'],
    [{ suspension_date: null }, 'Suspension date is required.'],
    [{ suspension_date: '' }, 'Suspension date is required.'],
    [{ suspension_date: '2026-02-30' }, 'Suspension date must be a valid date.'],
    [{ suspension_date: '2026-13-01' }, 'Suspension date must be a valid date.'],
    [{ suspension_date: '2026-2-3' }, 'Suspension date must be a valid date.'],
    [{ suspension_date: '2025-02-29' }, 'Suspension date must be a valid date.'],
    [{ suspension_type: undefined }, 'Select a valid suspension type.'],
    [{ suspension_type: null }, 'Select a valid suspension type.'],
    [{ suspension_type: '' }, 'Select a valid suspension type.'],
    [{ suspension_type: 'Typhoon' }, 'Select a valid suspension type.'],
    [{ reason: undefined }, 'Reason is required.'],
    [{ reason: null }, 'Reason is required.'],
    [{ reason: '   ' }, 'Reason is required.'],
    [{ reason: '\n\t' }, 'Reason is required.'],
    [{ reason: 123 }, 'Reason is required.'],
    [{ affected_areas: undefined }, 'Affected areas are required.'],
    [{ affected_areas: null }, 'Affected areas are required.'],
    [{ affected_areas: '   ' }, 'Affected areas are required.'],
    [{ affected_areas: '\n\t' }, 'Affected areas are required.'],
    [{ affected_areas: {} }, 'Affected areas are required.'],
  ])('rejects invalid suspension input %j without writing data', async (overrides, message) => {
    await expect(service.createSuspension({
      suspension_date: '2026-10-01', suspension_type: 'Weather',
      reason: 'Heavy rain', affected_areas: 'Metro Manila', ...overrides,
    }, 'HR-1')).rejects.toMatchObject({ status: 400, message });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('propagates suspension write failures without claiming success', async () => {
    const error = new Error('Database unavailable');
    pool.query.mockRejectedValueOnce(error);
    await expect(service.createSuspension({
      suspension_date: '2026-10-01', suspension_type: 'Weather',
      reason: 'Heavy rain', affected_areas: 'Metro Manila',
    }, 'HR-1')).rejects.toBe(error);
    expect(pool.query).toHaveBeenCalledTimes(1);
  });

  test('preserves best-effort audit logging for complete suspensions', async () => {
    const error = new Error('Audit unavailable');
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    pool.query.mockResolvedValueOnce({ rows: [{ id: 3, suspension_type: 'Weather' }] })
      .mockRejectedValueOnce(error);
    try {
      await expect(service.createSuspension({
        suspension_date: '2026-10-01', suspension_type: 'Weather',
        reason: 'Heavy rain', affected_areas: 'Metro Manila',
      }, 'HR-1')).resolves.toMatchObject({ id: 3 });
      expect(log).toHaveBeenCalledWith('Error logging audit trail:', error);
    } finally {
      log.mockRestore();
    }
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

  test('rejects blank required values on update instead of silently retaining them', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{
      id: 1, holiday_date: '2026-12-25', holiday_name: 'Christmas',
      holiday_type: 'Regular Holiday', is_nationwide: true,
    }] });
    await expect(service.updateHoliday('1', { holiday_name: '  ' }, 'HR-1'))
      .rejects.toMatchObject({ status: 400, message: 'Holiday name is required.' });
    expect(pool.query).toHaveBeenCalledTimes(1);
  });

  test.each([null, '', '   '])('allows description to be cleared to null on update with %j', async description => {
    pool.query
      .mockResolvedValueOnce({ rows: [{
        id: 1, holiday_date: '2026-12-25', holiday_name: 'Christmas',
        holiday_type: 'Regular Holiday', is_nationwide: true, description: 'Old note',
      }] })
      .mockResolvedValueOnce({ rows: [{ id: 1, description: null }] })
      .mockResolvedValueOnce({ rows: [] });
    await service.updateHoliday('1', { description }, 'HR-1');
    expect(pool.query.mock.calls[1][0]).toContain('description   = $6');
    expect(pool.query.mock.calls[1][1][5]).toBeNull();
  });

  test('preserves an omitted description during a partial historical update', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{
        id: 1, holiday_date: '2020-12-25', holiday_name: 'Christmas',
        holiday_type: 'Regular Holiday', is_nationwide: true, description: '  Keep this  ',
      }] })
      .mockResolvedValueOnce({ rows: [{ id: 1 }] })
      .mockResolvedValueOnce({ rows: [] });
    await service.updateHoliday('1', { is_nationwide: false }, 'HR-1');
    expect(pool.query.mock.calls[1][1]).toEqual([
      '1', '2020-12-25', 'Christmas', 'Regular Holiday', false, '  Keep this  ',
    ]);
  });

  test('archives a holiday and returns its established response', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 1, holiday_date: '2026-12-25', holiday_name: 'Christmas', holiday_type: 'Regular Holiday' }] })
      .mockResolvedValueOnce({ rows: [] });

    await expect(service.archiveHoliday('1', 'HR-1')).resolves.toEqual({ message: 'Holiday archived successfully.' });
    expect(pool.query.mock.calls[1][1][1]).toBe('HOLIDAY_ARCHIVED');
  });

  describe('automatic Philippine holiday calendar', () => {
    const insertCalls = () => pool.query.mock.calls.filter(([sql]) => sql.includes('INSERT INTO holidays'));

    test('defaults the holiday list to the current year when no year or range is given', async () => {
      pool.query.mockResolvedValue({ rows: [] });

      await service.listHolidays({});

      const currentYear = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric' }).format(new Date()));
      expect(pool.query.mock.calls[0][1]).toEqual([currentYear]);
      expect(pool.query.mock.calls[0][0]).toContain('EXTRACT(YEAR FROM holiday_date) = $1');
    });

    test('does not force a year when an explicit date range is requested', async () => {
      pool.query.mockResolvedValue({ rows: [] });

      await service.listHolidays({ date_from: '2026-12-01', date_to: '2027-01-31' });

      expect(pool.query.mock.calls[0][1]).toEqual(['2026-12-01', '2027-01-31']);
    });

    test('generates the current year and the next two years', async () => {
      pool.query.mockResolvedValue({ rowCount: 1, rows: [] });

      const result = await service.ensureCalendar(new Date('2026-10-23T08:00:00Z'));

      expect(result.years).toEqual([2026, 2027, 2028]);
      expect(result.inserted).toBe(insertCalls().length);
      const years = new Set(insertCalls().map(([, params]) => params[0].slice(0, 4)));
      expect([...years].sort()).toEqual(['2026', '2027', '2028']);
      expect(insertCalls().map(([, params]) => params[0])).toContain('2027-03-26'); // Good Friday 2027
    });

    test('rolls forward at the new year using Philippine time', async () => {
      pool.query.mockResolvedValue({ rowCount: 0, rows: [] });

      // 2026-12-31 17:00 UTC is already 2027-01-01 in Manila (UTC+8).
      const result = await service.ensureCalendar(new Date('2026-12-31T17:00:00Z'));

      expect(result.years).toEqual([2027, 2028, 2029]);
    });

    test('never overwrites existing, edited or archived holidays', async () => {
      pool.query.mockResolvedValue({ rowCount: 0, rows: [] });

      const result = await service.ensureCalendar(new Date('2026-10-23T08:00:00Z'));

      const sql = insertCalls()[0][0];
      expect(sql).toContain('WHERE NOT EXISTS');
      expect(sql).toContain('calendar_key = $5::text');
      expect(sql).toContain('LOWER(holiday_name) = LOWER($2::text)');
      expect(sql).toContain('ON CONFLICT (holiday_date) DO NOTHING');
      expect(sql).not.toContain('archived_at IS NULL');
      expect(result.inserted).toBe(0);
      expect(pool.query.mock.calls.some(([q]) => q.includes('INSERT INTO audit_trail'))).toBe(false);
    });

    test('audits generation only when holidays were added', async () => {
      pool.query.mockResolvedValue({ rowCount: 1, rows: [] });

      const result = await service.ensureCalendar(new Date('2026-10-23T08:00:00Z'));

      const auditCall = pool.query.mock.calls.find(([q]) => q.includes('INSERT INTO audit_trail'));
      expect(auditCall[1][1]).toBe('HOLIDAY_CALENDAR_GENERATED');
      expect(auditCall[1][5]).toBe('SYSTEM');
      expect(JSON.parse(auditCall[1][4])).toEqual({ years: [2026, 2027, 2028], holidays_added: result.inserted });
    });
  });
});
