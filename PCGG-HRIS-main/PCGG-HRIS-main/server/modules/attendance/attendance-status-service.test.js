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
    pool.query.mockResolvedValue({ rows: [{ id: 1, name: 'Present', record_count: '12' }] });
    await expect(service.list()).resolves.toEqual([{ id: 1, name: 'Present', record_count: 12 }]);
    expect(pool.query.mock.calls[0][0]).toContain('WHERE s.is_active = TRUE');
    expect(pool.query.mock.calls[0][0]).toContain('ORDER BY s.sort_order, s.name');
    await service.list({ includeInactive: true });
    expect(pool.query.mock.calls[1][0]).not.toContain('WHERE s.is_active');
  });

  describe('create', () => {
    test('adds a trimmed status and audits it', async () => {
      pool.query.mockResolvedValueOnce({ rows: [{ id: 9, name: 'Rest Day' }] }).mockResolvedValueOnce({ rows: [] });
      await expect(service.create(hr, { name: '  Rest   Day ', description: 'Weekly rest' })).resolves.toEqual({ id: 9, name: 'Rest Day', record_count: 0 });
      expect(pool.query.mock.calls[0][1]).toEqual(['REST_DAY', 'Rest Day', 'Weekly rest', null, 'HR-1']);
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

  describe('create (code and order)', () => {
    test('derives a fixed code from the name and accepts a sort order', async () => {
      pool.query.mockResolvedValueOnce({ rows: [{ id: 9, code: 'WORK_RELEASE', name: 'Work-Release' }] }).mockResolvedValueOnce({ rows: [] });
      await service.create(hr, { name: 'Work-Release', sort_order: '12' });
      expect(pool.query.mock.calls[0][1]).toEqual(['WORK_RELEASE', 'Work-Release', null, 12, 'HR-1']);
    });

    test.each(['abc', -1, 10000, 1.5])('rejects sort order %p', async value => {
      await expect(service.create(hr, { name: 'Training', sort_order: value })).rejects.toMatchObject({ status: 400 });
      expect(pool.query).not.toHaveBeenCalled();
    });

    test('a duplicate caught by the database is reported as a conflict', async () => {
      pool.query.mockRejectedValueOnce(Object.assign(new Error('dup'), { code: '23505' }));
      await expect(service.create(hr, { name: 'Training' })).rejects.toMatchObject({ status: 409 });
    });
  });

  describe('update', () => {
    const custom = { id: 9, code: 'TRAINING', name: 'Training', description: null, sort_order: 106, is_system: false, is_active: true };
    const system = { id: 1, code: 'PRESENT', name: 'Present', description: 'x', sort_order: 1, is_system: true, is_active: true };
    let client;

    beforeEach(() => {
      client = { query: jest.fn(), release: jest.fn() };
      pool.connect = jest.fn().mockResolvedValue(client);
    });

    function respond(existing, updated, count = 3) {
      pool.query.mockImplementation(async sql => {
        if (/FROM attendance_statuses WHERE id/.test(sql)) return { rows: existing ? [existing] : [] };
        if (/COUNT\(\*\) AS count FROM attendance/.test(sql)) return { rows: [{ count: String(count) }] };
        return { rows: [] };
      });
      client.query.mockImplementation(async sql => (/^UPDATE attendance_statuses/.test(sql.trim()) ? { rows: [updated] } : { rows: [] }));
    }

    test('edits an HR-added status, carries a rename to existing records and audits the change', async () => {
      respond(custom, { ...custom, name: 'Seminar', sort_order: 120 });
      const result = await service.update(hr, 9, { name: ' Seminar ', description: 'Outside seminar', sort_order: 120 });
      expect(result).toMatchObject({ name: 'Seminar', record_count: 3 });
      const calls = client.query.mock.calls.map(([sql]) => sql.trim().split(/\s+/).slice(0, 2).join(' '));
      expect(calls).toEqual(['BEGIN', 'UPDATE attendance_statuses', 'UPDATE attendance', 'COMMIT']);
      expect(client.query.mock.calls[2][1]).toEqual(['Training', 'Seminar']);
      expect(client.release).toHaveBeenCalled();
      const audit = pool.query.mock.calls.find(([sql]) => /INSERT INTO audit_trail/.test(sql));
      expect(audit[1][1]).toBe('ATTENDANCE_STATUS_UPDATED');
      expect(JSON.parse(audit[1][3])).toMatchObject({ before: { name: 'Training' }, after: { name: 'Seminar' } });
    });

    test('a description-only change does not touch attendance records', async () => {
      respond(custom, { ...custom, description: 'New' });
      await service.update(hr, 9, { description: 'New' });
      expect(client.query.mock.calls.some(([sql]) => /^UPDATE attendance\s+SET/.test(sql.trim()))).toBe(false);
    });

    test('a standard status can change its description and order but not its name or active state', async () => {
      respond(system, { ...system, description: 'Reworded', sort_order: 9 });
      await expect(service.update(hr, 1, { description: 'Reworded', sort_order: 9 })).resolves.toMatchObject({ description: 'Reworded' });
      await expect(service.update(hr, 1, { name: 'Here' })).rejects.toMatchObject({ status: 409, message: 'The standard statuses cannot be renamed.' });
      await expect(service.update(hr, 1, { is_active: false })).rejects.toMatchObject({ status: 409, message: 'The standard statuses cannot be deactivated.' });
      await expect(service.update(hr, 1, { name: 'Present' })).resolves.toBeTruthy();
    });

    test('deactivates and reactivates an HR-added status', async () => {
      respond(custom, { ...custom, is_active: false });
      await expect(service.update(hr, 9, { is_active: false })).resolves.toMatchObject({ is_active: false });
    });

    test('validates every field and the caller', async () => {
      respond(custom, custom);
      await expect(service.update(employee, 9, { name: 'Seminar' })).rejects.toMatchObject({ status: 403 });
      await expect(service.update(hr, 9, { name: 'a' })).rejects.toMatchObject({ status: 400 });
      await expect(service.update(hr, 9, { name: 'Late' })).rejects.toMatchObject({ status: 400 });
      await expect(service.update(hr, 9, { description: 'x'.repeat(201) })).rejects.toMatchObject({ status: 400 });
      await expect(service.update(hr, 9, { sort_order: 'x' })).rejects.toMatchObject({ status: 400 });
      await expect(service.update(hr, 9, { is_active: 'yes' })).rejects.toMatchObject({ status: 400 });
      expect(pool.connect).not.toHaveBeenCalled();
    });

    test('an unknown id returns null; a clashing name is a conflict and rolls back', async () => {
      respond(null, null);
      await expect(service.update(hr, 99, { name: 'Seminar' })).resolves.toBeNull();
      respond(custom, custom);
      client.query.mockImplementation(async sql => {
        if (/^UPDATE attendance_statuses/.test(sql.trim())) throw Object.assign(new Error('dup'), { code: '23505' });
        return { rows: [] };
      });
      await expect(service.update(hr, 9, { name: 'Leave' })).rejects.toMatchObject({ status: 409, message: 'A status named "Leave" already exists.' });
      expect(client.query.mock.calls.map(([sql]) => sql.trim())).toContain('ROLLBACK');
      expect(client.release).toHaveBeenCalled();
    });
  });
});
