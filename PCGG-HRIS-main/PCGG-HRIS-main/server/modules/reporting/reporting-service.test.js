const { createReportingService } = require('./reporting-service');

describe('reporting service', () => {
  let pool;
  let service;

  beforeEach(() => {
    pool = { query: jest.fn() };
    service = createReportingService(pool);
  });

  describe('scopeFilters', () => {
    test('keeps caller filters for organisation-wide report roles', async () => {
      await expect(service.scopeFilters({ emp_id: 'PAY-1', role: 'Payroll Officer' }, { department: 'Legal' }))
        .resolves.toEqual({ department: 'Legal' });
      expect(pool.query).not.toHaveBeenCalled();
    });

    test("forces a supervisor's own department from the employee record, ignoring the query", async () => {
      pool.query.mockResolvedValue({ rows: [{ department: 'Finance' }] });
      await expect(service.scopeFilters({ emp_id: 'SUP-1', role: 'Department Supervisor' }, { department: 'Legal', status: 'Active' }))
        .resolves.toEqual({ department: 'Finance', status: 'Active' });
      expect(pool.query.mock.calls[0][1]).toEqual(['SUP-1']);
    });

    test('refuses a supervisor without a department instead of widening to all departments', async () => {
      pool.query.mockResolvedValue({ rows: [] });
      await expect(service.scopeFilters({ emp_id: 'SUP-1', role: 'Department Supervisor' }, {}))
        .rejects.toMatchObject({ status: 403 });
    });
  });

  test('salaryDistribution returns normalized aggregates and binds filters', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{
        grade: 10,
        employee_count: '2',
        min_salary: '1000',
        max_salary: '2000',
        avg_salary: '1500',
        median_salary: '1500',
      }] })
      .mockResolvedValueOnce({ rows: [{
        total_employees: '2',
        min_salary: '1000',
        max_salary: '2000',
        avg_salary: '1500',
        median_salary: '1500',
      }] });

    const result = await service.salaryDistribution({ department: "HR' OR 1=1 --", status: 'Active' });

    expect(pool.query).toHaveBeenCalledTimes(2);
    expect(pool.query.mock.calls[0][0]).toContain('e.department = $1');
    expect(pool.query.mock.calls[0][0]).toContain('e.status = $2');
    expect(pool.query.mock.calls[0][1]).toEqual(["HR' OR 1=1 --", 'Active']);
    expect(result).toEqual({
      by_grade: [{
        grade: 10,
        employee_count: 2,
        min_salary: 1000,
        max_salary: 2000,
        avg_salary: 1500,
        median_salary: 1500,
      }],
      overall: {
        total_employees: 2,
        min_salary: 1000,
        max_salary: 2000,
        avg_salary: 1500,
        median_salary: 1500,
      },
    });
  });

  test('positionAssignments maps counts, salary, and vacancy status', async () => {
    pool.query.mockResolvedValue({ rows: [
      { position_id: 1, position_title: 'Analyst', department: 'HR', grade: 10, monthly_salary: '2500', employee_count: '1', active_count: '1' },
      { position_id: 2, position_title: 'Officer', department: 'HR', grade: 11, monthly_salary: null, employee_count: '0', active_count: '0' },
    ] });

    const result = await service.positionAssignments({ department: 'HR' });

    expect(pool.query.mock.calls[0][1]).toEqual(['HR']);
    expect(result).toEqual([
      { position_id: 1, position_title: 'Analyst', department: 'HR', grade: 10, monthly_salary: 2500, employee_count: 1, active_count: 1, is_vacant: false },
      { position_id: 2, position_title: 'Officer', department: 'HR', grade: 11, monthly_salary: null, employee_count: 0, active_count: 0, is_vacant: true },
    ]);
  });

  test('payrollCost returns department, grade, and total aggregates', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ department: 'HR', employee_count: '2', total_monthly_cost: '5000', avg_monthly_salary: '2500' }] })
      .mockResolvedValueOnce({ rows: [{ grade: 10, employee_count: '2', total_monthly_cost: '5000', unit_salary: '2500' }] })
      .mockResolvedValueOnce({ rows: [{ grand_total: '5000' }] });

    const result = await service.payrollCost({ department: 'HR' });

    expect(pool.query).toHaveBeenCalledTimes(3);
    expect(pool.query.mock.calls.every(([, params]) => params[0] === 'HR')).toBe(true);
    expect(result).toEqual({
      by_department: [{ department: 'HR', employee_count: 2, total_monthly_cost: 5000, avg_monthly_salary: 2500 }],
      by_grade: [{ grade: 10, employee_count: 2, total_monthly_cost: 5000, unit_salary: 2500 }],
      grand_total_monthly: 5000,
    });
  });

  test('stepIncrementEligibility includes last increment dates and handles missing audit table', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{
        emp_id: 'PCGG-001', first_name: 'A', last_name: 'Employee', department: 'HR',
        current_step: 2, grade: 10, current_salary: '2500', position_title: 'Officer',
        max_step: 8, steps_remaining: 6,
      }] })
      .mockResolvedValueOnce({ rows: [{ emp_id: 'PCGG-001', last_increment_date: '2026-01-01' }] });

    const result = await service.stepIncrementEligibility({ department: 'HR' });
    expect(pool.query.mock.calls[0][1]).toEqual(['HR']);
    expect(pool.query.mock.calls[1][1]).toEqual([['PCGG-001']]);
    expect(result[0]).toEqual({
      emp_id: 'PCGG-001', first_name: 'A', last_name: 'Employee', department: 'HR',
      position_title: 'Officer', grade: 10, current_step: 2, max_step: 8,
      steps_remaining: 6, current_salary: 2500, last_increment_date: '2026-01-01',
    });
  });

  test('stepIncrementEligibility degrades gracefully if audit lookup fails', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{
        emp_id: 'PCGG-001', first_name: 'A', last_name: 'Employee', department: 'HR',
        current_step: 2, grade: 10, current_salary: '2500', position_title: null,
        max_step: 8, steps_remaining: 6,
      }] })
      .mockRejectedValueOnce(new Error('audit table unavailable'));

    const result = await service.stepIncrementEligibility({});
    expect(result[0].last_increment_date).toBeNull();
  });
});
