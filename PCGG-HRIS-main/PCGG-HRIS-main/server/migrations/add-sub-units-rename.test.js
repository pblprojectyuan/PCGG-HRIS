// Run only against a newly created, disposable migration test database.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { Client } = require('pg');

async function main() {
  const client = new Client({ connectionString: process.env.MIGRATION_TEST_DATABASE_URL });
  await client.connect();
  try {
    const database = (await client.query('SELECT current_database() AS name')).rows[0].name;
    assert.match(database, /^sub_unit_migration_test_[a-f0-9]+$/);
    const objects = await client.query(`
      SELECT count(*)::int AS count FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'S')
    `);
    assert.equal(objects.rows[0].count, 0, 'Migration test database must be empty');
    const migration = fs.readFileSync(`${__dirname}/add-sub-units-rename.sql`, 'utf8');

    async function scenario(setup, verify) {
      await client.query('BEGIN');
      try {
        await client.query(setup);
        await client.query(migration);
        await verify();
        await client.query(migration);
        await verify();
      } finally {
        await client.query('ROLLBACK');
      }
    }

    const indexes = `
      CREATE UNIQUE INDEX uq_test_division ON sub_units (division_id, name) WHERE division_id IS NOT NULL;
      CREATE UNIQUE INDEX uq_test_department ON sub_units (department_id, name) WHERE division_id IS NULL;
    `;

    await scenario(`
      CREATE TABLE sections (id integer PRIMARY KEY, department_id integer NOT NULL, division_id integer, name varchar(160) NOT NULL);
      CREATE UNIQUE INDEX uq_test_division ON sections (division_id, name) WHERE division_id IS NOT NULL;
      CREATE UNIQUE INDEX uq_test_department ON sections (department_id, name) WHERE division_id IS NULL;
      INSERT INTO sections VALUES
        (1, 1, 10, 'Sub Unit 2'), (2, 1, 10, 'Sub Unit 1'),
        (3, 1, 10, '__sub_unit_migration_0_3'),
        (4, 1, NULL, 'Office'), (5, 1, NULL, 'Sub Unit 1');
      CREATE TABLE employees (deployed_section_id integer REFERENCES sections(id));
      INSERT INTO employees VALUES (2);
    `, async () => {
      const { rows } = await client.query('SELECT id, name, description FROM sub_units ORDER BY id');
      assert.deepEqual(rows, [
        { id: 1, name: 'Sub Unit 1', description: null },
        { id: 2, name: 'Sub Unit 2', description: null },
        { id: 3, name: 'Sub Unit 3', description: '__sub_unit_migration_0_3' },
        { id: 4, name: 'Sub Unit 1', description: 'Office' },
        { id: 5, name: 'Sub Unit 2', description: null },
      ]);
      assert.equal((await client.query('SELECT deployed_sub_unit_id FROM employees')).rows[0].deployed_sub_unit_id, 2);
    });

    await scenario(`
      CREATE TABLE sub_units (id integer PRIMARY KEY, department_id integer NOT NULL, division_id integer, name varchar(160) NOT NULL);
      ${indexes}
      INSERT INTO sub_units VALUES (1, 1, 10, 'Legacy office');
    `, async () => {
      assert.deepEqual((await client.query('SELECT name, description FROM sub_units')).rows, [
        { name: 'Sub Unit 1', description: 'Legacy office' },
      ]);
    });

    await scenario(`
      CREATE TABLE sub_units (id integer PRIMARY KEY, department_id integer NOT NULL, division_id integer, name varchar(160) NOT NULL, description varchar(160));
      ${indexes}
      INSERT INTO sub_units VALUES
        (1, 1, 10, 'Sub Unit 2', 'First'), (2, 1, 10, 'Sub Unit 1', 'Second'),
        (3, 1, NULL, 'Custom label', NULL);
    `, async () => {
      assert.deepEqual((await client.query('SELECT id, name, description FROM sub_units ORDER BY id')).rows, [
        { id: 1, name: 'Sub Unit 2', description: 'First' },
        { id: 2, name: 'Sub Unit 1', description: 'Second' },
        { id: 3, name: 'Custom label', description: null },
      ]);
    });

    await scenario('SELECT 1', async () => {
      assert.equal((await client.query("SELECT to_regclass('public.sub_units') AS name")).rows[0].name, null);
    });
    console.log('Sub-unit migration scenarios passed twice.');
  } finally {
    await client.end();
  }
}

if (typeof test === 'function') {
  const integration = process.env.MIGRATION_TEST_DATABASE_URL ? test : test.skip;
  integration('sub-unit migration handles legacy and modern databases', main);
} else {
  main().catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
