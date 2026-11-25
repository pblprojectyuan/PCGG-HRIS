const { createShiftTemplateService } = require('./shift-template-service');

describe('shift template service', () => {
  let pool;
  let service;

  beforeEach(() => {
    pool = { query: jest.fn() };
    service = createShiftTemplateService(pool);
  });

  test('lists all templates by default and active templates when requested', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 1 }] });

    await service.list({});
    expect(pool.query.mock.calls[0][0]).not.toContain('WHERE is_active');
    expect(pool.query.mock.calls[0][0]).toContain('ORDER BY shift_name ASC');

    await service.list({ active_only: '1' });
    expect(pool.query.mock.calls[1][0]).toContain('is_active = true');
  });

  test('validates required fields and fixed-shift time order', async () => {
    await expect(service.create({}, 'HR-1'))
      .rejects.toMatchObject({ status: 400, message: 'shift_name is required.' });
    await expect(service.create({
      shift_name: 'Day', shift_code: 'DAY', time_in: '17:00', time_out: '08:00',
    }, 'HR-1')).rejects.toMatchObject({ status: 400, message: 'time_out must be after time_in.' });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('creates a fixed template with defaults and audits it', async () => {
    const template = { id: 3, shift_name: 'Day', shift_code: 'DAY', time_in: '08:00', time_out: '17:00' };
    pool.query
      .mockResolvedValueOnce({ rows: [template] })
      .mockResolvedValueOnce({ rows: [] });

    const result = await service.create({
      shift_name: 'Day', shift_code: 'DAY', time_in: '08:00', time_out: '17:00',
    }, 'HR-1');

    expect(result).toEqual(template);
    expect(pool.query.mock.calls[0][1]).toEqual([
      'Day', 'DAY', '08:00', '17:00', 60, true, 'FIXED', null, 8,
    ]);
    expect(pool.query.mock.calls[1][1][1]).toBe('SHIFT_TEMPLATE_CREATED');
  });

  test('allows FLEXI windows that cross clock-time order', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 4, shift_type: 'FLEXI' }] })
      .mockResolvedValueOnce({ rows: [] });

    const result = await service.create({
      shift_name: 'Flex', shift_code: 'FLEX', time_in: '10:00', time_out: '08:00', shift_type: 'FLEXI',
    }, 'HR-1');

    expect(result.shift_type).toBe('FLEXI');
    expect(pool.query.mock.calls[0][1][6]).toBe('FLEXI');
  });

  test('updates an existing template and records old/new values', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{
        id: 3, shift_name: 'Day', shift_code: 'DAY', time_in: '08:00', time_out: '17:00',
        shift_type: 'FIXED', is_active: true,
      }] })
      .mockResolvedValueOnce({ rows: [{
        id: 3, shift_name: 'Day', shift_code: 'DAY', time_in: '09:00', time_out: '17:00',
        shift_type: 'FIXED', is_active: true,
      }] })
      .mockResolvedValueOnce({ rows: [] });

    const result = await service.update('3', { time_in: '09:00' }, 'HR-1');

    expect(result.time_in).toBe('09:00');
    expect(pool.query.mock.calls[1][1][0]).toBe('3');
    expect(pool.query.mock.calls[2][1][1]).toBe('SHIFT_TEMPLATE_UPDATED');
  });

  test('validates partial time updates against current template values', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{
      id: 3, shift_type: 'FIXED', time_in: '08:00', time_out: '17:00',
    }] });

    await expect(service.update('3', { time_in: '18:00' }, 'HR-1'))
      .rejects.toMatchObject({ status: 400, message: 'time_out must be after time_in.' });
    expect(pool.query).toHaveBeenCalledTimes(1);
  });

  test('returns null when updating or deleting a missing template', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ count: '0' }] })
      .mockResolvedValueOnce({ rows: [{ count: '0' }] })
      .mockResolvedValueOnce({ rows: [] });

    expect(await service.update('404', {}, 'HR-1')).toBeNull();
    expect(await service.archive('404', 'HR-1')).toBeNull();
  });

  test('blocks archiving when employee assignments reference the template', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ count: '1' }] });

    await expect(service.archive('3', 'HR-1')).rejects.toMatchObject({
      status: 400,
      message: 'Cannot archive shift template with existing employee assignments.',
    });
    expect(pool.query).toHaveBeenCalledTimes(1);
  });

  test('archives stale shift-change requests before archiving an unused template', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ count: '0' }] })
      .mockResolvedValueOnce({ rows: [{ count: '2' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 3, shift_name: 'Day', shift_code: 'DAY' }] })
      .mockResolvedValueOnce({ rows: [] });

    const result = await service.archive('3', 'HR-1');

    expect(pool.query.mock.calls[2][0]).toContain('UPDATE shift_change_requests SET archived_at');
    expect(pool.query.mock.calls[3][0]).toContain('UPDATE shift_templates SET archived_at');
    expect(pool.query.mock.calls[4][1][1]).toBe('SHIFT_TEMPLATE_ARCHIVED');
    expect(result).toEqual({ message: 'Shift template archived successfully.' });
  });
});
