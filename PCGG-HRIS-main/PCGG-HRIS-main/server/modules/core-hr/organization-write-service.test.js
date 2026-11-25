const { createOrganizationWriteService } = require('./organization-write-service');

describe('Core HR organization write service', () => {
  let pool;
  let service;

  beforeEach(() => {
    pool = { query: jest.fn() };
    service = createOrganizationWriteService(pool);
  });

  test('requires a division name and parent department', async () => {
    await expect(service.createDivision({ name: 'Research' }))
      .rejects.toMatchObject({ status: 400, message: 'name and department_id are required.' });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('creates a division and defaults an empty code to null', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 7, name: 'Research', code: null, department_id: 3 }] });

    const result = await service.createDivision({ name: 'Research', department_id: 3, code: '' });

    expect(pool.query).toHaveBeenCalledWith(expect.stringContaining('INSERT INTO divisions'), [3, 'Research', null]);
    expect(result).toEqual({ id: 7, name: 'Research', code: null, department_id: 3 });
  });

  test('rejects malformed division IDs before querying', async () => {
    await expect(service.archiveDivision('bad', 'HR-1'))
      .rejects.toMatchObject({ status: 400, message: 'Invalid division id.' });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('returns null when the division does not exist', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await expect(service.archiveDivision('404', 'HR-1')).resolves.toBeNull();
    expect(pool.query).toHaveBeenCalledTimes(1);
  });

  test('blocks archiving when sub-units remain', async () => {
    pool.query.mockImplementation((sql) => {
      if (/SELECT id, name FROM divisions/.test(sql)) return Promise.resolve({ rows: [{ id: 7, name: 'Research' }] });
      if (/FROM sub_units/.test(sql)) return Promise.resolve({ rows: [{ n: 2 }] });
      return Promise.resolve({ rows: [{ n: 0 }] });
    });

    await expect(service.archiveDivision('7', 'HR-1')).rejects.toMatchObject({
      status: 409,
      message: 'Cannot archive: 2 sub unit(s) still belong to this division. Archive or reassign them first.',
    });
    expect(pool.query.mock.calls.some(([sql]) => /UPDATE divisions SET archived_at/.test(sql))).toBe(false);
  });

  test('blocks archiving when plantilla items remain', async () => {
    pool.query.mockImplementation((sql) => {
      if (/SELECT id, name FROM divisions/.test(sql)) return Promise.resolve({ rows: [{ id: 7, name: 'Research' }] });
      if (/FROM sub_units/.test(sql)) return Promise.resolve({ rows: [{ n: 0 }] });
      if (/FROM plantilla_positions/.test(sql)) return Promise.resolve({ rows: [{ n: 1 }] });
      return Promise.resolve({ rows: [{ n: 0 }] });
    });

    await expect(service.archiveDivision('7', 'HR-1')).rejects.toMatchObject({
      status: 409,
      message: 'Cannot archive: 1 plantilla item(s) are still assigned to this division. Reassign or archive them first.',
    });
  });

  test('blocks archiving when employees are officially or actually assigned', async () => {
    pool.query.mockImplementation((sql) => {
      if (/SELECT id, name FROM divisions/.test(sql)) return Promise.resolve({ rows: [{ id: 7, name: 'Research' }] });
      if (/FROM employees WHERE official_division_id/.test(sql)) return Promise.resolve({ rows: [{ n: 3 }] });
      if (/FROM employees WHERE deployed_division_id/.test(sql)) return Promise.resolve({ rows: [{ n: 1 }] });
      return Promise.resolve({ rows: [{ n: 0 }] });
    });

    await expect(service.archiveDivision('7', 'HR-1')).rejects.toMatchObject({
      status: 409,
      message: 'Cannot archive: 3 employee(s) are officially assigned or deployed to this division. Reassign them first.',
    });
  });

  test('archives an unreferenced division and returns the existing confirmation text', async () => {
    pool.query.mockImplementation((sql) => {
      if (/SELECT id, name FROM divisions/.test(sql)) return Promise.resolve({ rows: [{ id: 7, name: 'Research' }] });
      if (/UPDATE divisions SET archived_at/.test(sql)) return Promise.resolve({ rows: [], rowCount: 1 });
      return Promise.resolve({ rows: [{ n: 0 }] });
    });

    const result = await service.archiveDivision('7', 'HR-1');

    expect(pool.query.mock.calls.some(([sql]) => /UPDATE divisions SET archived_at/.test(sql))).toBe(true);
    expect(result).toEqual({ message: 'Division "Research" archived.' });
  });
});
