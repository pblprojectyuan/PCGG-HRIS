const { createPositionService } = require('./position-service');

const user = { emp_id: 'HR-1' };

describe('Core HR position service', () => {
  let pool;
  let service;

  beforeEach(() => {
    pool = { query: jest.fn() };
    service = createPositionService(pool);
  });

  test('lists positions applying department, active and salary grade filters', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 1 }] });

    await expect(service.list({ department: 'IT', active: 'false', salary_grade: '12' })).resolves.toEqual([{ id: 1 }]);

    expect(pool.query.mock.calls[0][0]).toContain('p.department = $1');
    expect(pool.query.mock.calls[0][0]).toContain('p.is_active = $2');
    expect(pool.query.mock.calls[0][0]).toContain('sg.grade = $3');
    expect(pool.query.mock.calls[0][1]).toEqual(['IT', false, 12]);
  });

  test('builds the hierarchy treating orphans as roots', async () => {
    pool.query.mockResolvedValue({
      rows: [
        { id: 1, reports_to_position_id: null },
        { id: 2, reports_to_position_id: 1 },
        { id: 3, reports_to_position_id: 99 },
      ],
    });

    const tree = await service.getHierarchy();

    expect(tree.map(p => p.id)).toEqual([1, 3]);
    expect(tree[0].children.map(p => p.id)).toEqual([2]);
  });

  test('gets a position or null, and lists its employees', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 1 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ emp_id: 'E1' }] });

    await expect(service.getById('1')).resolves.toEqual({ id: 1 });
    await expect(service.getById('2')).resolves.toBeNull();
    await expect(service.listEmployees('1')).resolves.toEqual([{ emp_id: 'E1' }]);
  });

  describe('create', () => {
    const body = { title: ' Analyst ', salary_grade_id: 5, department: 'IT' };

    test('creates and audits a position', async () => {
      pool.query
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ id: 5 }] })
        .mockResolvedValueOnce({ rows: [{ id: 10 }] })
        .mockResolvedValueOnce({ rows: [] });

      await expect(service.create(user, body)).resolves.toEqual({ id: 10 });
      expect(pool.query.mock.calls[2][1][0]).toBe('Analyst');
      expect(pool.query.mock.calls[2][1][7]).toBeNull();
      expect(pool.query.mock.calls[3][1][1]).toBe('CREATE_POSITION');
    });

    test('rejects duplicate titles, unknown grades, supervisors and employment types', async () => {
      pool.query.mockResolvedValueOnce({ rows: [{ id: 1 }] });
      await expect(service.create(user, body))
        .rejects.toMatchObject({ status: 400, message: expect.stringContaining('already exists') });

      pool.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] });
      await expect(service.create(user, body))
        .rejects.toMatchObject({ status: 400, message: expect.stringContaining('salary grade (ID: 5)') });

      pool.query
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ id: 5 }] })
        .mockResolvedValueOnce({ rows: [] });
      await expect(service.create(user, { ...body, reports_to_position_id: 7 }))
        .rejects.toMatchObject({ status: 400, message: expect.stringContaining('supervisor position (ID: 7)') });

      pool.query
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ id: 5 }] })
        .mockResolvedValueOnce({ rows: [] });
      await expect(service.create(user, { ...body, employment_type_id: 3 }))
        .rejects.toMatchObject({ status: 400, message: expect.stringContaining('employment type (ID: 3)') });
    });

    test('maps a unique violation to 400', async () => {
      pool.query
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ id: 5 }] })
        .mockRejectedValueOnce({ code: '23505' });

      await expect(service.create(user, body)).rejects.toMatchObject({ status: 400 });
    });
  });

  describe('update', () => {
    const existing = { id: 1, title: 'Old', salary_grade_id: 1, reports_to_position_id: 4, employment_type_id: 1 };

    test('404s when the position is missing', async () => {
      pool.query.mockResolvedValueOnce({ rows: [] });
      await expect(service.update(user, '1', {})).rejects.toMatchObject({ status: 404 });
    });

    test('rejects blank and duplicate titles', async () => {
      pool.query.mockResolvedValueOnce({ rows: [existing] });
      await expect(service.update(user, '1', { title: '  ' })).rejects.toMatchObject({ status: 400 });

      pool.query.mockResolvedValueOnce({ rows: [existing] }).mockResolvedValueOnce({ rows: [{ id: 2 }] });
      await expect(service.update(user, '1', { title: 'Dup' }))
        .rejects.toMatchObject({ status: 400, message: expect.stringContaining('"Dup" already exists') });
    });

    test('rejects a circular reporting relationship', async () => {
      pool.query
        .mockResolvedValueOnce({ rows: [existing] })
        .mockResolvedValueOnce({ rows: [{ id: 2 }] })
        .mockResolvedValueOnce({ rows: [{ reports_to_position_id: 1 }] });

      await expect(service.update(user, '1', { reports_to_position_id: 2 }))
        .rejects.toMatchObject({ status: 400, message: expect.stringContaining('circular reporting') });
    });

    test('updates, cascades employment type to employees and audits', async () => {
      pool.query
        .mockResolvedValueOnce({ rows: [existing] })
        .mockResolvedValueOnce({ rows: [{ id: 2 }] })
        .mockResolvedValueOnce({ rows: [{ id: 1, title: 'New' }] })
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [] });

      await expect(service.update(user, '1', { employment_type_id: 2 })).resolves.toEqual({ id: 1, title: 'New' });

      const updateParams = pool.query.mock.calls[2][1];
      expect(updateParams[6]).toBe(4);
      expect(pool.query.mock.calls[3][0]).toContain('UPDATE employees e');
      expect(pool.query.mock.calls[4][1][1]).toBe('UPDATE_POSITION');
    });

    test('allows clearing the supervisor with null and skips the cascade', async () => {
      pool.query
        .mockResolvedValueOnce({ rows: [existing] })
        .mockResolvedValueOnce({ rows: [{ id: 1 }] })
        .mockResolvedValueOnce({ rows: [] });

      await service.update(user, '1', { reports_to_position_id: null });

      expect(pool.query.mock.calls[1][1][6]).toBeNull();
      expect(pool.query).toHaveBeenCalledTimes(3);
    });

    test('maps a unique violation to 400', async () => {
      pool.query.mockResolvedValueOnce({ rows: [existing] }).mockRejectedValueOnce({ code: '23505' });
      await expect(service.update(user, '1', { title: 'X' }))
        .rejects.toMatchObject({ status: 400, message: expect.stringContaining('"X"') });
    });
  });

  describe('remove', () => {
    test('blocks deletion while employees or promotion tracks reference the position', async () => {
      pool.query.mockResolvedValueOnce({ rows: [{ count: '2' }] });
      await expect(service.remove(user, '1'))
        .rejects.toMatchObject({ status: 400, message: expect.stringContaining('2 employee(s)') });

      pool.query.mockResolvedValueOnce({ rows: [{ count: '0' }] }).mockResolvedValueOnce({ rows: [{ count: '1' }] });
      await expect(service.remove(user, '1'))
        .rejects.toMatchObject({ status: 400, message: expect.stringContaining('1 promotion track(s)') });
    });

    test('404s when the position does not exist', async () => {
      pool.query
        .mockResolvedValueOnce({ rows: [{ count: '0' }] })
        .mockResolvedValueOnce({ rows: [{ count: '0' }] })
        .mockResolvedValueOnce({ rows: [] });
      await expect(service.remove(user, '1')).rejects.toMatchObject({ status: 404 });
    });

    test('deletes and audits', async () => {
      pool.query
        .mockResolvedValueOnce({ rows: [{ count: '0' }] })
        .mockResolvedValueOnce({ rows: [{ count: '0' }] })
        .mockResolvedValueOnce({ rows: [{ title: 'T' }] })
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [] });

      await service.remove(user, '1');
      expect(pool.query.mock.calls[3][0]).toContain('DELETE FROM positions');
      expect(pool.query.mock.calls[4][1][1]).toBe('DELETE_POSITION');
    });
  });
});
