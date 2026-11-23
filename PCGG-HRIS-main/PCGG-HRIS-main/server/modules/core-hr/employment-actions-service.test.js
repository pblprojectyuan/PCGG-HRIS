const {
  createEmploymentActionsService,
  promotionApplyDate,
} = require('./employment-actions-service');

describe('employment actions service', () => {
  test.each([
    ['2026-06-15', '2026-06-16'],
    ['2026-06-30', '2026-07-01'],
    ['2026-02-28', '2026-03-01'],
    ['2024-02-28', '2024-03-01'],
  ])('moves promotion date %s to the next payroll period', (effectiveDate, applyOn) => {
    expect(promotionApplyDate(effectiveDate)).toBe(applyOn);
  });

  test('rejects promotion dates outside the configured payroll cutoffs', () => {
    expect(() => promotionApplyDate('2026-06-14'))
      .toThrow('Promotion dates must be the 15th or 30th; February uses the 28th.');
    expect(() => promotionApplyDate('2024-02-29'))
      .toThrow('Promotion dates must be the 15th or 30th; February uses the 28th.');
  });

  test('schedules a future offboarding without changing the employee early', async () => {
    const employee = {
      emp_id: 'EMP-1',
      status: 'Active',
      position: 'Analyst',
      position_id: null,
      plantilla_id: 3,
      salary_grade_id: 20,
      step: 2,
      employee_type: 'Permanent',
      department: 'Legal',
      grade: 10,
    };
    const action = {
      id: 8,
      emp_id: 'EMP-1',
      action_type: 'OFFBOARDING',
      status: 'SCHEDULED',
      effective_date: '2026-06-15',
      apply_on: '2026-06-15',
    };
    const client = { query: jest.fn(), release: jest.fn() };
    client.query.mockImplementation(sql => {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return Promise.resolve({ rows: [] });
      if (/to_char\(CURRENT_DATE/.test(sql)) return Promise.resolve({ rows: [{ today: '2026-06-01' }] });
      if (/AS target_active/.test(sql)) return Promise.resolve({ rows: [{ target_active: false, other_active: true }] });
      if (/FROM employees e/.test(sql)) return Promise.resolve({ rows: [employee] });
      if (/FROM employment_actions/.test(sql)) return Promise.resolve({ rows: [] });
      if (/INSERT INTO employment_actions/.test(sql)) return Promise.resolve({ rows: [action] });
      return Promise.resolve({ rows: [] });
    });
    const service = createEmploymentActionsService({ connect: jest.fn().mockResolvedValue(client) });

    await expect(service.create({ emp_id: 'HR-1' }, {
      action_type: 'OFFBOARDING',
      emp_id: 'EMP-1',
      effective_date: '2026-06-15',
      reason: 'Retirement',
    })).resolves.toEqual(action);

    expect(client.query.mock.calls.some(([sql]) => /UPDATE employees SET status/.test(sql))).toBe(false);
    expect(client.query.mock.calls.some(([sql]) => sql === 'COMMIT')).toBe(true);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  test('rejects a past effective date and rolls back', async () => {
    const client = { query: jest.fn(), release: jest.fn() };
    client.query.mockImplementation(sql => {
      if (sql === 'BEGIN' || sql === 'ROLLBACK') return Promise.resolve({ rows: [] });
      if (/to_char\(CURRENT_DATE/.test(sql)) return Promise.resolve({ rows: [{ today: '2026-06-01' }] });
      return Promise.resolve({ rows: [] });
    });
    const service = createEmploymentActionsService({ connect: jest.fn().mockResolvedValue(client) });

    await expect(service.create({ emp_id: 'HR-1' }, {
      action_type: 'OFFBOARDING',
      emp_id: 'EMP-1',
      effective_date: '2026-05-31',
      reason: 'Retirement',
    })).rejects.toMatchObject({ status: 400, message: 'Effective date cannot be in the past.' });

    expect(client.query.mock.calls.some(([sql]) => sql === 'ROLLBACK')).toBe(true);
    expect(client.query.mock.calls.some(([sql]) => sql === 'COMMIT')).toBe(false);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  test('applies same-day offboarding atomically and disables account access', async () => {
    const employee = {
      emp_id: 'EMP-1',
      status: 'Active',
      position: 'Analyst',
      position_id: null,
      plantilla_id: 3,
      salary_grade_id: 20,
      step: 2,
      employee_type: 'Permanent',
      department: 'Legal',
      grade: 10,
    };
    const action = {
      id: 9,
      emp_id: 'EMP-1',
      action_type: 'OFFBOARDING',
      status: 'SCHEDULED',
      effective_date: '2026-06-01',
      apply_on: '2026-06-01',
      reason: 'Retirement',
      created_by: 'HR-1',
      old_value: {
        position_id: null,
        plantilla_id: 3,
        salary_grade_id: 20,
        step: 2,
      },
    };
    const completed = { ...action, status: 'COMPLETED' };
    const client = { query: jest.fn(), release: jest.fn() };
    client.query.mockImplementation(sql => {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return Promise.resolve({ rows: [] });
      if (/to_char\(CURRENT_DATE/.test(sql)) return Promise.resolve({ rows: [{ today: '2026-06-01' }] });
      if (/AS target_active/.test(sql)) return Promise.resolve({ rows: [{ target_active: false, other_active: true }] });
      if (/FROM employees e/.test(sql)) return Promise.resolve({ rows: [employee] });
      if (/FROM employment_actions/.test(sql)) return Promise.resolve({ rows: [] });
      if (/INSERT INTO employment_actions/.test(sql)) return Promise.resolve({ rows: [action] });
      if (/UPDATE employment_actions/.test(sql)) return Promise.resolve({ rows: [completed] });
      return Promise.resolve({ rows: [] });
    });
    const identityService = { setAccountActive: jest.fn().mockResolvedValue(undefined) };
    const service = createEmploymentActionsService({ connect: jest.fn().mockResolvedValue(client) }, identityService);

    await expect(service.create({ emp_id: 'HR-1' }, {
      action_type: 'OFFBOARDING',
      emp_id: 'EMP-1',
      effective_date: '2026-06-01',
      reason: 'Retirement',
    })).resolves.toEqual(completed);

    expect(client.query.mock.calls.some(([sql]) => /UPDATE employees SET status = 'Inactive'/.test(sql))).toBe(true);
    expect(identityService.setAccountActive).toHaveBeenCalledWith(client, 'EMP-1', false);
    expect(client.query.mock.calls.some(([sql]) => /INSERT INTO employment_history/.test(sql))).toBe(true);
    expect(client.query.mock.calls.some(([sql]) => sql === 'COMMIT')).toBe(true);
  });

  test('offboarding cannot disable the last active super administrator', async () => {
    const employee = { emp_id: 'SUPER-1', status: 'Active', position_id: null,
      plantilla_id: null, salary_grade_id: null, step: 1 };
    const action = { id: 9, emp_id: 'SUPER-1', action_type: 'OFFBOARDING',
      apply_on: '2026-06-01', old_value: { position_id: null, plantilla_id: null, salary_grade_id: null, step: 1 } };
    const client = { query: jest.fn(async sql => {
      if (/to_char\(CURRENT_DATE/.test(sql)) return { rows: [{ today: '2026-06-01' }] };
      if (/AS target_active/.test(sql)) return { rows: [{ target_active: true, other_active: false }] };
      if (/FROM employees e/.test(sql)) return { rows: [employee] };
      if (/INSERT INTO employment_actions/.test(sql)) return { rows: [action] };
      return { rows: [] };
    }), release: jest.fn() };
    const identity = { setAccountActive: jest.fn() };
    const service = createEmploymentActionsService({ connect: jest.fn().mockResolvedValue(client) }, identity);
    await expect(service.create({ emp_id: 'HR-1' }, {
      action_type: 'OFFBOARDING', emp_id: 'SUPER-1', effective_date: '2026-06-01', reason: 'Retirement',
    })).rejects.toMatchObject({ status: 409 });
    expect(identity.setAccountActive).not.toHaveBeenCalled();
    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
  });

  test('applies a scheduled promotion at the next payroll period and records history', async () => {
    const employee = {
      emp_id: 'EMP-1',
      status: 'Active',
      position: 'Analyst I',
      position_id: null,
      plantilla_id: 3,
      salary_grade_id: 20,
      step: 2,
      employee_type: 'Permanent',
      department: 'Legal',
      grade: 10,
    };
    const action = {
      id: 11,
      emp_id: 'EMP-1',
      action_type: 'PROMOTION',
      status: 'SCHEDULED',
      effective_date: '2026-06-15',
      apply_on: '2026-06-16',
      reason: 'Promotion to Analyst II',
      created_by: 'HR-1',
      target_plantilla_id: 8,
      target_step: 2,
      old_value: {
        position_id: null,
        plantilla_id: 3,
        salary_grade_id: 20,
        step: 2,
      },
    };
    const target = {
      id: 8,
      item_number: 'PL-008',
      position_title: 'Analyst II',
      salary_grade: 11,
      plantilla_department_id: 4,
      plantilla_division_id: 2,
      occupancy_status: 'VACANT',
      is_active: true,
      occupant_emp_id: null,
      department_name: 'Legal',
    };
    const client = { query: jest.fn(), release: jest.fn() };
    client.query.mockImplementation((sql) => {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK' || /SAVEPOINT|RELEASE SAVEPOINT/.test(sql)) {
        return Promise.resolve({ rows: [] });
      }
      if (/WHERE status = 'SCHEDULED' AND apply_on <= CURRENT_DATE/.test(sql)) {
        return Promise.resolve({ rows: [{ id: action.id }] });
      }
      if (/SELECT \* FROM employment_actions/.test(sql)) return Promise.resolve({ rows: [action] });
      if (/FROM employees e/.test(sql)) return Promise.resolve({ rows: [employee] });
      if (/FROM plantilla_positions pp/.test(sql)) return Promise.resolve({ rows: [target] });
      if (/SELECT id, monthly_salary FROM salary_grades/.test(sql)) {
        return Promise.resolve({ rows: [{ id: 121, monthly_salary: '30000.00' }] });
      }
      return Promise.resolve({ rows: [] });
    });
    const service = createEmploymentActionsService({ connect: jest.fn().mockResolvedValue(client) });

    await expect(service.applyDueActions()).resolves.toEqual({ completed: 1, failed: 0 });

    expect(client.query.mock.calls.find(([sql]) => /UPDATE employees\s+SET plantilla_id/.test(sql))[1])
      .toEqual([8, 2, 4, 2, 'EMP-1']);
    const historyCall = client.query.mock.calls.find(([sql]) => /INSERT INTO employment_history/.test(sql));
    expect(historyCall[1][4]).toBe('2026-06-16');
    expect(client.query.mock.calls.some(([sql]) => /UPDATE employment_actions\s+SET status = 'COMPLETED'/.test(sql))).toBe(true);
    expect(client.release).toHaveBeenCalledTimes(1);
  });
});
