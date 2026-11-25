const { createTaxDistributionService, calculateAnnualTax2025 } = require('./tax-distribution-service');

describe('compensation tax distribution service', () => {
  let pool;
  let service;

  beforeEach(() => {
    pool = { query: jest.fn() };
    service = createTaxDistributionService(pool);
  });

  test('scopes non-privileged lists to the signed-in employee and applies optional filters', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 1, emp_id: 'EMP-1' }] });

    await service.list(
      { emp_id: 'EMP-1', role: 'Regular Employee' },
      { emp_id: 'EMP-2', tax_year: 2026, status: 'Active' }
    );

    expect(pool.query.mock.calls[0][0]).toContain('td.emp_id = $1');
    expect(pool.query.mock.calls[0][0]).toContain('td.tax_year = $2');
    expect(pool.query.mock.calls[0][0]).toContain('td.status = $3');
    expect(pool.query.mock.calls[0][1]).toEqual(['EMP-1', 2026, 'Active']);
  });

  test('allows privileged users to filter by employee ID', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await service.list({ emp_id: 'PAY-1', role: 'Payroll Officer' }, { emp_id: 'EMP-2' });

    expect(pool.query.mock.calls[0][1]).toEqual(['EMP-2']);
    expect(pool.query.mock.calls[0][0]).toContain('td.emp_id = $1');
  });

  test('returns a distribution and enforces owner access', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 1, emp_id: 'EMP-1' }] });

    await expect(service.getById({ emp_id: 'EMP-1', role: 'Regular Employee' }, '1'))
      .resolves.toEqual({ id: 1, emp_id: 'EMP-1' });
    await expect(service.getById({ emp_id: 'EMP-2', role: 'Regular Employee' }, '1'))
      .rejects.toMatchObject({ status: 403, message: 'Access denied.' });
  });

  test('returns null when a distribution does not exist', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await expect(service.getById({ emp_id: 'HR-1', role: 'HR Administrator' }, 'missing')).resolves.toBeNull();
  });

  test('creates a distribution and computes its monthly deduction', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 3, monthly_deduction: '100.00' }] })
      .mockResolvedValueOnce({ rows: [] });

    const result = await service.create({
      emp_id: 'EMP-1', tax_year: 2026, bonus_type: '13th Month',
      total_bonus_amount: 120000, taxable_amount: 30000, total_tax_due: 1200, distribution_months: 12,
    }, 'HR-1');

    expect(result).toEqual({ id: 3, monthly_deduction: '100.00' });
    expect(pool.query.mock.calls[0][1].slice(0, 9)).toEqual([
      'EMP-1', 2026, '13th Month', 120000, 30000, 1200, '100.00', 12, 12,
    ]);
    expect(pool.query.mock.calls[0][1][9]).toBeInstanceOf(Date);
    expect(pool.query.mock.calls[0][1][10]).toBeInstanceOf(Date);
    expect(pool.query.mock.calls[1][1][1]).toBe('TAX_DISTRIBUTION_CREATED');
  });

  test('updates distribution status/months and writes old/new audit values', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 3, emp_id: 'EMP-1', status: 'Active', months_remaining: 12 }] })
      .mockResolvedValueOnce({ rows: [{ id: 3, emp_id: 'EMP-1', status: 'Completed', months_remaining: 0 }] })
      .mockResolvedValueOnce({ rows: [] });

    const result = await service.update('3', { status: 'Completed', months_remaining: 0 }, 'PAY-1');

    expect(result.status).toBe('Completed');
    expect(pool.query.mock.calls[2][1][1]).toBe('TAX_DISTRIBUTION_UPDATED');
    expect(JSON.parse(pool.query.mock.calls[2][1][4])).toEqual({ status: 'Active', months_remaining: 12 });
    expect(JSON.parse(pool.query.mock.calls[2][1][5])).toEqual({ status: 'Completed', months_remaining: 0 });
  });

  test('returns null for an update to a missing distribution', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await expect(service.update('missing', {}, 'PAY-1')).resolves.toBeNull();
  });

  test('cancels a distribution and returns the established response shape', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 3, emp_id: 'EMP-1', tax_year: 2026, bonus_type: '13th', total_tax_due: '1200' }] })
      .mockResolvedValueOnce({ rows: [] });

    const result = await service.cancel('3', 'HR-1');

    expect(result).toMatchObject({ message: 'Tax distribution cancelled.', distribution: { id: 3 } });
    expect(pool.query.mock.calls[1][1][1]).toBe('TAX_DISTRIBUTION_CANCELLED');
  });

  test('updates a setting or returns null when it is missing', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 1, is_active: false }] })
      .mockResolvedValueOnce({ rows: [] });

    await expect(service.updateSetting('1', { is_active: false })).resolves.toEqual({ id: 1, is_active: false });
    expect(pool.query.mock.calls[0][1]).toEqual(['1', undefined, false]);
    await expect(service.updateSetting('missing', {})).resolves.toBeNull();
  });

  test('calculates incremental bonus tax and distribution values', async () => {
    pool.query.mockResolvedValue({ rows: [{ monthly_salary: '20000' }] });

    const result = await service.calculate({ emp_id: 'EMP-1', bonus_amount: 120000, distribution_months: 4 });

    expect(result).toEqual({
      bonus_amount: 120000,
      tax_free_threshold: 90000,
      taxable_amount: 30000,
      total_tax_due: 4000,
      distribution_months: 4,
      monthly_deduction: 1000,
      annual_salary: 240000,
      tax_on_salary: 0,
      tax_on_salary_plus_bonus: 4000,
    });
  });

  test('returns null when the employee has no salary-grade row', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await expect(service.calculate({ emp_id: 'MISSING', bonus_amount: 100000 })).resolves.toBeNull();
  });

  test('calculates 2025 TRAIN tax at the established brackets', () => {
    expect(calculateAnnualTax2025(250000)).toBe(0);
    expect(calculateAnnualTax2025(400000)).toBe(30000);
    expect(calculateAnnualTax2025(500000)).toBe(55000);
  });
});
