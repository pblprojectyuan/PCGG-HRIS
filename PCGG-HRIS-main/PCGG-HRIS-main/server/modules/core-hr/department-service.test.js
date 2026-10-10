const { createDepartmentService } = require('./department-service');

describe('Core HR department service', () => {
  let pool;
  let service;

  beforeEach(() => {
    pool = { query: jest.fn() };
    service = createDepartmentService(pool);
  });

  test('lists departments with hierarchy/deployment counts', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 1, name: 'Research', division_count: 2 }] });

    const result = await service.list();

    expect(result).toEqual([{ id: 1, name: 'Research', division_count: 2 }]);
    expect(pool.query.mock.calls[0][0]).toContain('division_count');
    expect(pool.query.mock.calls[0][0]).toContain('deployed_count');
  });

  test('returns an official roster and defaults roster type to official', async () => {
    pool.query.mockResolvedValue({ rows: [{ emp_id: 'EMP-1' }] });

    const result = await service.listEmployees('5', {});

    expect(result).toEqual({ type: 'official', department_id: 5, employees: [{ emp_id: 'EMP-1' }] });
    expect(pool.query.mock.calls[0][0]).toContain('pp.plantilla_department_id = $1');
    expect(pool.query.mock.calls[0][1]).toEqual([5]);
  });

  test('returns a deployed roster when requested', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    const result = await service.listEmployees('5', { type: 'deployed' });

    expect(result).toEqual({ type: 'deployed', department_id: 5, employees: [] });
    expect(pool.query.mock.calls[0][0]).toContain('e.deployed_department_id = $1');
  });

  test('rejects an invalid department ID before querying', async () => {
    await expect(service.listEmployees('bad', {}))
      .rejects.toMatchObject({ status: 400, message: 'Invalid department id.' });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('gets a department or returns null when it does not exist', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 1, name: 'Research' }] })
      .mockResolvedValueOnce({ rows: [] });

    await expect(service.getById('1')).resolves.toEqual({ id: 1, name: 'Research' });
    await expect(service.getById('2')).resolves.toBeNull();
  });

  test('creates a department with active as the default and audits it', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 1, code: 'R', name: 'Research' }] })
      .mockResolvedValueOnce({ rows: [] });

    const result = await service.create({ code: 'R', name: 'Research' }, 'HR-1');

    expect(result).toEqual({ id: 1, code: 'R', name: 'Research' });
    expect(pool.query.mock.calls[0][1]).toEqual(['R', 'Research', undefined, true]);
    expect(pool.query.mock.calls[1][1][1]).toBe('DEPARTMENT_CREATED');
  });

  test('updates department and synchronizes deployed employees after a rename', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 1, name: 'Old', description: 'Old desc', is_active: true }] })
      .mockResolvedValueOnce({ rows: [{ id: 1, name: 'New', description: 'Old desc', is_active: true }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    const result = await service.update('1', { name: 'New' }, 'HR-1');

    expect(result.name).toBe('New');
    expect(pool.query.mock.calls[2][0]).toContain('UPDATE employees SET department = $1');
    expect(pool.query.mock.calls[2][1]).toEqual(['New', '1']);
    expect(pool.query.mock.calls[3][1][1]).toBe('DEPARTMENT_UPDATED');
  });

  test('returns null when updating a missing department', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await expect(service.update('404', { name: 'New' }, 'HR-1')).resolves.toBeNull();
    expect(pool.query).toHaveBeenCalledTimes(1);
  });

  test('blocks archiving when child divisions remain', async () => {
    pool.query.mockImplementation((sql) => {
      if (/SELECT id, name FROM departments/.test(sql)) return Promise.resolve({ rows: [{ id: 1, name: 'Research' }] });
      if (/FROM divisions/.test(sql)) return Promise.resolve({ rows: [{ n: 2 }] });
      return Promise.resolve({ rows: [{ n: 0 }] });
    });

    await expect(service.archive('1', 'HR-1')).rejects.toMatchObject({
      status: 409,
      message: 'Cannot archive: 2 division(s) still belong to this department. Archive or reassign them first.',
    });
    expect(pool.query.mock.calls.some(([sql]) => /UPDATE departments SET archived_at/.test(sql))).toBe(false);
  });

  test('blocks archiving when plantilla items remain', async () => {
    pool.query.mockImplementation((sql) => {
      if (/SELECT id, name FROM departments/.test(sql)) return Promise.resolve({ rows: [{ id: 1, name: 'Research' }] });
      if (/FROM plantilla_positions/.test(sql)) return Promise.resolve({ rows: [{ n: 1 }] });
      return Promise.resolve({ rows: [{ n: 0 }] });
    });

    await expect(service.archive('1', 'HR-1')).rejects.toMatchObject({
      status: 409,
      message: 'Cannot archive: 1 plantilla item(s) are still assigned to this department. Reassign or archive them first.',
    });
  });

  test('blocks archiving when any employee references the department', async () => {
    pool.query.mockImplementation((sql) => {
      if (/SELECT id, name FROM departments/.test(sql)) return Promise.resolve({ rows: [{ id: 1, name: 'Research' }] });
      if (/official_department_id/.test(sql)) return Promise.resolve({ rows: [{ n: 2 }] });
      if (/deployed_department_id/.test(sql)) return Promise.resolve({ rows: [{ n: 1 }] });
      if (/department = \(SELECT name/.test(sql)) return Promise.resolve({ rows: [{ n: 3 }] });
      return Promise.resolve({ rows: [{ n: 0 }] });
    });

    await expect(service.archive('1', 'HR-1')).rejects.toMatchObject({
      status: 409,
      message: 'Cannot archive: 3 employee(s) are officially assigned or deployed to this department. Reassign them first.',
    });
  });

  test('archives an unreferenced department and writes audit history', async () => {
    pool.query.mockImplementation((sql) => {
      if (/SELECT id, name FROM departments/.test(sql)) return Promise.resolve({ rows: [{ id: 1, name: 'Research' }] });
      if (/UPDATE departments SET archived_at/.test(sql)) return Promise.resolve({ rows: [{ id: 1, code: 'R', name: 'Research' }] });
      return Promise.resolve({ rows: [{ n: 0 }] });
    });

    const result = await service.archive('1', 'HR-1');

    expect(result).toEqual({ message: 'Department archived successfully.' });
    expect(pool.query.mock.calls.some(([sql]) => /UPDATE departments SET archived_at/.test(sql))).toBe(true);
    expect(pool.query.mock.calls.at(-1)[1][1]).toBe('DEPARTMENT_ARCHIVED');
  });
});
