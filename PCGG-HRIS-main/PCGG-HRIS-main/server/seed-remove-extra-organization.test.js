const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
const { removeExtraOrganization } = require('./seed-remove-extra-organization');

async function check() {
  const client = new Client({ connectionString: process.env.MIGRATION_TEST_DATABASE_URL });
  await client.connect();
  const previous = process.env.CONFIRM_DUMMY_ORGANIZATION_REMOVAL;
  try {
    assert.match((await client.query('SELECT current_database() AS name')).rows[0].name, /^org_remove_test_[a-f0-9]+$/);
    await client.query('CREATE TABLE employees (emp_id text PRIMARY KEY, department text)');
    const startup = ['add-departments-table.sql', 'add-org-structure.sql'].map(name =>
      fs.readFileSync(path.join(__dirname, 'migrations', name), 'utf8'));
    for (const sql of startup) await client.query(sql);
    await client.query(`
      DELETE FROM sub_units;
      INSERT INTO departments (code,name) VALUES ('IT','IT');
      INSERT INTO divisions(department_id,name) SELECT id,'Extra division' FROM departments WHERE code='IT';
      INSERT INTO sub_units(department_id,division_id,name,description)
        SELECT department_id,id,'Sub Unit 1','Test office' FROM divisions WHERE code='EXO-OC';
      INSERT INTO plantilla_positions(item_number,position_title,salary_grade,plantilla_department_id,plantilla_division_id,plantilla_sub_unit_id)
        SELECT 'TEST-ITEM','Test title',10,department_id,division_id,id FROM sub_units;
      INSERT INTO employees(emp_id,department,plantilla_id,official_department_id,official_division_id,
        deployed_department_id,deployed_division_id,deployed_sub_unit_id)
        SELECT 'TEST-EMP','Executive Offices',p.id,p.plantilla_department_id,p.plantilla_division_id,
          p.plantilla_department_id,p.plantilla_division_id,s.id
        FROM plantilla_positions p JOIN sub_units s ON s.id=p.plantilla_sub_unit_id;
    `);
    delete process.env.CONFIRM_DUMMY_ORGANIZATION_REMOVAL;
    await assert.rejects(removeExtraOrganization(client), /confirmation is required/);
    process.env.CONFIRM_DUMMY_ORGANIZATION_REMOVAL = 'fictional-data-only';
    await client.query("INSERT INTO departments(code,name) VALUES ('UNK','Unknown')");
    await assert.rejects(removeExtraOrganization(client), /Unknown extra department/);
    await client.query("DELETE FROM departments WHERE code='UNK'");
    await client.query("UPDATE employees SET department='IT',deployed_department_id=(SELECT id FROM departments WHERE code='IT') WHERE emp_id='TEST-EMP'");
    await assert.rejects(removeExtraOrganization(client), /Reassign employee/);
    assert.equal((await client.query('SELECT count(*)::int AS n FROM sub_units')).rows[0].n, 1);
    await client.query(`UPDATE employees SET department='Executive Offices',
      deployed_department_id=official_department_id WHERE emp_id='TEST-EMP'`);
    const before = (await client.query("SELECT to_jsonb(e)-'deployed_sub_unit_id' AS state FROM employees e")).rows[0].state;
    const item = (await client.query("SELECT to_jsonb(p)-'plantilla_sub_unit_id' AS state FROM plantilla_positions p")).rows[0].state;
    await client.query(`
      CREATE FUNCTION corrupt_test_item() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN NEW.position_title := 'Unexpected change'; RETURN NEW; END $$;
      CREATE TRIGGER corrupt_test_item BEFORE UPDATE ON plantilla_positions FOR EACH ROW EXECUTE FUNCTION corrupt_test_item();
    `);
    await assert.rejects(removeExtraOrganization(client), /changed beyond approved/);
    assert.equal((await client.query('SELECT count(*)::int AS n FROM sub_units')).rows[0].n, 1);
    await client.query('DROP TRIGGER corrupt_test_item ON plantilla_positions');
    assert.deepEqual(await removeExtraOrganization(client), {
      removedDepartments: 1, removedDivisions: 1, removedSubUnits: 1,
      reassignedItems: 1, reassignedEmployees: 1, departments: 6, divisions: 27, sub_units: 0,
    });
    assert.deepEqual((await client.query("SELECT to_jsonb(e)-'deployed_sub_unit_id' AS state FROM employees e")).rows[0].state, before);
    assert.deepEqual((await client.query("SELECT to_jsonb(p)-'plantilla_sub_unit_id' AS state FROM plantilla_positions p")).rows[0].state, item);
    assert.equal((await client.query('SELECT deployed_sub_unit_id FROM employees')).rows[0].deployed_sub_unit_id, null);
    assert.equal((await client.query('SELECT plantilla_sub_unit_id FROM plantilla_positions')).rows[0].plantilla_sub_unit_id, null);
    const repeat = await removeExtraOrganization(client);
    assert.equal(repeat.removedDepartments + repeat.removedDivisions + repeat.removedSubUnits, 0);
    for (const sql of startup) await client.query(sql);
    await assert.rejects(removeExtraOrganization(client), /reference requires these mother units/);
    assert.equal((await client.query('SELECT count(*)::int AS n FROM sub_units')).rows[0].n, 3);
    console.log('Legacy dummy cleanup passed: rollback, preserved seats, repeat run and protection of authoritative mother units.');
  } finally {
    if (previous === undefined) delete process.env.CONFIRM_DUMMY_ORGANIZATION_REMOVAL;
    else process.env.CONFIRM_DUMMY_ORGANIZATION_REMOVAL = previous;
    await client.end();
  }
}

if (typeof test === 'function') {
  const integration = process.env.MIGRATION_TEST_DATABASE_URL ? test : test.skip;
  integration('guarded dummy organization removal and startup persistence', check);
} else {
  check().catch(error => { console.error(error.message); process.exitCode = 1; });
}
