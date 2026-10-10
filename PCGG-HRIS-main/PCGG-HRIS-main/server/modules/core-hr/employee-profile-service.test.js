const { createEmployeeProfileService } = require('./employee-profile-service');

describe('employee profile service', () => {
  let pool;
  let service;

  beforeEach(() => {
    pool = { query: jest.fn() };
    service = createEmployeeProfileService(pool);
  });

  test('loads by employee ID and returns the established profile DTO', async () => {
    pool.query.mockResolvedValue({ rows: [{
      emp_id: 'EMP-1', biometric_id: 17, first_name: 'A', last_name: 'Employee', email: 'a@example.test',
      role: 'Regular Employee', department: 'HR', position: 'Analyst', status: 'Active', date_hired: '2020-01-01',
      salary: '0', position_id: 3, plantilla_id: 8, salary_grade_id: 4, step: 2,
      vacation_leave: '12.5', sick_leave: '15', pds: { mobile_no: '09170000000' },
      position_title: 'Senior Analyst', grade: 10, monthly_salary: '25000', employee_type: 'Permanent',
      official_department_id: 2, official_division_id: 4, deployed_department_id: 2,
      deployed_division_id: 5, deployed_sub_unit_id: 9, is_detached_deployment: true,
    }] });

    const result = await service.getByEmployeeId('EMP-1');

    expect(pool.query.mock.calls[0][0]).toContain('FROM employees e');
    expect(pool.query.mock.calls[0][0]).toContain('LEFT JOIN users u');
    expect(pool.query.mock.calls[0][1]).toEqual(['EMP-1']);
    expect(result).toEqual({
      emp_id: 'EMP-1', biometric_id: 17, first_name: 'A', last_name: 'Employee', email: 'a@example.test',
      role: 'Regular Employee', department: 'HR', position: 'Analyst', status: 'Active', date_hired: '2020-01-01',
      salary: null,
      leave_balances: { vacation_leave: 12.5, sick_leave: 15 },
      pds: { mobile_no: '09170000000' },
      position_id: 3, step: 2, salary_grade_id: 4, position_title: 'Senior Analyst', grade: 10,
      monthly_salary: 25000, employee_type: 'Permanent', plantilla_id: 8,
      official_department_id: 2, official_division_id: 4, deployed_department_id: 2,
      deployed_division_id: 5, deployed_sub_unit_id: 9, is_detached_deployment: true,
    });
  });

  test('applies profile defaults and keeps legacy salary when no grade is assigned', async () => {
    pool.query.mockResolvedValue({ rows: [{
      emp_id: 'EMP-2', salary: '1234.5', leave_balances: null, sick_leave: null,
    }] });

    const result = await service.getByEmployeeId('EMP-2');

    expect(result.salary).toBe(1234.5);
    expect(result.leave_balances).toEqual({ vacation_leave: 0, sick_leave: 0 });
    expect(result.employee_type).toBe('Permanent');
    expect(result.pds).toBeNull();
    expect(result.is_detached_deployment).toBe(false);
  });

  test('returns null for an unknown employee', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await expect(service.getByEmployeeId('MISSING')).resolves.toBeNull();
  });
});
