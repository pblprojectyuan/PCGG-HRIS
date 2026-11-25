const assert = require('node:assert/strict');
const fs = require('node:fs');
const { Pool } = require('pg');
const { alignReference, readReference, verifyReference } = require('./seed-align-plantilla-reference');
const { createEmployeeProvisioningService } = require('./modules/core-hr/employee-provisioning-service');
const { resolveDeployment } = require('./modules/core-hr/deployment-service');

async function check() {
  const text = fs.readFileSync(process.env.PLANTILLA_REFERENCE_FILE, 'utf8');
  const pool = new Pool({ connectionString: process.env.MIGRATION_TEST_DATABASE_URL });
  const client = await pool.connect();
  const previous = process.env.CONFIRM_DUMMY_PLANTILLA_ALIGNMENT;
  try {
    assert.match((await client.query('SELECT current_database() AS name')).rows[0].name, /^plantilla_ref_test_[a-f0-9]+$/);
    assert.equal((await client.query('SELECT count(*)::int AS n FROM employees')).rows[0].n, 0);
    delete process.env.CONFIRM_DUMMY_PLANTILLA_ALIGNMENT;
    await assert.rejects(alignReference(client, text), /confirmation is required/);
    process.env.CONFIRM_DUMMY_PLANTILLA_ALIGNMENT = 'fictional-data-only';
    await assert.rejects(alignReference(client, text.replace('BOARD SECRETARY V \\*', 'INVALID TITLE')), /Reference mismatch/);
    assert.equal((await client.query('SELECT count(*)::int AS n FROM plantilla_positions')).rows[0].n, 0);
    await client.query(`
      INSERT INTO employment_types(code,name) VALUES ('PERMANENT','Permanent'),('COTERMINUS','Co-Terminus'),
        ('CASUAL','Casual'),('CONTRACTUAL','Contractual');
      INSERT INTO salary_grades(grade,step,monthly_salary)
        SELECT grade,step,40000 FROM (VALUES (11),(24),(33)) g(grade) CROSS JOIN (VALUES (1),(2)) s(step);
    `);
    assert.equal((await alignReference(client, text)).seatedEmployees, 0);
    assert.equal((await client.query("SELECT name FROM divisions WHERE code = 'SAG-SPD'")).rows[0].name,
      'Special Projects Division');
    const noOp = async () => {};
    const service = createEmployeeProvisioningService({
      pool, resolveDeployment,
      identityService: { createEmployeeUser: noOp },
      leaveBalanceService: { initializeEmployeeBalances: noOp },
      documentFolderService: { initializeEmployeeFolders: noOp, prepareEmployeeStorage: noOp },
      complianceService: { initialize: noOp },
      outboxService: { enqueue: noOp },
      createEmployeeCreatedEvent: value => value,
      issueEmailVerification: noOp,
    });
    const base = { first_name: 'Synthetic', last_name: 'Test', date_hired: '2026-01-01', position: 'ACCOUNTANT I',
      employee_type: 'Permanent', grade: 11, step: 2 };
    await service.create({ ...base, emp_id: 'TEST-OPTIONAL', email: 'optional@example.invalid' });
    await assert.rejects(service.create({ ...base, emp_id: 'TEST-UNLISTED', email: 'unlisted@example.invalid', position: 'Unlisted title' }),
      /Select a position title from the active plantilla/);
    const seat = (await client.query("SELECT * FROM plantilla_positions WHERE item_code = 'L1-OTC03'")).rows[0];
    await service.create({ ...base, emp_id: 'TEST-SEATED', email: 'seated@example.invalid', plantilla_id: seat.id });
    const seated = (await client.query("SELECT * FROM employees WHERE emp_id = 'TEST-SEATED'")).rows[0];
    assert.equal(seated.deployed_department_id, seat.plantilla_department_id);
    assert.equal(seated.deployed_division_id, seat.plantilla_division_id);
    assert.equal(seated.deployed_sub_unit_id, seat.plantilla_sub_unit_id);
    assert.equal(seated.position, seat.position_title);
    assert.equal(seated.employee_type, 'Co-Terminus');
    await assert.rejects(service.create({ ...base, emp_id: 'TEST-INVALID', email: 'invalid@example.invalid', grade: 33, step: 8 }),
      /Invalid step for Salary Grade 33/);
    await client.query("UPDATE plantilla_positions SET position_title = 'Synthetic changed title' WHERE id = $1", [seat.id]);
    assert.equal((await client.query("SELECT position FROM employees WHERE emp_id = 'TEST-SEATED'")).rows[0].position,
      'Synthetic changed title');
    const oldPolicy = (await client.query(`
      INSERT INTO divisions(department_id,name,code)
        SELECT id,'Policies and Plans Division','FAD-PPD' FROM departments
        WHERE name = 'Finance and Administration Department' RETURNING *
    `)).rows[0];
    const policySeat = (await client.query(`
      UPDATE plantilla_positions SET plantilla_department_id = $1, plantilla_division_id = $2
      WHERE item_code = 'RDD-L7D01' RETURNING *
    `, [oldPolicy.department_id, oldPolicy.id])).rows[0];
    await service.create({ ...base, emp_id: 'TEST-POLICY', email: 'policy@example.invalid', plantilla_id: policySeat.id });
    const result = await alignReference(client, text);
    assert.deepEqual(result, { referenceItems: 212, employees: 3, seatedEmployees: 2, departments: 6, divisions: 27, sub_units: 3 });
    assert.deepEqual(await alignReference(client, text), result);
    const policyEmployee = (await client.query("SELECT * FROM employees WHERE emp_id = 'TEST-POLICY'")).rows[0];
    const department = (await client.query("SELECT id FROM departments WHERE name = 'Research and Development Department'")).rows[0];
    assert.equal(policyEmployee.deployed_department_id, department.id);
    assert.equal(policyEmployee.official_department_id, department.id);
    assert.equal((await client.query("SELECT plantilla_id FROM employees WHERE emp_id = 'TEST-OPTIONAL'")).rows[0].plantilla_id, null);
    await verifyReference(client, readReference(text));
    console.log('Plantilla integration passed: all 212 source rows, duplicate numbers, optional seating, inheritance, SG 33 bounds, reparenting, rollback and repeat application.');
  } finally {
    if (previous === undefined) delete process.env.CONFIRM_DUMMY_PLANTILLA_ALIGNMENT;
    else process.env.CONFIRM_DUMMY_PLANTILLA_ALIGNMENT = previous;
    client.release();
    await pool.end();
  }
}

if (typeof test === 'function') {
  test('matches the department-list division name to the plantilla mother unit', async () => {
    const reference = Array.from({ length: 212 }, (_, i) => ({
      code: `TEST-${i}`, number: `ITEM-${i}`, title: 'Synthetic Position',
      motherUnit: 'AMD - SEQUESTERED ASSETS - SPECIAL PROJECTS & INVESTIGATION DIVISION',
      status: 'PERMANENT', grade: 10,
    }));
    const items = reference.map(item => ({
      item_code: item.code, item_number: item.number, position_title: item.title,
      appointment_status: item.status, salary_grade: item.grade,
      department_name: 'Sequestered Assets Group', division_name: 'Special Projects Division',
      sub_unit_desc: null, is_active: true, archived_at: null,
    }));
    const client = {
      query: jest.fn().mockResolvedValueOnce({ rows: items })
        .mockResolvedValueOnce({ rows: [{ count: 0 }] }),
    };
    await expect(verifyReference(client, reference)).resolves.toHaveLength(212);
  });

  const integration = process.env.MIGRATION_TEST_DATABASE_URL && process.env.PLANTILLA_REFERENCE_FILE ? test : test.skip;
  integration('aligns the complete source while preserving optional employee assignment', check);
} else {
  check().catch(error => { console.error(error.message); process.exitCode = 1; });
}
