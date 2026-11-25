const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');
const { alignPositionTitles } = require('./seed-align-position-titles');
const { createPositionService } = require('./modules/core-hr/position-service');
const { createEmployeeUpdateService } = require('./modules/core-hr/employee-update-service');

async function check() {
  const client = new Client({ connectionString: process.env.MIGRATION_TEST_DATABASE_URL });
  await client.connect();
  const previous = process.env.CONFIRM_DUMMY_POSITION_TITLES;
  try {
    assert.match((await client.query('SELECT current_database() AS name')).rows[0].name, /^position_title_test_[a-f0-9]+$/);
    assert.equal((await client.query('SELECT count(*)::int AS n FROM employees')).rows[0].n, 0);
    for (const name of ['add-org-structure.sql', 'align-plantilla-reference.sql', 'seed-official-plantilla.sql', 'enforce-org-integrity.sql']) {
      await client.query('BEGIN');
      try {
        await client.query(fs.readFileSync(path.join(__dirname, 'migrations', name), 'utf8'));
        await client.query('COMMIT');
      } catch (error) { await client.query('ROLLBACK'); throw error; }
    }
    await client.query(`
      INSERT INTO salary_grades(grade,step,monthly_salary) VALUES (24,2,12345);
      INSERT INTO positions(title,salary_grade_id)
        SELECT title,g.id FROM (VALUES ('System Administrator'),('Accountant I')) t(title)
        JOIN salary_grades g ON g.grade=24 AND g.step=2;
      INSERT INTO employees(emp_id,first_name,last_name,email,position,position_id,salary_grade_id,step,employee_type,status)
        SELECT 'TITLE-1','Synthetic','One','one@example.invalid','System Administrator',p.id,p.salary_grade_id,2,'Permanent','Active'
        FROM positions p WHERE title='System Administrator';
      INSERT INTO employees(emp_id,first_name,last_name,email,position,step,employee_type,status)
        VALUES ('TITLE-2','Synthetic','Two','two@example.invalid','Unapproved',1,'Permanent','Active');
      CREATE TABLE title_test_related (role text);
      INSERT INTO title_test_related VALUES ('Super Administrator');
    `);
    delete process.env.CONFIRM_DUMMY_POSITION_TITLES;
    await assert.rejects(alignPositionTitles(client), /confirmation is required/);
    process.env.CONFIRM_DUMMY_POSITION_TITLES = 'fictional-data-only';
    await assert.rejects(alignPositionTitles(client), /unmapped employee title/);
    assert.equal((await client.query("SELECT position FROM employees WHERE emp_id='TITLE-1'")).rows[0].position, 'System Administrator');
    await client.query("UPDATE employees SET position='Test' WHERE emp_id='TITLE-2'");
    assert.deepEqual(await alignPositionTitles(client), {
      employees: 2, seatedEmployees: 0, renamedEmployees: 2, detachedLegacyLinks: 1, deactivatedLegacyPositions: 1,
    });
    const employee = (await client.query("SELECT position,position_id,e.step,g.grade,g.monthly_salary FROM employees e JOIN salary_grades g ON g.id=e.salary_grade_id WHERE emp_id='TITLE-1'")).rows[0];
    assert.deepEqual(employee, { position: 'EXECUTIVE ASSISTANT V *', position_id: null, step: 2, grade: 24, monthly_salary: '12345.00' });
    assert.equal((await client.query('SELECT count(*)::int AS n FROM positions')).rows[0].n, 2);
    assert.equal((await client.query('SELECT role FROM title_test_related')).rows[0].role, 'Super Administrator');
    const positions = await createPositionService(client).list();
    assert.deepEqual(positions.map(p => p.title), ['ACCOUNTANT I']);
    assert.equal((await alignPositionTitles(client)).renamedEmployees, 0);
    const noOp = async () => {};
    const update = createEmployeeUpdateService({
      pool: { connect: async () => ({ query: client.query.bind(client), release: () => {} }) },
      resolveDeployment: noOp, identityService: { updateEmployeeRole: noOp },
      leaveBalanceService: { updateEmployeeBalances: noOp }, issueEmailVerification: noOp,
    });
    await update.update('TITLE-1', { position: 'Legal Assistant I', position_id: null, grade: 24, step: 2 }, 'TEST-HR', true);
    const edited = (await client.query("SELECT position,position_id,step,salary_grade_id FROM employees WHERE emp_id='TITLE-1'")).rows[0];
    assert.equal(edited.position, 'LEGAL ASSISTANT I');
    assert.equal(edited.position_id, null);
    assert.equal(edited.step, 2);
    assert.equal((await client.query('SELECT grade FROM salary_grades WHERE id=$1', [edited.salary_grade_id])).rows[0].grade, 24);
    await assert.rejects(update.update('TITLE-1', { position: 'Unlisted' }, 'TEST-HR', true),
      /Select a position title from the active plantilla/);
    console.log('Position-title integration passed: approved mapping, rollback, preserved salary/steps/roles, detached legacy links, retained records, canonical API titles and repeat application.');
  } finally {
    if (previous === undefined) delete process.env.CONFIRM_DUMMY_POSITION_TITLES;
    else process.env.CONFIRM_DUMMY_POSITION_TITLES = previous;
    await client.end();
  }
}

if (typeof test === 'function') {
  const integration = process.env.MIGRATION_TEST_DATABASE_URL ? test : test.skip;
  integration('reassigns approved dummy titles without changing salary or seating', check);
} else {
  check().catch(error => { console.error(error.message); process.exitCode = 1; });
}
