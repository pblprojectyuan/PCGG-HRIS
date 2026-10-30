const { createEarningService } = require('./earning-service');

describe('compensation earning service', () => {
  let pool;
  let service;

  beforeEach(() => {
    pool = { query: jest.fn() };
    service = createEarningService(pool);
  });

  test('lists earning types with an optional active filter', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 1, is_active: false }] });

    await expect(service.listTypes({ is_active: 'false' })).resolves.toEqual([{ id: 1, is_active: false }]);
    expect(pool.query.mock.calls[0][0]).toContain('is_active = $1');
    expect(pool.query.mock.calls[0][1]).toEqual([false]);
  });

  test('gets one earning type or returns null', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 1 }] }).mockResolvedValueOnce({ rows: [] });

    await expect(service.getType('1')).resolves.toEqual({ id: 1 });
    await expect(service.getType('missing')).resolves.toBeNull();
  });

  test('creates earning types with existing defaults and an audit record', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 5, earning_code: 'rice', name: 'Rice' }] })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });

    const result = await service.createType({ earning_code: 'rice', name: 'Rice' }, 'HR-1');

    expect(result).toEqual({ id: 5, earning_code: 'rice', name: 'Rice' });
    expect(pool.query.mock.calls[0][1]).toEqual([
      'rice', 'Rice', undefined, undefined, undefined, undefined, 'ALL', true, true, undefined, undefined, 'HR-1',
    ]);
    expect(pool.query.mock.calls[1][1][1]).toBe('EARNING_TYPE_CREATED');
  });

  test('updates an earning type and records old/new summary values', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 5, name: 'Old', calculation_method: 'FIXED', is_active: true, is_taxable: true }] })
      .mockResolvedValueOnce({ rows: [{ id: 5, name: 'New', calculation_method: 'FIXED', is_active: true, is_taxable: true }] })
      .mockResolvedValueOnce({ rows: [] });

    const result = await service.updateType('5', { name: 'New' }, 'HR-1');

    expect(result.name).toBe('New');
    expect(pool.query.mock.calls[2][1][1]).toBe('EARNING_TYPE_UPDATED');
    expect(JSON.parse(pool.query.mock.calls[2][1][4])).toMatchObject({ name: 'Old' });
    expect(JSON.parse(pool.query.mock.calls[2][1][5])).toMatchObject({ name: 'New' });
  });

  test('returns null when updating a missing earning type', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await expect(service.updateType('missing', {}, 'HR-1')).resolves.toBeNull();
    expect(pool.query).toHaveBeenCalledTimes(1);
  });

  test('deactivates an earning type and returns its established response object', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 5, name: 'Rice' }] })
      .mockResolvedValueOnce({ rows: [] });

    await expect(service.deactivateType('5', 'HR-1')).resolves.toEqual({
      message: 'Earning type deactivated.', earning_type: { id: 5, name: 'Rice' },
    });
    expect(pool.query.mock.calls[1][1][1]).toBe('EARNING_TYPE_DEACTIVATED');
  });

  test('lists all active employee earnings and one employee earning list', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 1, emp_id: 'EMP-1' }] })
      .mockResolvedValueOnce({ rows: [{ id: 2, emp_id: 'EMP-2' }] });

    await expect(service.listAllEmployeeEarnings()).resolves.toEqual([{ id: 1, emp_id: 'EMP-1' }]);
    await expect(service.listEmployeeEarnings({ emp_id: 'HR-1', role: 'HR Administrator' }, 'EMP-2'))
      .resolves.toEqual([{ id: 2, emp_id: 'EMP-2' }]);
    expect(pool.query.mock.calls[1][1]).toEqual(['EMP-2']);
  });

  test('scopes a department supervisor to their own department', async () => {
    pool.query.mockImplementation((sql, params) => {
      if (/SELECT department FROM employees/.test(sql)) {
        return Promise.resolve({ rows: [{ department: params[0] === 'EMP-9' ? 'Legal' : 'Finance' }] });
      }
      return Promise.resolve({ rows: [{ id: 4, emp_id: params[0] }] });
    });
    const supervisor = { emp_id: 'SUP-1', role: 'Department Supervisor' };

    await expect(service.listEmployeeEarnings(supervisor, 'EMP-2')).resolves.toEqual([{ id: 4, emp_id: 'EMP-2' }]);
    await expect(service.listEmployeeEarnings(supervisor, 'EMP-9')).rejects.toMatchObject({ status: 403 });
  });

  test("rejects a regular employee reading another employee's earnings (IDOR)", async () => {
    await expect(service.listEmployeeEarnings({ emp_id: 'EMP-1', role: 'Regular Employee' }, 'EMP-2'))
      .rejects.toMatchObject({ status: 403, message: 'Access denied.' });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('assigns an earning with empty end date and recurring default', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 8, emp_id: 'EMP-1' }] })
      .mockResolvedValueOnce({ rows: [] });

    const result = await service.assignEmployeeEarning({
      emp_id: 'EMP-1', earning_type_id: 2, end_date: '', is_recurring: false,
    }, 'PAY-1');

    expect(result.id).toBe(8);
    expect(pool.query.mock.calls[0][1]).toEqual(['EMP-1', 2, undefined, undefined, null, false, undefined]);
    expect(pool.query.mock.calls[1][1][1]).toBe('EMPLOYEE_EARNING_ASSIGNED');
  });

  test('updates an employee earning and returns null when missing', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 8, emp_id: 'EMP-1', custom_amount: 10, status: 'Active', end_date: null }] })
      .mockResolvedValueOnce({ rows: [{ id: 8, emp_id: 'EMP-1', custom_amount: 15, status: 'Active', end_date: null }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    await expect(service.updateEmployeeEarning('8', { custom_amount: 15 }, 'PAY-1'))
      .resolves.toMatchObject({ custom_amount: 15 });
    expect(pool.query.mock.calls[2][1][1]).toBe('EMPLOYEE_EARNING_UPDATED');
    await expect(service.updateEmployeeEarning('missing', {}, 'PAY-1')).resolves.toBeNull();
  });

  test('removes an employee earning by deactivating it', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 8, emp_id: 'EMP-1', earning_type_id: 2 }] })
      .mockResolvedValueOnce({ rows: [] });

    await expect(service.removeEmployeeEarning('8', 'HR-1')).resolves.toEqual({
      message: 'Employee earning removed.', earning: { id: 8, emp_id: 'EMP-1', earning_type_id: 2 },
    });
    expect(pool.query.mock.calls[0][0]).toContain("status = 'Inactive'");
  });
});
