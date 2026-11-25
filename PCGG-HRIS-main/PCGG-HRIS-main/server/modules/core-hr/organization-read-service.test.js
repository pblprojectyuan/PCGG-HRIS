const { createOrganizationReadService } = require('./organization-read-service');

describe('Core HR organization read service', () => {
  let pool;
  let service;

  beforeEach(() => {
    pool = { query: jest.fn() };
    service = createOrganizationReadService(pool);
  });

  test('returns the assembled organization tree', async () => {
    const rows = [{ id: 1, name: 'Research', divisions: [], sub_units: [] }];
    pool.query.mockResolvedValue({ rows });

    await expect(service.tree()).resolves.toEqual(rows);
    expect(pool.query.mock.calls[0][0]).toContain('AS divisions');
    expect(pool.query.mock.calls[0][0]).toContain('AS sub_units');
  });

  test('lists active divisions with official/deployed counts and sub-units', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 2, department_id: 1 }] });

    const result = await service.divisions();

    expect(result).toEqual([{ id: 2, department_id: 1 }]);
    expect(pool.query.mock.calls[0][0]).toContain('WHERE dv.is_active');
    expect(pool.query.mock.calls[0][0]).toContain('official_count');
    expect(pool.query.mock.calls[0][0]).toContain('deployed_count');
  });

  test('returns official division roster', async () => {
    pool.query.mockResolvedValue({ rows: [{ emp_id: 'EMP-1' }] });

    const result = await service.divisionEmployees('12', { type: 'official' });

    expect(result).toEqual({ type: 'official', division_id: 12, employees: [{ emp_id: 'EMP-1' }] });
    expect(pool.query.mock.calls[0][0]).toContain('pp.plantilla_division_id = $1');
    expect(pool.query.mock.calls[0][1]).toEqual([12]);
  });

  test('filters deployed division roster by sub-unit when requested', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    const result = await service.divisionEmployees('12', { type: 'deployed', sub_unit_id: '4' });

    expect(result).toEqual({ type: 'deployed', division_id: 12, employees: [] });
    expect(pool.query.mock.calls[0][0]).toContain('e.deployed_sub_unit_id = $2 AND e.deployed_division_id = $1');
    expect(pool.query.mock.calls[0][1]).toEqual([12, 4]);
  });

  test('rejects malformed division or sub-unit identifiers', async () => {
    await expect(service.divisionEmployees('bad', {}))
      .rejects.toMatchObject({ status: 400, message: 'Invalid division id.' });
    await expect(service.divisionEmployees('12', { sub_unit_id: 'bad' }))
      .rejects.toMatchObject({ status: 400, message: 'Invalid sub unit id.' });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('lists active sub-units with parent labels and deployed counts', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 4, display_name: 'Sub Unit 1 - Finance' }] });

    const result = await service.subUnits();

    expect(result[0].display_name).toBe('Sub Unit 1 - Finance');
    expect(pool.query.mock.calls[0][0]).toContain('WHERE s.is_active');
    expect(pool.query.mock.calls[0][0]).toContain('deployed_count');
  });

  test('filters plantilla items by normalized supported status, occupancy, and division', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 8, occupancy_status: 'FILLED' }] });

    const result = await service.plantilla({
      status: 'permanent, invalid, contractual', occupancy: 'filled', division_id: '9',
    });

    const [sql, params] = pool.query.mock.calls[0];
    expect(result).toEqual([{ id: 8, occupancy_status: 'FILLED' }]);
    expect(sql).toContain('pp.appointment_status = ANY($1)');
    expect(sql).toContain('pp.occupancy_status = $2');
    expect(sql).toContain('pp.plantilla_division_id = $3');
    expect(params).toEqual([['PERMANENT', 'CONTRACTUAL'], 'FILLED', 9]);
  });

  test('ignores unsupported plantilla filter values and returns all active records', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await service.plantilla({ status: 'unknown', occupancy: 'pending' });

    expect(pool.query.mock.calls[0][0]).not.toContain('appointment_status = ANY');
    expect(pool.query.mock.calls[0][0]).not.toContain('occupancy_status =');
    expect(pool.query.mock.calls[0][1]).toEqual([]);
  });
});
