const { createLicenseLookupService } = require('./license-lookup-service');

const user = { emp_id: 'HR-1', role: 'HR Administrator' };
const cfg = { table: 'license_types', label: 'License type', usageColumn: 'license_type' };

describe('compliance-records license lookup service', () => {
  let pool;
  let service;

  beforeEach(() => {
    pool = { query: jest.fn() };
    service = createLicenseLookupService(pool, cfg);
  });

  test('list filters by is_active and joins usage counts', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 1, usage_count: '2' }] });

    const rows = await service.list({ is_active: 'true' });

    expect(rows).toEqual([{ id: 1, usage_count: '2' }]);
    expect(pool.query.mock.calls[0][0]).toContain('FROM license_types t');
    expect(pool.query.mock.calls[0][0]).toContain('el.license_type = t.name');
    expect(pool.query.mock.calls[0][1]).toEqual([true]);
  });

  test('create requires a name and only inserts editable extra fields', async () => {
    await expect(service.create(user, { name: '  ' })).rejects.toMatchObject({ status: 400, message: 'License type name is required.' });

    const authorities = createLicenseLookupService(pool, {
      table: 'issuing_authorities', label: 'Issuing authority', usageColumn: 'issuing_authority', extraFields: ['abbreviation'],
    });
    pool.query.mockResolvedValue({ rows: [{ id: 2, name: 'PRC' }] });

    const created = await authorities.create(user, { name: ' PRC ', abbreviation: 'P', bogus: 'x' });

    expect(created).toEqual({ id: 2, name: 'PRC' });
    expect(pool.query.mock.calls[0][0]).toContain('INSERT INTO issuing_authorities (name, abbreviation)');
    expect(pool.query.mock.calls[0][1]).toEqual(['PRC', 'P']);
    expect(pool.query.mock.calls[1][1][1]).toBe('CREATE_ISSUING_AUTHORITIES');
  });

  test('create maps duplicate names to a 400', async () => {
    pool.query.mockRejectedValue(Object.assign(new Error('dup'), { code: '23505' }));
    await expect(service.create(user, { name: 'PRC' })).rejects.toMatchObject({
      status: 400,
      message: 'A license type named "PRC" already exists.',
    });
  });

  test('update handles 404, empty name, no-op and rename propagation', async () => {
    pool.query.mockResolvedValueOnce({ rows: [] });
    await expect(service.update(user, 1, {})).rejects.toMatchObject({ status: 404, message: 'License type not found.' });

    pool.query.mockResolvedValueOnce({ rows: [{ id: 1, name: 'Old' }] });
    await expect(service.update(user, 1, { name: ' ' })).rejects.toMatchObject({ status: 400, message: 'License type name cannot be empty.' });

    pool.query.mockResolvedValueOnce({ rows: [{ id: 1, name: 'Old' }] });
    expect(await service.update(user, 1, { bogus: 1 })).toEqual({ id: 1, name: 'Old' });

    pool.query.mockReset();
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 1, name: 'Old' }] })
      .mockResolvedValueOnce({ rows: [{ id: 1, name: 'New' }] })
      .mockResolvedValue({ rows: [] });
    const after = await service.update(user, 1, { name: ' New ' });
    expect(after.name).toBe('New');
    expect(pool.query.mock.calls[1][0]).toContain('name = $2, updated_at = NOW()');
    expect(pool.query.mock.calls[2][0]).toContain('UPDATE employee_licenses SET license_type = $2');
    expect(pool.query.mock.calls[2][1]).toEqual(['Old', 'New']);
    expect(pool.query.mock.calls[3][1][1]).toBe('UPDATE_LICENSE_TYPES');
  });

  test('update maps duplicate names to a 400', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 1, name: 'Old' }] })
      .mockRejectedValueOnce(Object.assign(new Error('dup'), { code: '23505' }));
    await expect(service.update(user, 1, { name: 'X' })).rejects.toMatchObject({
      status: 400,
      message: 'A license type with that name already exists.',
    });
  });

  test('remove is blocked while in use, otherwise deletes and audits', async () => {
    pool.query.mockResolvedValueOnce({ rows: [] });
    await expect(service.remove(user, 1)).rejects.toMatchObject({ status: 404 });

    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 1, name: 'PRC' }] })
      .mockResolvedValueOnce({ rows: [{ count: '3' }] });
    await expect(service.remove(user, 1)).rejects.toMatchObject({ status: 400 });

    pool.query.mockReset();
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 1, name: 'PRC' }] })
      .mockResolvedValueOnce({ rows: [{ count: '0' }] })
      .mockResolvedValue({ rows: [] });
    await service.remove(user, 1);
    expect(pool.query.mock.calls[2][0]).toContain('DELETE FROM license_types');
    expect(pool.query.mock.calls[3][1][1]).toBe('DELETE_LICENSE_TYPES');
  });
});
