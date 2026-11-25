const { Client } = require('pg');

const officialDepartments = [
  'Executive Offices', 'Legal Department', 'Sequestered Assets Group',
  'Surrendered Assets Group', 'Research and Development Department',
  'Finance and Administration Department',
];
const legacyDepartments = [
  'Executive Office', 'Human Resources', 'Finance', 'Legal', 'Administration', 'IT',
];

async function employeeState(client) {
  return (await client.query(`
    SELECT
      (SELECT md5(COALESCE(string_agg(
        (to_jsonb(e) - 'deployed_sub_unit_id')::text, ',' ORDER BY emp_id), ''))
        FROM employees e) AS employees,
      (SELECT md5(COALESCE(string_agg(
        (to_jsonb(p) - ARRAY['plantilla_sub_unit_id', 'updated_at'])::text, ',' ORDER BY id), ''))
        FROM plantilla_positions p) AS plantilla
  `)).rows[0];
}

async function removeExtraOrganization(client) {
  if (process.env.CONFIRM_DUMMY_ORGANIZATION_REMOVAL !== 'fictional-data-only') {
    throw new Error('Explicit fictional-data-only confirmation is required.');
  }
  const database = (await client.query('SELECT current_database() AS name')).rows[0].name;
  if (database !== 'pcgg_hris_demo' && !/^org_remove_test_[a-f0-9]+$/.test(database)) {
    throw new Error('Removal is restricted to approved dummy databases.');
  }
  await client.query('BEGIN');
  try {
    await client.query("SET LOCAL lock_timeout = '10s'");
    await client.query(`LOCK TABLE departments, divisions, sub_units, employees, plantilla_positions
      IN SHARE ROW EXCLUSIVE MODE`);
    const protectedUnits = await client.query(`
      SELECT 1 FROM sub_units WHERE code = ANY($1)
    `, [['EXO-OC-CS', 'EXO-OC-PIO', 'EXO-OC-MC']]);
    if (protectedUnits.rowCount) {
      throw new Error('The employee plantilla reference requires these mother units; legacy cleanup is no longer applicable.');
    }
    const offices = (await client.query('SELECT id, name, is_active FROM departments')).rows;
    if (officialDepartments.some(name => offices.filter(d => d.name === name && d.is_active).length !== 1)) {
      throw new Error('Provision the six official departments first.');
    }
    if (offices.some(d => !officialDepartments.includes(d.name) && !legacyDepartments.includes(d.name))) {
      throw new Error('Unknown extra department; review before removal.');
    }
    const unexpectedReferences = await client.query(`
      SELECT 1 FROM pg_constraint
      WHERE contype = 'f' AND confrelid IN ('departments'::regclass, 'divisions'::regclass, 'sub_units'::regclass)
        AND conrelid NOT IN ('employees'::regclass, 'plantilla_positions'::regclass,
                            'divisions'::regclass, 'sub_units'::regclass)
    `);
    if (unexpectedReferences.rowCount) {
      throw new Error('Additional organization references require review before removal.');
    }
    const deployed = await client.query(`
      SELECT 1 FROM employees e
      WHERE NOT (e.department = ANY($1)) OR e.department IS NULL
        OR EXISTS (SELECT 1 FROM departments d
          WHERE d.id IN (e.official_department_id, e.deployed_department_id) AND NOT (d.name = ANY($1)))
        OR EXISTS (SELECT 1 FROM divisions v JOIN departments d ON d.id = v.department_id
          WHERE v.id IN (e.official_division_id, e.deployed_division_id) AND NOT (d.name = ANY($1)))
      UNION ALL
      SELECT 1 FROM plantilla_positions p JOIN departments d ON d.id = p.plantilla_department_id
      WHERE NOT (d.name = ANY($1))
        OR EXISTS (SELECT 1 FROM divisions v JOIN departments parent ON parent.id = v.department_id
          WHERE v.id = p.plantilla_division_id AND NOT (parent.name = ANY($1)))
    `, [officialDepartments]);
    if (deployed.rowCount) {
      throw new Error('Reassign employee and plantilla legacy-office references before removal.');
    }
    const before = await employeeState(client);
    const items = await client.query(`
      UPDATE plantilla_positions SET plantilla_sub_unit_id = NULL WHERE plantilla_sub_unit_id IS NOT NULL
    `);
    const employees = await client.query(`
      UPDATE employees SET deployed_sub_unit_id = NULL WHERE deployed_sub_unit_id IS NOT NULL
    `);
    const subUnits = await client.query('DELETE FROM sub_units');
    const divisions = await client.query(`
      DELETE FROM divisions v USING departments d
      WHERE v.department_id = d.id AND d.name = ANY($1)
    `, [legacyDepartments]);
    const departments = await client.query('DELETE FROM departments WHERE name = ANY($1)', [legacyDepartments]);
    const after = await employeeState(client);
    if (before.employees !== after.employees || before.plantilla !== after.plantilla) {
      throw new Error('Employee or plantilla data changed beyond approved sub-unit reassignment.');
    }
    const counts = (await client.query(`
      SELECT (SELECT count(*)::int FROM departments) AS departments,
             (SELECT count(*)::int FROM divisions) AS divisions,
             (SELECT count(*)::int FROM sub_units) AS sub_units
    `)).rows[0];
    if (counts.departments !== 6 || counts.divisions !== 27 || counts.sub_units !== 0) {
      throw new Error('Expected exactly six departments, 27 divisions and no sub-units; rolled back.');
    }
    await client.query('COMMIT');
    return {
      removedDepartments: departments.rowCount, removedDivisions: divisions.rowCount,
      removedSubUnits: subUnits.rowCount, reassignedItems: items.rowCount,
      reassignedEmployees: employees.rowCount, ...counts,
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

module.exports = { removeExtraOrganization };

if (require.main === module) {
  (async () => {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required.');
    const client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    try {
      console.log(JSON.stringify(await removeExtraOrganization(client)));
    } finally {
      await client.end();
    }
  })().catch(error => {
    console.error(`Dummy organization removal failed: ${error.message}`);
    process.exitCode = 1;
  });
}
