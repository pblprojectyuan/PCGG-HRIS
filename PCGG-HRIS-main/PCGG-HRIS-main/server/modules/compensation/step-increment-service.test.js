const { createStepIncrementService } = require('./step-increment-service');

function makeClient({ employeeRows, newSalaryGradeRows = [{ id: 90 }], updatedRows = [{
  emp_id: 'EMP-1', first_name: 'Ada', last_name: 'Employee', position_id: 2,
  step: 3, salary_grade_id: 90, position_title: 'Analyst', grade: 10, monthly_salary: '25000',
}], salaryGradeError = null } = {}) {
  const client = { query: jest.fn(), release: jest.fn() };
  client.query.mockImplementation((sql) => {
    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK' || /SAVEPOINT|ROLLBACK TO SAVEPOINT/.test(sql)) {
      return Promise.resolve({ rows: [], rowCount: 1 });
    }
    if (/FOR UPDATE OF e/.test(sql)) return Promise.resolve({ rows: employeeRows || [] });
    if (/SELECT id FROM salary_grades WHERE grade/.test(sql)) {
      if (salaryGradeError) return Promise.reject(salaryGradeError);
      return Promise.resolve({ rows: newSalaryGradeRows });
    }
    if (/SELECT e\.\*, u\.role/.test(sql)) return Promise.resolve({ rows: updatedRows });
    return Promise.resolve({ rows: [], rowCount: 1 });
  });
  return client;
}

describe('Compensation step increment service', () => {
  test('increments a single employee inside a row-locked transaction and returns the existing DTO', async () => {
    const client = makeClient({
      employeeRows: [{ emp_id: 'EMP-1', first_name: 'Ada', last_name: 'Employee', step: 2, salary_grade_id: 20, position_id: 2, grade: 10 }],
      updatedRows: [{ emp_id: 'EMP-1', first_name: 'Ada', last_name: 'Employee', position_id: 2, step: 3, salary_grade_id: 90, position_title: 'Analyst', grade: 10, monthly_salary: '25000' }],
    });
    const pool = { connect: jest.fn().mockResolvedValue(client) };
    const service = createStepIncrementService(pool);

    const result = await service.increment('EMP-1', 'HR-1');

    expect(client.query.mock.calls[0][0]).toBe('BEGIN');
    expect(client.query.mock.calls.find(([sql]) => /FOR UPDATE OF e/.test(sql))[0]).toContain('FOR UPDATE OF e');
    expect(client.query.mock.calls.find(([sql]) => /UPDATE employees SET step/.test(sql))[1]).toEqual(['EMP-1', 3, 90]);
    expect(result).toEqual({
      message: 'Step incremented to Step 3 for Ada Employee.',
      employee: {
        emp_id: 'EMP-1', first_name: 'Ada', last_name: 'Employee', position_id: 2,
        step: 3, salary_grade_id: 90, position_title: 'Analyst', grade: 10, monthly_salary: 25000,
      },
    });
    expect(client.query.mock.calls.some(([sql]) => sql === 'COMMIT')).toBe(true);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  test('returns not-found and assignment errors with the expected status', async () => {
    const missing = makeClient({ employeeRows: [] });
    const missingService = createStepIncrementService({ connect: jest.fn().mockResolvedValue(missing) });
    await expect(missingService.increment('MISSING', 'HR-1'))
      .rejects.toMatchObject({ status: 404, message: 'Employee not found.' });

    const noGrade = makeClient({ employeeRows: [{ emp_id: 'EMP-2', position_id: null, salary_grade_id: null }] });
    const noGradeService = createStepIncrementService({ connect: jest.fn().mockResolvedValue(noGrade) });
    await expect(noGradeService.increment('EMP-2', 'HR-1'))
      .rejects.toMatchObject({ status: 400, message: 'Employee does not have a position or salary grade assigned.' });
  });

  test('rejects max step and missing salary-grade row without persisting changes', async () => {
    const maxStep = makeClient({ employeeRows: [{ emp_id: 'EMP-1', step: 8, salary_grade_id: 10, position_id: 2, grade: 10 }] });
    const maxService = createStepIncrementService({ connect: jest.fn().mockResolvedValue(maxStep) });
    await expect(maxService.increment('EMP-1', 'HR-1'))
      .rejects.toMatchObject({ status: 400, message: 'Employee is already at maximum step (Step 8) for SG 10.' });

    const missingSalary = makeClient({
      employeeRows: [{ emp_id: 'EMP-1', step: 2, salary_grade_id: 10, position_id: 2, grade: 10 }],
      newSalaryGradeRows: [],
    });
    const salaryService = createStepIncrementService({ connect: jest.fn().mockResolvedValue(missingSalary) });
    await expect(salaryService.increment('EMP-1', 'HR-1'))
      .rejects.toMatchObject({ status: 500, expose: true, message: 'Salary grade record not found for SG 10 Step 3.' });
    expect(missingSalary.query.mock.calls.some(([sql]) => sql === 'ROLLBACK')).toBe(true);
    expect(missingSalary.query.mock.calls.some(([sql]) => /UPDATE employees SET step/.test(sql))).toBe(false);
  });

  test('batch increments eligible employees, skips max-step employees, and reports row errors', async () => {
    const employeeOne = makeClient({
      employeeRows: [{ emp_id: 'EMP-1', step: 2, salary_grade_id: 10, position_id: 1, grade: 10 }],
      updatedRows: [],
    });
    const employeeTwo = makeClient({
      employeeRows: [{ emp_id: 'EMP-2', step: 8, salary_grade_id: 10, position_id: 1, grade: 10 }],
    });
    const employeeThree = makeClient({ employeeRows: [] });
    const pool = { connect: jest.fn()
      .mockResolvedValueOnce(employeeOne)
      .mockResolvedValueOnce(employeeTwo)
      .mockResolvedValueOnce(employeeThree) };
    const service = createStepIncrementService(pool);

    const result = await service.incrementBatch(['EMP-1', 'EMP-2', 'EMP-3'], 'HR-1');

    expect(result).toEqual({
      processed: 1,
      skipped: 1,
      errors: [{ empId: 'EMP-3', error: 'Employee not found.' }],
    });
    expect(employeeOne.query.mock.calls.some(([sql]) => sql === 'COMMIT')).toBe(true);
    expect(employeeTwo.query.mock.calls.some(([sql]) => sql === 'ROLLBACK')).toBe(true);
    expect(pool.connect).toHaveBeenCalledTimes(3);
  });

  test('requires a non-empty ID array for batch processing', async () => {
    const service = createStepIncrementService({ connect: jest.fn() });

    await expect(service.incrementBatch([], 'HR-1'))
      .rejects.toMatchObject({ status: 400, message: 'empIds must be a non-empty array of employee IDs.' });
  });
});
