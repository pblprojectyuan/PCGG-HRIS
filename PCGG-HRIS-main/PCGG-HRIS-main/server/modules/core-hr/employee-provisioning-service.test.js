const { createEmployeeProvisioningService } = require('./employee-provisioning-service');
const { createEmployeeCreatedEvent } = require('./employee-events');

function makeFixture({ emailRows = [], seatRows = [], titleRows = [{ position_title: 'Analyst' }], gradeRows = [], employmentTypeRows = [], departmentRows = [], pdsRecordRows = [{ id: '42' }], identityError = null, outboxError = null, complianceError = null } = {}) {
  const client = { query: jest.fn(), release: jest.fn() };
  client.query.mockImplementation((sql) => {
    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return Promise.resolve({ rows: [], rowCount: 1 });
    if (/SELECT emp_id FROM employees WHERE LOWER\(email\)/.test(sql)) return Promise.resolve({ rows: emailRows });
    if (/SELECT DISTINCT position_title/.test(sql)) return Promise.resolve({ rows: titleRows });
    if (/FROM plantilla_positions/.test(sql)) return Promise.resolve({ rows: seatRows });
    if (/SELECT id FROM salary_grades WHERE grade/.test(sql)) return Promise.resolve({ rows: gradeRows });
    if (/SELECT name FROM employment_types/.test(sql)) return Promise.resolve({ rows: employmentTypeRows });
    if (/SELECT name FROM departments/.test(sql)) return Promise.resolve({ rows: departmentRows });
    if (/UPDATE pds_records/.test(sql)) return Promise.resolve({ rows: pdsRecordRows });
    return Promise.resolve({ rows: [], rowCount: 1 });
  });

  const pool = { connect: jest.fn().mockResolvedValue(client) };
  const resolveDeployment = jest.fn().mockResolvedValue({ department_id: null, division_id: null, sub_unit_id: null });
  const identityService = {
    createEmployeeUser: jest.fn(async (tx, args) => {
      if (identityError) throw identityError;
      await tx.query('INSERT INTO users', [args.emp_id, args.password, args.role]);
    }),
  };
  const leaveBalanceService = {
    initializeEmployeeBalances: jest.fn((tx, empId, balances) => tx.query('INSERT INTO leave_balances', [empId, balances])),
  };
  const documentFolderService = {
    initializeEmployeeFolders: jest.fn((tx, empId) => tx.query('INSERT INTO employee_document_folders', [empId])),
    prepareEmployeeStorage: jest.fn().mockResolvedValue(4),
  };
  const outboxService = {
    enqueue: jest.fn((tx, event) => {
      if (outboxError) throw outboxError;
      return tx.query('INSERT INTO domain_outbox', [event.event_id, event.event_type, event.payload]);
    }),
  };
  const issueEmailVerification = jest.fn().mockResolvedValue(undefined);
  const complianceService = { initialize: jest.fn(async () => { if (complianceError) throw complianceError; }) };
  const service = createEmployeeProvisioningService({
    pool,
    resolveDeployment,
    identityService,
    leaveBalanceService,
    documentFolderService,
    complianceService,
    outboxService,
    createEmployeeCreatedEvent,
    issueEmailVerification,
  });

  return { client, pool, resolveDeployment, identityService, leaveBalanceService, documentFolderService, complianceService, outboxService, issueEmailVerification, service };
}

function basicInput(overrides = {}) {
  return {
    emp_id: 'EMP-001',
    biometric_id: 1001,
    first_name: 'Ada',
    last_name: 'Lovelace',
    email: 'ada@example.test',
    department: 'Research',
    position: 'Analyst',
    status: 'Active',
    date_hired: '2026-10-01',
    salary: 12000,
    role: 'Regular Employee',
    password: 'temporary-pass',
    pds: { mobile_no: '09170000000' },
    step: 2,
    ...overrides,
  };
}

describe('employee provisioning service', () => {
  test('rejects an unlisted unseated title before creating employee or account records', async () => {
    const fixture = makeFixture({ titleRows: [] });
    await expect(fixture.service.create(basicInput({ position: 'Unlisted' }))).rejects.toMatchObject({ status: 400 });
    expect(fixture.client.query).toHaveBeenCalledWith('ROLLBACK');
    expect(fixture.identityService.createEmployeeUser).not.toHaveBeenCalled();
  });
  test('refuses to replace an unmapped plantilla appointment status with a submitted employment type', async () => {
    const fixture = makeFixture({
      seatRows: [{ id: 7, is_active: true, occupancy_status: 'VACANT',
        salary_grade: 24, appointment_status: 'CO-TERMINUS', position_title: 'BOARD SECRETARY V *',
        plantilla_department_id: 2, plantilla_division_id: 3 }],
      gradeRows: [{ id: 24 }],
    });
    await expect(fixture.service.create(basicInput({ plantilla_id: 7, employee_type: 'Permanent' })))
      .rejects.toMatchObject({ status: 400, message: 'Plantilla appointment status has no configured employment type.' });
    expect(fixture.client.query).toHaveBeenCalledWith('ROLLBACK');
    expect(fixture.client.query.mock.calls.some(([sql]) => /INSERT INTO employees/.test(sql))).toBe(false);
  });
  test.each([undefined, 'csv_import', 'pds_xlsx_import'])('starts onboarding reminders for source %s inside the account transaction', async source => {
    const fixture = makeFixture();
    await fixture.service.create(basicInput({ creation_source: source }), [], 'HR-ACTOR');
    expect(fixture.complianceService.initialize).toHaveBeenCalledWith(
      fixture.client, 'EMP-001', source || 'manual', 'HR-ACTOR'
    );
    expect(fixture.complianceService.initialize.mock.invocationCallOrder[0])
      .toBeLessThan(fixture.outboxService.enqueue.mock.invocationCallOrder[0]);
  });

  test.each([null, 'legacy', 'CSV', 'arbitrary'])('rejects invalid import origin %s before provisioning', async source => {
    const fixture = makeFixture();
    await expect(fixture.service.create(basicInput({ creation_source: source }))).rejects.toMatchObject({ status: 400 });
    expect(fixture.pool.connect).not.toHaveBeenCalled();
  });

  test('rolls back the account if its persistent reminder cannot be created', async () => {
    const fixture = makeFixture({ complianceError: new Error('deadline write failed') });
    await expect(fixture.service.create(basicInput())).rejects.toThrow('deadline write failed');
    expect(fixture.client.query).toHaveBeenCalledWith('ROLLBACK');
    expect(fixture.client.query).not.toHaveBeenCalledWith('COMMIT');
    expect(fixture.issueEmailVerification).not.toHaveBeenCalled();
  });

  test('creates employee and collaborators in one transaction, then requests verification email', async () => {
    const fixture = makeFixture();

    const result = await fixture.service.create(basicInput(), [{ field: 'pds.mobile_no', reason: 'normalized' }]);

    expect(result).toEqual({
      message: 'Employee created successfully.',
      emp_id: 'EMP-001',
      pds_warnings: [{ field: 'pds.mobile_no', reason: 'normalized' }],
    });
    expect(fixture.client.query.mock.calls[0][0]).toBe('BEGIN');
    const employeeInsert = fixture.client.query.mock.calls.find(([sql]) => /INSERT INTO employees/.test(sql));
    expect(employeeInsert[1]).toEqual([
      'EMP-001', 1001, 'Ada', 'Lovelace', 'ada@example.test', 'Research', 'Analyst', 'Active',
      '2026-10-01', 12000, JSON.stringify({ mobile_no: '09170000000' }), null, 2, null, 'Permanent',
      null, null, null, null, null, null,
    ]);
    expect(fixture.identityService.createEmployeeUser).toHaveBeenCalledWith(
      fixture.client,
      { emp_id: 'EMP-001', password: 'temporary-pass', role: 'Regular Employee' }
    );
    expect(fixture.leaveBalanceService.initializeEmployeeBalances).toHaveBeenCalledWith(
      fixture.client, 'EMP-001', undefined
    );
    const eventCall = fixture.outboxService.enqueue.mock.calls[0];
    expect(eventCall[0]).toBe(fixture.client);
    expect(eventCall[1]).toMatchObject({
      event_type: 'core_hr.employee.created',
      event_version: 1,
      aggregate_type: 'employee',
      aggregate_id: 'EMP-001',
      payload: {
        emp_id: 'EMP-001',
        status: 'Active',
        date_hired: '2026-10-01',
        employee_type: 'Permanent',
        position_title: 'Analyst',
      },
    });
    expect(eventCall[1].payload.email).toBeUndefined();
    const outboxQueryIndex = fixture.client.query.mock.calls.findIndex(([sql]) => sql === 'INSERT INTO domain_outbox');
    const commitQueryIndex = fixture.client.query.mock.calls.findIndex(([sql]) => sql === 'COMMIT');
    expect(outboxQueryIndex).toBeGreaterThan(-1);
    expect(outboxQueryIndex).toBeLessThan(commitQueryIndex);
    expect(commitQueryIndex).toBeGreaterThan(-1);
    expect(fixture.issueEmailVerification).toHaveBeenCalledWith('EMP-001', 'ada@example.test', 'Ada', { reuseExisting: true });
    expect(fixture.client.release.mock.invocationCallOrder[0]).toBeLessThan(fixture.issueEmailVerification.mock.invocationCallOrder[0]);
    expect(fixture.client.release).toHaveBeenCalledTimes(1);
  });

  test('assigns a non-plantilla employee salary from the reviewed grade and step', async () => {
    const fixture = makeFixture({ gradeRows: [{ id: 912 }] });

    await fixture.service.create(basicInput({ biometric_id: 1002, grade: 12, step: 3 }));

    expect(fixture.client.query.mock.calls.find(([sql]) => /SELECT id FROM salary_grades WHERE grade/.test(sql))[1])
      .toEqual([12, 3]);
    const employeeInsert = fixture.client.query.mock.calls.find(([sql]) => /INSERT INTO employees/.test(sql));
    expect(employeeInsert[1][1]).toBe(1002);
    expect(employeeInsert[1].slice(12, 14)).toEqual([3, 912]);
  });

  test('rejects an invalid reviewed SG 33 step before employee insertion', async () => {
    const fixture = makeFixture();

    await expect(fixture.service.create(basicInput({ grade: 33, step: 3 })))
      .rejects.toMatchObject({ status: 400, message: 'Invalid step for Salary Grade 33: must be 1-2 (provided: 3).' });

    expect(fixture.client.query.mock.calls.some(([sql]) => /INSERT INTO employees/.test(sql))).toBe(false);
    expect(fixture.client.query.mock.calls.some(([sql]) => sql === 'ROLLBACK')).toBe(true);
  });

  test('links the imported PDS JSON record to the employee in the same transaction', async () => {
    const fixture = makeFixture();
    const result = await fixture.service.create(basicInput({ creation_source: 'pds_xlsx_import', pds_record_id: '42' }));
    const linkCall = fixture.client.query.mock.calls.find(([sql]) => /UPDATE pds_records/.test(sql));
    const commitIndex = fixture.client.query.mock.calls.findIndex(([sql]) => sql === 'COMMIT');
    const linkIndex = fixture.client.query.mock.calls.findIndex(([sql]) => /UPDATE pds_records/.test(sql));

    expect(linkCall[1]).toEqual(['EMP-001', '42']);
    expect(linkIndex).toBeGreaterThan(-1);
    expect(linkIndex).toBeLessThan(commitIndex);
    expect(result).toMatchObject({ emp_id: 'EMP-001', pds_record_id: '42' });
  });

  test('rolls back employee creation when the PDS record is already linked elsewhere', async () => {
    const fixture = makeFixture({ pdsRecordRows: [] });
    await expect(fixture.service.create(basicInput({ creation_source: 'pds_xlsx_import', pds_record_id: '42' })))
      .rejects.toMatchObject({ status: 409 });
    expect(fixture.client.query).toHaveBeenCalledWith('ROLLBACK');
    expect(fixture.client.query).not.toHaveBeenCalledWith('COMMIT');
  });

  test('does not allow manual employee creation to claim an imported PDS record', async () => {
    const fixture = makeFixture();
    await expect(fixture.service.create(basicInput({ pds_record_id: '42' })))
      .rejects.toMatchObject({ status: 400 });
    expect(fixture.pool.connect).not.toHaveBeenCalled();
  });

  test('creates the 201-file subfolders inside the transaction and prepares storage after commit', async () => {
    const fixture = makeFixture();

    await fixture.service.create(basicInput());

    expect(fixture.documentFolderService.initializeEmployeeFolders).toHaveBeenCalledWith(fixture.client, 'EMP-001');
    const folderIndex = fixture.client.query.mock.calls.findIndex(([sql]) => sql === 'INSERT INTO employee_document_folders');
    const commitIndex = fixture.client.query.mock.calls.findIndex(([sql]) => sql === 'COMMIT');
    expect(folderIndex).toBeGreaterThan(-1);
    expect(folderIndex).toBeLessThan(commitIndex);
    expect(fixture.documentFolderService.prepareEmployeeStorage).toHaveBeenCalledWith('EMP-001');
  });

  test('a storage preparation failure does not fail employee creation', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const fixture = makeFixture();
    fixture.documentFolderService.prepareEmployeeStorage.mockRejectedValue(new Error('disk unavailable'));

    await expect(fixture.service.create(basicInput())).resolves.toMatchObject({ emp_id: 'EMP-001' });

    console.error.mockRestore();
  });

  test('a folder creation failure rolls back the whole employee creation', async () => {
    const fixture = makeFixture();
    fixture.documentFolderService.initializeEmployeeFolders.mockRejectedValue(Object.assign(new Error('boom'), { status: 500 }));

    await expect(fixture.service.create(basicInput())).rejects.toThrow('boom');

    expect(fixture.client.query).toHaveBeenCalledWith('ROLLBACK');
    expect(fixture.outboxService.enqueue).not.toHaveBeenCalled();
  });

  test('rejects duplicate email and rolls back before any module side effects', async () => {
    const fixture = makeFixture({ emailRows: [{ emp_id: 'EMP-OLD' }] });

    await expect(fixture.service.create(basicInput()))
      .rejects.toMatchObject({ status: 400, message: 'Email already exists. Please use a different email address.' });

    expect(fixture.client.query).toHaveBeenCalledWith('ROLLBACK');
    expect(fixture.identityService.createEmployeeUser).not.toHaveBeenCalled();
    expect(fixture.leaveBalanceService.initializeEmployeeBalances).not.toHaveBeenCalled();
    expect(fixture.issueEmailVerification).not.toHaveBeenCalled();
  });

  test('rejects invalid step and rolls back the transaction', async () => {
    const fixture = makeFixture();

    await expect(fixture.service.create(basicInput({ step: 0 })))
      .rejects.toMatchObject({ status: 400, message: 'Step must be an integer between 1 and 8.' });

    expect(fixture.client.query).toHaveBeenCalledWith('ROLLBACK');
    expect(fixture.client.query.mock.calls.some(([sql]) => /INSERT INTO employees/.test(sql))).toBe(false);
  });

  test('claims a vacant plantilla seat and copies its official assignment into the employee', async () => {
    const fixture = makeFixture({
      seatRows: [{
        id: 44, is_active: true, occupancy_status: 'VACANT', item_number: '10-001',
        plantilla_department_id: 3, plantilla_division_id: 8, plantilla_sub_unit_id: 12,
        salary_grade: 10, position_title: 'Senior Analyst', appointment_status: 'Permanent',
      }],
      gradeRows: [{ id: 910 }],
      employmentTypeRows: [{ name: 'Permanent' }],
      departmentRows: [{ name: 'Research' }],
    });
    fixture.resolveDeployment.mockResolvedValue({ department_id: null, division_id: null, sub_unit_id: null });

    await fixture.service.create(basicInput({ plantilla_id: 44, deployed_department_id: 3 }));

    expect(fixture.resolveDeployment).toHaveBeenCalledWith({
      deployed_department_id: 3,
      deployed_division_id: undefined,
      deployed_sub_unit_id: undefined,
    }, fixture.client);
    expect(fixture.client.query.mock.calls.some(([sql]) => /FOR UPDATE/.test(sql))).toBe(true);
    const employeeInsert = fixture.client.query.mock.calls.find(([sql]) => /INSERT INTO employees/.test(sql));
    expect(employeeInsert[1].slice(5, 8)).toEqual(['Research', 'Senior Analyst', 'Active']);
    expect(employeeInsert[1].slice(13, 18)).toEqual([910, 'Permanent', 44, 3, 8]);
    expect(employeeInsert[1].slice(18)).toEqual([3, 8, 12]);
    expect(fixture.client.query.mock.calls.some(([sql]) => /occupancy_status = 'FILLED'/.test(sql))).toBe(true);
    expect(fixture.client.query.mock.calls.some(([sql]) => sql === 'COMMIT')).toBe(true);
  });

  test('rolls back employee provisioning if identity creation fails', async () => {
    const fixture = makeFixture({ identityError: new Error('identity writer failed') });

    await expect(fixture.service.create(basicInput()))
      .rejects.toMatchObject({ status: 500, log: true });

    expect(fixture.client.query.mock.calls.some(([sql]) => /INSERT INTO employees/.test(sql))).toBe(true);
    expect(fixture.client.query).toHaveBeenCalledWith('ROLLBACK');
    expect(fixture.client.query.mock.calls.some(([sql]) => sql === 'COMMIT')).toBe(false);
    expect(fixture.leaveBalanceService.initializeEmployeeBalances).not.toHaveBeenCalled();
    expect(fixture.outboxService.enqueue).not.toHaveBeenCalled();
    expect(fixture.issueEmailVerification).not.toHaveBeenCalled();
  });

  test('rolls back employee and collaborator writes when outbox persistence fails', async () => {
    const fixture = makeFixture({ outboxError: new Error('outbox insert failed') });

    await expect(fixture.service.create(basicInput()))
      .rejects.toMatchObject({ status: 500, log: true });

    expect(fixture.identityService.createEmployeeUser).toHaveBeenCalled();
    expect(fixture.leaveBalanceService.initializeEmployeeBalances).toHaveBeenCalled();
    expect(fixture.outboxService.enqueue).toHaveBeenCalled();
    expect(fixture.client.query.mock.calls.some(([sql]) => sql === 'ROLLBACK')).toBe(true);
    expect(fixture.client.query.mock.calls.some(([sql]) => sql === 'COMMIT')).toBe(false);
    expect(fixture.issueEmailVerification).not.toHaveBeenCalled();
  });

  test('email verification failure after commit does not undo the employee', async () => {
    const fixture = makeFixture();
    const logError = jest.spyOn(console, 'error').mockImplementation(() => {});
    fixture.issueEmailVerification.mockRejectedValue(new Error('email unavailable'));

    await expect(fixture.service.create(basicInput())).resolves.toMatchObject({ emp_id: 'EMP-001' });

    expect(fixture.client.query.mock.calls.some(([sql]) => sql === 'COMMIT')).toBe(true);
    expect(fixture.client.query.mock.calls.some(([sql]) => sql === 'ROLLBACK')).toBe(false);
    logError.mockRestore();
  });

  test('maps database constraint failures to an appropriate HTTP status', async () => {
    const fixture = makeFixture();
    fixture.client.query.mockImplementation((sql) => {
      if (sql === 'BEGIN') return Promise.resolve({ rows: [], rowCount: 1 });
      if (/SELECT emp_id FROM employees WHERE LOWER/.test(sql)) return Promise.resolve({ rows: [] });
      if (/SELECT DISTINCT position_title/.test(sql)) return Promise.resolve({ rows: [{ position_title: 'Analyst' }] });
      if (/INSERT INTO employees/.test(sql)) return Promise.reject(Object.assign(new Error('duplicate id'), { code: '23505' }));
      return Promise.resolve({ rows: [], rowCount: 1 });
    });

    await expect(fixture.service.create(basicInput()))
      .rejects.toMatchObject({ status: 409, log: true });
    expect(fixture.client.query).toHaveBeenCalledWith('ROLLBACK');
  });
});
