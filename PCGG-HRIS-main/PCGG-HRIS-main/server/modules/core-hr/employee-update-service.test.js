const { createEmployeeUpdateService } = require('./employee-update-service');

function makeFixture({ employeeRows = [{
  position_id: null, step: 1, salary_grade_id: null, status: 'Active',
  employee_type: 'Permanent', department: 'HR', plantilla_id: null, email: 'self@example.test', first_name: 'Sample',
}], plantillaRows = [], titleRows, deploymentError = null, gradeRows = [{ id: 42 }], fullRows = [] } = {}) {
  const client = { query: jest.fn(), release: jest.fn() };
  client.query.mockImplementation((sql, params) => {
    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return Promise.resolve({ rows: [], rowCount: 1 });
    if (/AS target_active/.test(sql)) return Promise.resolve({ rows: [{ target_active: false, other_active: true }] });
    if (/SELECT DISTINCT position_title/.test(sql)) return Promise.resolve({ rows: titleRows ?? [{ position_title: params[0] }] });
    if (/SELECT pds->>'philsys_no'/.test(sql)) return Promise.resolve({ rows: [{ philsys_no: 'legacy-value' }] });
    if (/SELECT position_id, step, salary_grade_id, status, employee_type, department, plantilla_id, email, first_name FROM employees/.test(sql)) {
      return Promise.resolve({ rows: employeeRows });
    }
    if (/SELECT \* FROM plantilla_positions/.test(sql)) return Promise.resolve({ rows: plantillaRows });
    if (/SELECT id FROM salary_grades WHERE grade/.test(sql)) return Promise.resolve({ rows: gradeRows });
    if (/SELECT name FROM departments/.test(sql)) return Promise.resolve({ rows: [{ name: 'Research' }] });
    if (/SELECT position_title FROM plantilla_positions/.test(sql)) return Promise.resolve({ rows: [{ position_title: 'Analyst' }] });
    if (/SELECT position_id, step, salary_grade_id, status, employee_type, department FROM employees/.test(sql)) {
      return Promise.resolve({ rows: fullRows });
    }
    return Promise.resolve({ rows: [], rowCount: 1 });
  });

  const pool = { connect: jest.fn().mockResolvedValue(client) };
  const resolveDeployment = deploymentError
    ? jest.fn().mockRejectedValue(deploymentError)
    : jest.fn().mockResolvedValue({ department_id: 3, division_id: 4, sub_unit_id: null });
  const identityService = { updateEmployeeRole: jest.fn().mockResolvedValue(undefined), invalidateEmailSecurity: jest.fn().mockResolvedValue(undefined) };
  const leaveBalanceService = { updateEmployeeBalances: jest.fn().mockResolvedValue(undefined) };
  const issueEmailVerification = jest.fn().mockResolvedValue(undefined);
  const service = createEmployeeUpdateService({ pool, resolveDeployment, identityService, leaveBalanceService, issueEmailVerification });
  return { client, pool, resolveDeployment, identityService, leaveBalanceService, issueEmailVerification, service };
}

describe('employee update service', () => {
  test('rejects unlisted titles and writes canonical titles without keeping an overriding legacy link', async () => {
    const invalid = makeFixture({ titleRows: [] });
    await expect(invalid.service.update('EMP-1', { position: 'Unlisted' }, 'HR-1', true)).rejects.toMatchObject({ status: 400 });
    expect(invalid.client.query).toHaveBeenCalledWith('ROLLBACK');
    const valid = makeFixture({ titleRows: [{ position_title: 'LEGAL ASSISTANT I' }] });
    await valid.service.update('EMP-1', { position: 'Legal Assistant I' }, 'HR-1', true);
    const [sql, values] = valid.client.query.mock.calls.find(([query]) => /UPDATE employees SET/.test(query));
    expect(sql).toContain('position_id = NULL');
    expect(values).toEqual(['EMP-1', 'LEGAL ASSISTANT I']);
  });
  test('preserves unchanged legacy PCNs but rejects changed invalid ones', async () => {
    const unchanged = makeFixture();
    await expect(unchanged.service.update('EMP-1', { pds: { philsys_no: 'legacy-value' } }, 'EMP-1', false)).resolves.toMatchObject({ message: 'Employee updated successfully.' });
    const changed = makeFixture();
    await expect(changed.service.update('EMP-1', { pds: { philsys_no: 'invalid-new' } }, 'EMP-1', false)).rejects.toMatchObject({ status: 400, message: 'PhilSys Card Number must contain 16 digits.' });
    expect(changed.client.query.mock.calls.some(([sql]) => sql === 'ROLLBACK')).toBe(true);
  });
  test('updates profile fields and returns the existing response shape', async () => {
    const fixture = makeFixture();

    const result = await fixture.service.update(
      'EMP-1', { email: 'self@example.test', first_name: 'Updated' }, 'EMP-1', false,
      [{ field: 'pds.date_of_birth' }]
    );

    expect(result).toEqual({
      message: 'Employee updated successfully.',
      pds_warnings: [{ field: 'pds.date_of_birth' }],
    });
    const updateCall = fixture.client.query.mock.calls.find(([sql]) => /UPDATE employees SET/.test(sql));
    expect(updateCall[1]).toEqual(['EMP-1', 'Updated', 'self@example.test']);
    expect(fixture.client.query.mock.calls.at(0)[0]).toBe('BEGIN');
    expect(fixture.client.query.mock.calls.some(([sql]) => sql === 'COMMIT')).toBe(true);
    expect(fixture.client.release).toHaveBeenCalledTimes(1);
  });

  test('rejects employee email changes and rolls back', async () => {
    const fixture = makeFixture();
    await expect(fixture.service.update('EMP-1', { email: 'other@example.test' }, 'EMP-1', false))
      .rejects.toMatchObject({ status: 403 });
    expect(fixture.identityService.invalidateEmailSecurity).not.toHaveBeenCalled();
    expect(fixture.client.query.mock.calls.some(([sql]) => sql === 'ROLLBACK')).toBe(true);
  });

  test('invalidates account security in the HR email update transaction', async () => {
    const fixture = makeFixture();
    const result = await fixture.service.update('EMP-1', { email: 'other@example.test' }, 'HR-1', true);
    expect(result.email_verification_required).toBe(true);
    expect(fixture.identityService.invalidateEmailSecurity).toHaveBeenCalledWith(fixture.client, 'EMP-1', 'HR-1');
    expect(fixture.identityService.invalidateEmailSecurity.mock.invocationCallOrder[0])
      .toBeLessThan(fixture.client.query.mock.invocationCallOrder[fixture.client.query.mock.calls.findIndex(([sql]) => sql === 'COMMIT')]);
    expect(fixture.issueEmailVerification).toHaveBeenCalledWith('EMP-1', 'other@example.test', 'Sample');
    expect(fixture.client.release.mock.invocationCallOrder[0]).toBeLessThan(fixture.issueEmailVerification.mock.invocationCallOrder[0]);
  });

  test('reports delivery failure without undoing a committed email change', async () => {
    const fixture = makeFixture();
    fixture.issueEmailVerification.mockRejectedValue(new Error('mail unavailable'));
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const result = await fixture.service.update('EMP-1', { email: 'other@example.test' }, 'HR-1', true);
      expect(result.verification_warning).toMatch(/could not be sent/);
      expect(fixture.client.query).toHaveBeenCalledWith('COMMIT');
      expect(fixture.client.query).not.toHaveBeenCalledWith('ROLLBACK');
    } finally { log.mockRestore(); }
  });

  test('saves reviewed biometric ID and resolves salary grade plus step to its schedule row', async () => {
    const fixture = makeFixture({ gradeRows: [{ id: 123 }] });

    await fixture.service.update('EMP-1', {
      biometric_id: 456,
      grade: '12',
      step: 3,
    }, 'HR-1', true);

    expect(fixture.client.query.mock.calls.find(([sql]) => /SELECT id FROM salary_grades WHERE grade/.test(sql))[1])
      .toEqual([12, 3]);
    const updateCall = fixture.client.query.mock.calls.find(([sql]) => /UPDATE employees SET/.test(sql));
    expect(updateCall[1]).toEqual(['EMP-1', 456, 3, 123]);
  });

  test('rejects a step outside the selected grade and rolls back', async () => {
    const fixture = makeFixture();

    await expect(fixture.service.update('EMP-1', { grade: 33, step: 3 }, 'HR-1', true))
      .rejects.toMatchObject({ status: 400, message: 'Invalid step for SG 33.' });

    expect(fixture.client.query.mock.calls.some(([sql]) => sql === 'ROLLBACK')).toBe(true);
    expect(fixture.client.query.mock.calls.some(([sql]) => sql === 'COMMIT')).toBe(false);
  });

  test('does not update identity role or leave balances for non-HR callers', async () => {
    const fixture = makeFixture();

    await fixture.service.update('EMP-1', {
      email: 'self@example.test', role: 'Super Administrator',
      leave_balances: { vacation_leave: 0 },
    }, 'EMP-1', false);

    expect(fixture.identityService.updateEmployeeRole).not.toHaveBeenCalled();
    expect(fixture.leaveBalanceService.updateEmployeeBalances).not.toHaveBeenCalled();
  });

  test('delegates HR role and balance changes within the transaction', async () => {
    const fixture = makeFixture();

    await fixture.service.update('EMP-1', {
      role: 'HR Administrator', leave_balances: { vacation_leave: 0, sick_leave: 8 },
    }, 'HR-1', true);

    expect(fixture.identityService.updateEmployeeRole).toHaveBeenCalledWith(fixture.client, 'EMP-1', 'HR Administrator');
    expect(fixture.leaveBalanceService.updateEmployeeBalances).toHaveBeenCalledWith(
      fixture.client, 'EMP-1', { vacation_leave: 0, sick_leave: 8 }
    );
    const commitIndex = fixture.client.query.mock.calls.findIndex(([sql]) => sql === 'COMMIT');
    expect(commitIndex).toBeGreaterThan(-1);
  });

  test.each([{ role: 'HR Administrator' }, { status: 'Inactive' }])(
    'blocks removing the last active super administrator via %p', async change => {
      const fixture = makeFixture();
      const original = fixture.client.query.getMockImplementation();
      fixture.client.query.mockImplementation((sql, params) => /AS target_active/.test(sql)
        ? Promise.resolve({ rows: [{ target_active: true, other_active: false }] })
        : original(sql, params));
      await expect(fixture.service.update('EMP-1', change, 'HR-1', true))
        .rejects.toMatchObject({ status: 409, message: expect.stringMatching(/one active Super Administrator/) });
      expect(fixture.client.query).toHaveBeenCalledWith('ROLLBACK');
      expect(fixture.identityService.updateEmployeeRole).not.toHaveBeenCalled();
    });

  test('allows demotion when another active super administrator exists', async () => {
    const fixture = makeFixture();
    const original = fixture.client.query.getMockImplementation();
    fixture.client.query.mockImplementation((sql, params) => /AS target_active/.test(sql)
      ? Promise.resolve({ rows: [{ target_active: true, other_active: true }] })
      : original(sql, params));
    await fixture.service.update('EMP-1', { role: 'HR Administrator' }, 'HR-1', true);
    expect(fixture.identityService.updateEmployeeRole).toHaveBeenCalledWith(fixture.client, 'EMP-1', 'HR Administrator');
    expect(fixture.client.query).toHaveBeenCalledWith('COMMIT');
  });

  test('rejects unknown newly assigned roles', async () => {
    const fixture = makeFixture();
    await expect(fixture.service.update('EMP-1', { role: 'Unknown' }, 'HR-1', true))
      .rejects.toMatchObject({ status: 400 });
    expect(fixture.identityService.updateEmployeeRole).not.toHaveBeenCalled();
  });

  test('returns null and rolls back when employee is missing', async () => {
    const fixture = makeFixture({ employeeRows: [] });

    const result = await fixture.service.update('MISSING', {}, 'HR-1', true);

    expect(result).toBeNull();
    expect(fixture.client.query.mock.calls.map(([sql]) => sql)).toEqual([
      'BEGIN',
      'SELECT position_id, step, salary_grade_id, status, employee_type, department, plantilla_id, email, first_name FROM employees WHERE emp_id = $1 FOR UPDATE',
      'ROLLBACK',
    ]);
  });

  test('prevents removing PDS eligibility rows linked to license renewals', async () => {
    const fixture = makeFixture();
    fixture.client.query.mockImplementation((sql) => {
      if (sql === 'BEGIN' || sql === 'ROLLBACK') return Promise.resolve({ rows: [], rowCount: 1 });
      if (/SELECT position_id, step, salary_grade_id, status, employee_type, department, plantilla_id, email, first_name FROM employees/.test(sql)) {
        return Promise.resolve({ rows: [{
          position_id: null, step: 1, salary_grade_id: null, status: 'Active',
          employee_type: 'Permanent', department: 'HR', plantilla_id: null,
        }] });
      }
      if (/SELECT pds_eligibility_id/.test(sql)) {
        return Promise.resolve({ rows: [{ pds_eligibility_id: 'linked-entry' }] });
      }
      return Promise.resolve({ rows: [], rowCount: 1 });
    });

    await expect(fixture.service.update(
      'EMP-1',
      { pds: { eligibility: [{ eligibility_id: 'another-entry' }] } },
      'HR-1',
      true
    )).rejects.toMatchObject({
      status: 409,
      message: 'A PDS eligibility entry linked to License Renewals cannot be removed. Unlink its renewal record first.',
    });

    expect(fixture.client.query.mock.calls.some(([sql]) => sql === 'ROLLBACK')).toBe(true);
    expect(fixture.client.query.mock.calls.some(([sql]) => sql === 'COMMIT')).toBe(false);
  });

  test('rejects an invalid salary step and rolls back', async () => {
    const fixture = makeFixture({ employeeRows: [{
      position_id: 3, step: 1, salary_grade_id: 42, status: 'Active',
      employee_type: 'Permanent', department: 'HR', plantilla_id: null,
    }] });
    fixture.client.query.mockImplementation((sql) => {
      if (sql === 'BEGIN' || sql === 'ROLLBACK') return Promise.resolve({ rows: [], rowCount: 1 });
      if (/SELECT position_id, step, salary_grade_id, status, employee_type, department, plantilla_id, email, first_name FROM employees/.test(sql)) {
        return Promise.resolve({ rows: [{
          position_id: 3, step: 1, salary_grade_id: 42, status: 'Active',
          employee_type: 'Permanent', department: 'HR', plantilla_id: null,
        }] });
      }
      if (/SELECT grade FROM salary_grades/.test(sql)) return Promise.resolve({ rows: [{ grade: 10 }] });
      return Promise.resolve({ rows: [], rowCount: 1 });
    });

    await expect(fixture.service.update('EMP-1', { step: 9 }, 'HR-1', true))
      .rejects.toMatchObject({ status: 400, message: 'Invalid step: Step must be between 1 and 8 (provided: 9).' });
    expect(fixture.client.query.mock.calls.some(([sql]) => sql === 'ROLLBACK')).toBe(true);
    expect(fixture.client.query.mock.calls.some(([sql]) => sql === 'COMMIT')).toBe(false);
  });

  test('transfers plantilla occupancy and applies item-owned title, grade, and deployment', async () => {
    const fixture = makeFixture({
      employeeRows: [{
        position_id: null, step: 1, salary_grade_id: 10, status: 'Active',
        employee_type: 'Permanent', department: 'Old', plantilla_id: 8,
      }],
      plantillaRows: [{
        id: 9, is_active: true, occupancy_status: 'VACANT', item_number: '10-002',
        plantilla_department_id: 3, plantilla_division_id: 4,
        position_title: 'Senior Analyst', salary_grade: 10,
      }],
      fullRows: [],
    });
    fixture.client.query.mockImplementation((sql) => {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return Promise.resolve({ rows: [], rowCount: 1 });
      if (/SELECT position_id, step, salary_grade_id, status, employee_type, department, plantilla_id, email, first_name FROM employees/.test(sql)) {
        return Promise.resolve({ rows: [{
          position_id: null, step: 1, salary_grade_id: 10, status: 'Active',
          employee_type: 'Permanent', department: 'Old', plantilla_id: 8,
        }] });
      }
      if (/SELECT \* FROM plantilla_positions/.test(sql)) return Promise.resolve({ rows: [{
        id: 9, is_active: true, occupancy_status: 'VACANT', item_number: '10-002',
        plantilla_department_id: 3, plantilla_division_id: 4,
        position_title: 'Senior Analyst', salary_grade: 10,
      }] });
      if (/SELECT id FROM salary_grades WHERE grade/.test(sql)) return Promise.resolve({ rows: [{ id: 91 }] });
      if (/SELECT name FROM departments/.test(sql)) return Promise.resolve({ rows: [{ name: 'Research' }] });
      if (/SELECT position_id, step, salary_grade_id, status, employee_type, department FROM employees/.test(sql)) return Promise.resolve({ rows: [] });
      return Promise.resolve({ rows: [], rowCount: 1 });
    });

    await fixture.service.update('EMP-1', { plantilla_id: 9 }, 'HR-1', true);

    expect(fixture.client.query.mock.calls.some(([sql, params]) => /occupancy_status='VACANT'/.test(sql) && params[0] === 8)).toBe(true);
    expect(fixture.client.query.mock.calls.some(([sql, params]) => /occupancy_status='FILLED'/.test(sql) && params[0] === 9)).toBe(true);
    const updateCall = fixture.client.query.mock.calls.find(([sql]) => /UPDATE employees SET/.test(sql));
    expect(updateCall[0]).toContain('position_id = NULL');
    expect(updateCall[1]).toContain('Senior Analyst');
    expect(updateCall[1]).toContain(91);
    expect(updateCall[1]).toContain(3);
    expect(updateCall[1]).toContain(4);
  });

  test('rolls back when the requested deployment does not match organization hierarchy', async () => {
    const fixture = makeFixture({ deploymentError: Object.assign(new Error('Invalid organization id.'), { status: 400 }) });

    await expect(fixture.service.update('EMP-1', { deployed_department_id: 'invalid' }, 'HR-1', true))
      .rejects.toMatchObject({ status: 400, message: 'Invalid organization id.' });
    expect(fixture.resolveDeployment).toHaveBeenCalled();
    expect(fixture.client.query.mock.calls.some(([sql]) => sql === 'ROLLBACK')).toBe(true);
    expect(fixture.client.query.mock.calls.some(([sql]) => sql === 'COMMIT')).toBe(false);
  });
});
