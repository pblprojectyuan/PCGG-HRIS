const { createDeductionService } = require('./deduction-service');

describe('compensation deduction service', () => {
  let pool;
  let service;

  beforeEach(() => {
    pool = { query: jest.fn() };
    service = createDeductionService(pool);
  });

  test('lists deduction types with an optional active filter', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 1, is_active: true }] });

    await expect(service.listTypes({ is_active: 'true' })).resolves.toEqual([{ id: 1, is_active: true }]);
    expect(pool.query.mock.calls[0][1]).toEqual([true]);
  });

  test('gets one deduction type or returns null', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 1 }] }).mockResolvedValueOnce({ rows: [] });

    await expect(service.getType('1')).resolves.toEqual({ id: 1 });
    await expect(service.getType('missing')).resolves.toBeNull();
  });

  test('creates a deduction type with the existing defaults and audit record', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 5, deduction_code: 'loan', name: 'Loan' }] })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });

    const result = await service.createType({ deduction_code: 'loan', name: 'Loan' }, 'HR-1');

    expect(result).toEqual({ id: 5, deduction_code: 'loan', name: 'Loan' });
    expect(pool.query.mock.calls[0][1]).toEqual([
      'loan', 'Loan', undefined, undefined, undefined, undefined, undefined, 'ALL', false,
      undefined, undefined, 'HR-1', 'OTHER', null, null, null, 'PER_PERIOD',
    ]);
    expect(pool.query.mock.calls[1][1][1]).toBe('DEDUCTION_TYPE_CREATED');
  });

  test('updates a deduction type and records its audit summary', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 5, name: 'Old', calculation_method: 'FIXED', is_active: true }] })
      .mockResolvedValueOnce({ rows: [{ id: 5, name: 'New', calculation_method: 'FIXED', is_active: true }] })
      .mockResolvedValueOnce({ rows: [] });

    const result = await service.updateType('5', { name: 'New' }, 'HR-1');

    expect(result.name).toBe('New');
    expect(pool.query.mock.calls[2][1][1]).toBe('DEDUCTION_TYPE_UPDATED');
    expect(JSON.parse(pool.query.mock.calls[2][1][4])).toMatchObject({ name: 'Old' });
    expect(JSON.parse(pool.query.mock.calls[2][1][5])).toMatchObject({ name: 'New' });
  });

  test('returns null when updating a missing deduction type', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await expect(service.updateType('missing', {}, 'HR-1')).resolves.toBeNull();
    expect(pool.query).toHaveBeenCalledTimes(1);
  });

  test('deactivates a deduction type and returns the existing response shape', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 5, name: 'Loan' }] })
      .mockResolvedValueOnce({ rows: [] });

    await expect(service.deactivateType('5', 'HR-1')).resolves.toEqual({
      message: 'Deduction type deactivated.', deduction_type: { id: 5, name: 'Loan' },
    });
    expect(pool.query.mock.calls[1][1][1]).toBe('DEDUCTION_TYPE_DEACTIVATED');
  });

  test('lists all active employee deductions and one employee deduction list', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 1, emp_id: 'EMP-1' }] })
      .mockResolvedValueOnce({ rows: [{ id: 2, emp_id: 'EMP-2' }] });

    await expect(service.listAllEmployeeDeductions()).resolves.toEqual([{ id: 1, emp_id: 'EMP-1' }]);
    await expect(service.listEmployeeDeductions({ emp_id: 'PAY-1', role: 'Payroll Officer' }, 'EMP-2'))
      .resolves.toEqual([{ id: 2, emp_id: 'EMP-2' }]);
    expect(pool.query.mock.calls[1][1]).toEqual(['EMP-2']);
  });

  test('lets an employee read their own deductions', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 3, emp_id: 'EMP-1' }] });
    await expect(service.listEmployeeDeductions({ emp_id: 'EMP-1', role: 'Regular Employee' }, 'EMP-1'))
      .resolves.toEqual([{ id: 3, emp_id: 'EMP-1' }]);
  });

  test("rejects a regular employee reading another employee's deductions (IDOR)", async () => {
    await expect(service.listEmployeeDeductions({ emp_id: 'EMP-1', role: 'Regular Employee' }, 'EMP-2'))
      .rejects.toMatchObject({ status: 403, message: 'Access denied.' });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('assigns an employee deduction with the existing recurring default behavior', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ frequency: 'PER_PERIOD' }] })
      .mockResolvedValueOnce({ rows: [{ id: 8, emp_id: 'EMP-1' }] })
      .mockResolvedValueOnce({ rows: [] });

    await expect(service.assignEmployeeDeduction({
      emp_id: 'EMP-1', deduction_type_id: 2, start_date: '2026-10-01', end_date: '', is_recurring: false,
    }, 'PAY-1')).resolves.toEqual({ id: 8, emp_id: 'EMP-1' });

    expect(pool.query.mock.calls[1][1]).toEqual(['EMP-1', 2, undefined, '2026-10-01', null, true, undefined, null]);
    expect(pool.query.mock.calls[2][1][1]).toBe('EMPLOYEE_DEDUCTION_ASSIGNED');
  });

  test('stores a loan principal and duration, and ends one-time deductions on their start date', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ frequency: 'MONTHLY' }] })
      .mockResolvedValueOnce({ rows: [{ id: 9, emp_id: 'EMP-1' }] }).mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ frequency: 'ONE_TIME' }] })
      .mockResolvedValueOnce({ rows: [{ id: 10, emp_id: 'EMP-1' }] }).mockResolvedValueOnce({ rows: [] });

    await service.assignEmployeeDeduction({
      emp_id: 'EMP-1', deduction_type_id: 3, custom_amount: 2500, principal_amount: '20000',
      start_date: '2026-10-01', end_date: '2027-03-31',
    }, 'HR-1');
    expect(pool.query.mock.calls[1][1]).toEqual(['EMP-1', 3, 2500, '2026-10-01', '2027-03-31', true, undefined, '20000']);

    await service.assignEmployeeDeduction({ emp_id: 'EMP-1', deduction_type_id: 4, custom_amount: 500, start_date: '2026-10-01' }, 'HR-1');
    expect(pool.query.mock.calls[4][1].slice(3, 5)).toEqual(['2026-10-01', '2026-10-01']);
  });

  test('rejects an end date before the start date, a missing start date and negative amounts', async () => {
    pool.query.mockResolvedValue({ rows: [{ frequency: 'MONTHLY' }] });

    await expect(service.assignEmployeeDeduction({
      emp_id: 'EMP-1', deduction_type_id: 3, start_date: '2026-10-01', end_date: '2026-09-01',
    }, 'HR-1')).rejects.toMatchObject({ status: 400, message: 'The end date can not be before the start date.' });
    await expect(service.assignEmployeeDeduction({ emp_id: 'EMP-1', deduction_type_id: 3 }, 'HR-1'))
      .rejects.toMatchObject({ status: 400 });
    await expect(service.assignEmployeeDeduction({
      emp_id: 'EMP-1', deduction_type_id: 3, start_date: '2026-10-01', custom_amount: -5,
    }, 'HR-1')).rejects.toMatchObject({ status: 400 });
    expect(pool.query.mock.calls.every(([sql]) => !/INSERT INTO employee_deductions/.test(sql))).toBe(true);
  });

  test('validates the loan catalog fields on a deduction type', async () => {
    await expect(service.createType({ deduction_code: 'X', name: 'X', category: 'BOGUS' }, 'HR-1'))
      .rejects.toMatchObject({ status: 400 });
    await expect(service.createType({ deduction_code: 'X', name: 'X', frequency: 'DAILY' }, 'HR-1'))
      .rejects.toMatchObject({ status: 400 });
    await expect(service.createType({ deduction_code: 'X', name: 'X', max_amount: -1 }, 'HR-1'))
      .rejects.toMatchObject({ status: 400 });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('stores loan catalog fields and lets an update clear a maximum amount', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 6, category: 'LOAN' }] }).mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 6, name: 'Loan', calculation_method: 'FIXED', is_active: true }] })
      .mockResolvedValueOnce({ rows: [{ id: 6, name: 'Loan', calculation_method: 'FIXED', is_active: true }] })
      .mockResolvedValueOnce({ rows: [] });

    await service.createType({
      deduction_code: 'EMERG', name: 'Emergency Loan', category: 'LOAN', lender: ' Ginhawa ',
      max_amount: '20000', max_note: '', frequency: 'MONTHLY',
    }, 'HR-1');
    expect(pool.query.mock.calls[0][1].slice(12)).toEqual(['LOAN', 'Ginhawa', 20000, null, 'MONTHLY']);

    await service.updateType('6', { max_amount: '' }, 'HR-1');
    const params = pool.query.mock.calls[3][1];
    expect(params.slice(12)).toEqual([null, null, false, null, true, null, false, null]);
  });

  test('updates an employee deduction and returns null when missing', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 8, emp_id: 'EMP-1', custom_amount: 10, status: 'Active', end_date: null }] })
      .mockResolvedValueOnce({ rows: [{ id: 8, emp_id: 'EMP-1', custom_amount: 15, status: 'Active', end_date: null }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    await expect(service.updateEmployeeDeduction('8', { custom_amount: 15 }, 'PAY-1'))
      .resolves.toMatchObject({ custom_amount: 15 });
    expect(pool.query.mock.calls[2][1][1]).toBe('EMPLOYEE_DEDUCTION_UPDATED');
    await expect(service.updateEmployeeDeduction('missing', {}, 'PAY-1')).resolves.toBeNull();
  });

  test('removes an employee deduction by deactivating it', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 8, emp_id: 'EMP-1', deduction_type_id: 2 }] })
      .mockResolvedValueOnce({ rows: [] });

    await expect(service.removeEmployeeDeduction('8', 'HR-1')).resolves.toEqual({
      message: 'Employee deduction removed.', deduction: { id: 8, emp_id: 'EMP-1', deduction_type_id: 2 },
    });
    expect(pool.query.mock.calls[0][0]).toContain("status = 'Inactive'");
  });

  test('calculates fixed, percentage, and custom deduction amounts', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ name: 'Loan', calculation_method: 'FIXED', fixed_amount: '50' }] })
      .mockResolvedValueOnce({ rows: [{ name: 'Tax', calculation_method: 'PERCENTAGE_BASIC', rate: '10' }] })
      .mockResolvedValueOnce({ rows: [{ name: 'Tax', calculation_method: 'PERCENTAGE_GROSS', rate: '10' }] })
      .mockResolvedValueOnce({ rows: [{ name: 'Loan', calculation_method: 'FIXED', fixed_amount: '50' }] })
      .mockResolvedValueOnce({ rows: [] });

    await expect(service.calculate({ deduction_type_id: 1 })).resolves.toEqual({
      deduction_type: 'Loan', calculation_method: 'FIXED', amount: 50,
    });
    await expect(service.calculate({ deduction_type_id: 2, basic_pay: 1000 })).resolves.toMatchObject({ amount: 100 });
    await expect(service.calculate({ deduction_type_id: 3, gross_pay: 2000 })).resolves.toMatchObject({ amount: 200 });
    await expect(service.calculate({ deduction_type_id: 4, custom_amount: '37.25' })).resolves.toMatchObject({ amount: 37.25 });
    await expect(service.calculate({ deduction_type_id: 5 })).resolves.toBeNull();
  });
});
