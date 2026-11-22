const assert = require('node:assert/strict');
const fs = require('fs');
const { Client } = require('pg');

async function check() {
  const client = new Client({ connectionString: process.env.MIGRATION_TEST_DATABASE_URL });
  await client.connect();
  try {
    const name = (await client.query('SELECT current_database() AS name')).rows[0].name;
    assert.match(name, /^org_reconcile_test_[a-f0-9]+$/);
    const migration = fs.readFileSync(`${__dirname}/reconcile-dummy-organization.sql`, 'utf8');
    await client.query(`
      CREATE TABLE departments (id integer PRIMARY KEY, name text, is_active boolean DEFAULT true, archived_at timestamptz, archived_by text);
      CREATE TABLE divisions (id integer PRIMARY KEY, department_id integer REFERENCES departments(id), name text, is_active boolean DEFAULT true, archived_at timestamptz, archived_by text);
      CREATE TABLE sub_units (id integer PRIMARY KEY, is_active boolean DEFAULT true);
      CREATE TABLE employees (emp_id text PRIMARY KEY, department text, plantilla_id integer, deployed_department_id integer REFERENCES departments(id),
        deployed_division_id integer REFERENCES divisions(id), deployed_sub_unit_id integer REFERENCES sub_units(id), official_department_id integer, official_division_id integer);
      CREATE TABLE plantilla_positions (plantilla_department_id integer, plantilla_division_id integer, plantilla_sub_unit_id integer, archived_at timestamptz);
      INSERT INTO departments (id,name) VALUES
        (1,'Finance and Administration Department'),(2,'Executive Offices'),(3,'Legal Department'),
        (4,'Research and Development Department'),(5,'Sequestered Assets Group'),(6,'Surrendered Assets Group'),(7,'IT'),(8,'Finance');
      INSERT INTO divisions(id,department_id,name) VALUES
        (1,1,'Administrative Services Division'),(2,1,'Accounting Division'),(3,1,'Human Resource Development Division'),
        (4,2,'Office of the Chairperson'),(5,3,'Legal Services Division'),(6,4,'Management Information Services Division'),(7,7,'Extra division');
      INSERT INTO sub_units(id) VALUES(1);
      INSERT INTO employees(emp_id,department,deployed_department_id,deployed_sub_unit_id) VALUES
        ('TEST-IT','IT',7,1),('TEST-FIN','Finance',8,NULL),('TEST-ADMIN','Administrative',NULL,NULL);
    `);
    await client.query('BEGIN');
    await client.query(migration);
    const state = (await client.query('SELECT * FROM employees ORDER BY emp_id')).rows;
    assert.equal(state.length, 3);
    assert.equal(state.find(e => e.emp_id === 'TEST-IT').deployed_division_id, 6);
    assert.equal(state.find(e => e.emp_id === 'TEST-FIN').deployed_division_id, 2);
    assert.equal(state.find(e => e.emp_id === 'TEST-ADMIN').deployed_division_id, 1);
    assert.ok(state.every(e => e.deployed_sub_unit_id === null));
    assert.equal((await client.query('SELECT count(*)::int AS n FROM departments WHERE archived_at IS NULL')).rows[0].n, 6);
    assert.equal((await client.query('SELECT is_active FROM sub_units')).rows[0].is_active, false);
    await client.query('COMMIT');
    await client.query('BEGIN');
    await client.query(migration);
    assert.deepEqual((await client.query('SELECT * FROM employees ORDER BY emp_id')).rows, state);
    await client.query('COMMIT');
    await client.query("INSERT INTO employees(emp_id, department) VALUES('UNMAPPED','Unknown office')");
    await client.query('BEGIN');
    await assert.rejects(client.query(migration), /Unmapped employee or plantilla office remains/);
    await client.query('ROLLBACK');
    assert.deepEqual((await client.query("SELECT * FROM employees WHERE emp_id <> 'UNMAPPED' ORDER BY emp_id")).rows, state);
    await client.query("UPDATE employees SET plantilla_id=1 WHERE emp_id='TEST-IT'");
    await client.query('BEGIN');
    await assert.rejects(client.query(migration), /Review seated employees/);
    await client.query('ROLLBACK');
    console.log('Dummy organization reconciliation passed: repeat run, mapping, retained IDs, and rejection guards.');
  } finally {
    await client.end();
  }
}

if (typeof test === 'function') {
  const integration = process.env.MIGRATION_TEST_DATABASE_URL ? test : test.skip;
  integration('dummy organization reconciliation', check);
} else {
  check().catch(error => { console.error(error); process.exitCode = 1; });
}
