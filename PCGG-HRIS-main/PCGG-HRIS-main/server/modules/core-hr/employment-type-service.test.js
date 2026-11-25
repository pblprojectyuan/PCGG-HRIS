const { createEmploymentTypeService, slugCode } = require('./employment-type-service');

const user = { emp_id: 'HR-1' };

describe('Core HR employment type service', () => {
  let pool;
  let service;

  beforeEach(() => {
    pool = { query: jest.fn() };
    service = createEmploymentTypeService(pool);
  });

  test('slugCode normalises names', () => {
    expect(slugCode(' Contract of Service ')).toBe('CONTRACT_OF_SERVICE');
  });

  test('lists all types, or filters by is_active', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 1 }] });

    await expect(service.list({})).resolves.toEqual([{ id: 1 }]);
    expect(pool.query.mock.calls[0][1]).toEqual([]);

    await service.list({ is_active: 'true' });
    expect(pool.query.mock.calls[1][0]).toContain('WHERE et.is_active = $1');
    expect(pool.query.mock.calls[1][1]).toEqual([true]);
  });

  test('gets one type or null', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 1 }] }).mockResolvedValueOnce({ rows: [] });

    await expect(service.getById('1')).resolves.toEqual({ id: 1 });
    await expect(service.getById('2')).resolves.toBeNull();
  });

  test('creates a type with a derived code and audits it', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 3, name: 'Casual' }] })
      .mockResolvedValueOnce({ rows: [] });

    const row = await service.create(user, { name: ' Casual ' });

    expect(row).toEqual({ id: 3, name: 'Casual' });
    expect(pool.query.mock.calls[1][1]).toEqual(['CASUAL', 'Casual', null, undefined]);
    expect(pool.query.mock.calls[2][1][1]).toBe('CREATE_EMPLOYMENT_TYPE');
  });

  test('rejects a duplicate name on create', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 1 }] });

    await expect(service.create(user, { name: 'Casual' }))
      .rejects.toMatchObject({ status: 400, message: 'An employment type named "Casual" already exists.' });
  });

  test('maps a unique violation on create to 400', async () => {
    pool.query.mockResolvedValueOnce({ rows: [] }).mockRejectedValueOnce({ code: '23505' });

    await expect(service.create(user, { name: 'Casual' })).rejects.toMatchObject({ status: 400 });
  });

  test('a failing audit write does not fail create', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    pool.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 3 }] })
      .mockRejectedValueOnce(new Error('audit down'));

    await expect(service.create(user, { name: 'X' })).resolves.toEqual({ id: 3 });
    spy.mockRestore();
  });

  test('update returns 404 when missing', async () => {
    pool.query.mockResolvedValueOnce({ rows: [] });

    await expect(service.update(user, '1', {})).rejects.toMatchObject({ status: 404 });
  });

  test('update rejects an empty or duplicate name', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 1, name: 'A', is_active: true }] });
    await expect(service.update(user, '1', { name: '  ' }))
      .rejects.toMatchObject({ status: 400, message: 'Employment type name cannot be empty.' });

    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 1, name: 'A', is_active: true }] })
      .mockResolvedValueOnce({ rows: [{ id: 2 }] });
    await expect(service.update(user, '1', { name: 'B' }))
      .rejects.toMatchObject({ status: 400, message: 'An employment type named "B" already exists.' });
  });

  test('update blocks deactivation while positions use the type', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 1, name: 'A', is_active: true }] })
      .mockResolvedValueOnce({ rows: [{ count: '2' }] });

    await expect(service.update(user, '1', { is_active: false }))
      .rejects.toMatchObject({ status: 400, message: expect.stringContaining('2 active position(s)') });
  });

  test('update cascades a rename to employees and audits', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 1, name: 'Old', is_active: true }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 1, name: 'New' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    await expect(service.update(user, '1', { name: ' New ' })).resolves.toEqual({ id: 1, name: 'New' });
    expect(pool.query.mock.calls[3][0]).toContain('UPDATE employees e');
    expect(pool.query.mock.calls[3][1]).toEqual(['1', 'New']);
    expect(pool.query.mock.calls[4][1][1]).toBe('UPDATE_EMPLOYMENT_TYPE');
  });

  test('remove 404s, blocks when in use, and deletes otherwise', async () => {
    pool.query.mockResolvedValueOnce({ rows: [] });
    await expect(service.remove(user, '1')).rejects.toMatchObject({ status: 404 });

    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 1, name: 'A' }] })
      .mockResolvedValueOnce({ rows: [{ count: '1' }] });
    await expect(service.remove(user, '1')).rejects.toMatchObject({ status: 400 });

    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 1, name: 'A' }] })
      .mockResolvedValueOnce({ rows: [{ count: '0' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    await service.remove(user, '1');
    expect(pool.query.mock.calls[5][0]).toContain('DELETE FROM employment_types');
    expect(pool.query.mock.calls[6][1][1]).toBe('DELETE_EMPLOYMENT_TYPE');
  });
});
