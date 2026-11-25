const { createEmployeeDirectoryService, PDS_SUMMARY_KEYS } = require('./employee-directory-service');

describe('employee directory service', () => {
  let pool;
  let service;

  beforeEach(() => {
    pool = { query: jest.fn() };
    service = createEmployeeDirectoryService(pool);
  });

  test.each([1000, 1001])('bounds the employee directory at 1000 rows (%i)', async count => {
    pool.query.mockResolvedValue({ rows: Array.from({ length: count }, () => ({ emp_id: 'E1' })) });
    const result = service.list({ emp_id: 'HR-1', role: 'HR Administrator' });
    if (count === 1000) await expect(result).resolves.toHaveLength(1000);
    else await expect(result).rejects.toMatchObject({ status: 413, code: 'RESOURCE_LIMIT' });
    expect(pool.query.mock.calls[0][0]).toMatch(/ORDER BY e\.emp_id DESC LIMIT 1001$/);
  });

  test('scopes regular employees to their own record even if they request another ID', async () => {
    pool.query.mockResolvedValue({ rows: [{ emp_id: 'EMP-1', salary: '9000' }] });

    await service.list(
      { emp_id: 'EMP-1', role: 'Regular Employee' },
      { emp_id: 'EMP-2' }
    );

    expect(pool.query.mock.calls[0][0]).toContain('e.emp_id = $1');
    expect(pool.query.mock.calls[0][0]).not.toContain('e.emp_id = $2');
    expect(pool.query.mock.calls[0][1]).toEqual(['EMP-1']);
  });

  test('scopes supervisors by department and applies the requested employee filter', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await service.list(
      { emp_id: 'SUP-1', role: 'Department Supervisor', department: 'Finance' },
      { emp_id: 'EMP-9' }
    );

    expect(pool.query.mock.calls[0][0]).toContain('e.department = $1');
    expect(pool.query.mock.calls[0][0]).toContain('e.emp_id = $2');
    expect(pool.query.mock.calls[0][1]).toEqual(['Finance', 'EMP-9']);
  });

  test('returns HR directory rows in the existing DTO shape', async () => {
    pool.query.mockResolvedValue({ rows: [{
      emp_id: 'EMP-1', biometric_id: 7, first_name: 'A', last_name: 'Employee', email: 'a@example.test',
      role: 'Regular Employee', department: 'HR', position: 'Analyst', status: 'Active', date_hired: '2020-01-01',
      salary: '0', position_id: 2, salary_grade_id: 4, plantilla_id: 5, step: 2,
      vacation_leave: '10.5', sick_leave: '15', pds: null, position_title: 'Senior Analyst',
      grade: 11, monthly_salary: '32000', employee_type: 'Permanent',
      plantilla_item_number: '11-001', plantilla_appointment_status: 'PERMANENT',
      official_department_id: 1, official_department_name: 'HR', official_division_id: 2,
      official_division_name: 'Personnel', deployed_department_id: 1, deployed_department_name: 'HR',
      deployed_division_id: 3, deployed_division_name: 'Finance',
    }] });

    const result = await service.list({ emp_id: 'HR-1', role: 'HR Administrator' });

    expect(result[0]).toMatchObject({
      emp_id: 'EMP-1',
      salary: null,
      leave_balances: { vacation_leave: 10.5, sick_leave: 15 },
      monthly_salary: 32000,
      plantilla_item_number: '11-001',
      deployed_division_name: 'Finance',
    });
    expect(pool.query.mock.calls[0][0]).toContain('LEFT JOIN salary_grades sg_current');
  });

  test('selects a PDS summary instead of the full PDS document', async () => {
    pool.query.mockResolvedValue({ rows: [{ emp_id: 'EMP-1', pds: { sex: 'Female', civil_status: 'Single' } }] });

    const result = await service.list({ emp_id: 'HR-1', role: 'HR Administrator' });
    const sql = pool.query.mock.calls[0][0];

    expect(sql).not.toMatch(/SELECT e\.\*/);
    expect(sql).not.toMatch(/\be\.pds\b(?!->| IS NULL)/);
    for (const key of PDS_SUMMARY_KEYS) expect(sql).toContain(`'${key}', e.pds->'${key}'`);
    expect(result[0].pds).toEqual({ sex: 'Female', civil_status: 'Single' });
  });
});
