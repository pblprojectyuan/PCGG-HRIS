const { createAttendanceStatusService } = require('./attendance-status-service');

describe('attendance status service', () => {
  let pool;
  let service;
  const hr = { emp_id: 'HR-1', role: 'HR Administrator' };
  const employee = { emp_id: 'EMP-1', role: 'Regular Employee' };

  beforeEach(() => {
    pool = { query: jest.fn() };
    service = createAttendanceStatusService(pool);
  });

  test('lists active statuses by default and everything on request', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 1, name: 'Present' }] });
    await expect(service.list()).resolves.toEqual([{ id: 1, name: 'Present' }]);
    expect(pool.query.mock.calls[0][0]).toContain('WHERE is_active = TRUE');
    await service.list({ includeInactive: true });
    expect(pool.query.mock.calls[1][0]).not.toContain('WHERE is_active');
  });

  describe('create', () => {
    test('adds a trimmed status and audits it', async () => {
      pool.query.mockResolvedValueOnce({ rows: [{ id: 9, name: 'Rest Day' }] }).mockResolvedValueOnce({ rows: [] });
      await expect(service.create(hr, { name: '  Rest   Day ', description: 'Weekly rest' })).resolves.toEqual({ id: 9, name: 'Rest Day' });
      expect(pool.query.mock.calls[0][1]).toEqual(['Rest Day', 'Weekly rest', 'HR-1']);
      expect(pool.query.mock.calls[1][1][1]).toBe('ATTENDANCE_STATUS_ADDED');
    });

    test('is HR only', async () => {
      await expect(service.create(employee, { name: 'Training' })).rejects.toMatchObject({ status: 403 });
      expect(pool.query).not.toHaveBeenCalled();
    });

    test.each([
      [{ name: 'A' }, 'Status name must be 2 to 20 characters.'],
      [{ name: 'x'.repeat(21) }, 'Status name must be 2 to 20 characters.'],
      [{ name: '<b>Hi</b>' }, 'Status name can only use letters, numbers, spaces, hyphens, slashes and &.'],
      [{ name: 'late' }, '"Late" is calculated automatically and cannot be added as a status.'],
      [{ name: 'Training', description: 'x'.repeat(201) }, 'Description must be 200 characters or fewer.'],
      [{}, 'Status name must be 2 to 20 characters.'],
    ])('rejects %j', async (body, message) => {
      await expect(service.create(hr, body)).rejects.toMatchObject({ status: 400, message });
      expect(pool.query).not.toHaveBeenCalled();
    });

    test('rejects a duplicate name regardless of case', async () => {
      pool.query.mockResolvedValueOnce({ rows: [] });
      await expect(service.create(hr, { name: 'present' })).rejects.toMatchObject({ status: 409 });
    });
  });

  describe('setActive', () => {
    test('deactivates a custom status and audits it', async () => {
      pool.query
        .mockResolvedValueOnce({ rows: [{ id: 9, name: 'Training', is_system: false, is_active: true }] })
        .mockResolvedValueOnce({ rows: [{ id: 9, is_active: false }] })
        .mockResolvedValueOnce({ rows: [] });
      await expect(service.setActive(hr, 9, false)).resolves.toEqual({ id: 9, is_active: false });
      expect(pool.query.mock.calls[2][1][1]).toBe('ATTENDANCE_STATUS_DEACTIVATED');
    });

    test('never deactivates a standard status', async () => {
      pool.query.mockResolvedValueOnce({ rows: [{ id: 1, name: 'Present', is_system: true }] });
      await expect(service.setActive(hr, 1, false)).rejects.toMatchObject({ status: 409 });
      expect(pool.query).toHaveBeenCalledTimes(1);
    });

    test('returns null for an unknown id, rejects non-boolean input and non-HR callers', async () => {
      pool.query.mockResolvedValueOnce({ rows: [] });
      await expect(service.setActive(hr, 99, true)).resolves.toBeNull();
      await expect(service.setActive(hr, 9, 'yes')).rejects.toMatchObject({ status: 400 });
      await expect(service.setActive(employee, 9, true)).rejects.toMatchObject({ status: 403 });
    });
  });

  describe('resolveAssignable', () => {
    test('accepts the legacy statuses without a lookup, with canonical spelling', async () => {
      await expect(service.resolveAssignable('late')).resolves.toBe('Late');
      await expect(service.resolveAssignable('PRESENT')).resolves.toBe('Present');
      expect(pool.query).not.toHaveBeenCalled();
    });

    test('accepts an active registry status and returns its stored spelling', async () => {
      pool.query.mockResolvedValueOnce({ rows: [{ name: 'Official Business' }] });
      await expect(service.resolveAssignable('official business')).resolves.toBe('Official Business');
      expect(pool.query.mock.calls[0][0]).toContain('is_active = TRUE');
    });

    test('rejects unknown, inactive, blank and non-string values', async () => {
      pool.query.mockResolvedValue({ rows: [] });
      await expect(service.resolveAssignable('Nonsense')).resolves.toBeNull();
      await expect(service.resolveAssignable('  ')).resolves.toBeNull();
      await expect(service.resolveAssignable(42)).resolves.toBeNull();
    });
  });
});
