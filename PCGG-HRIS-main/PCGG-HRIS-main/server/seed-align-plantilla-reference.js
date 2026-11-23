const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');

const normalize = value => value.toUpperCase().replace(/&/g, ' AND ').replace(/\s+/g, ' ').trim();

function readReference(text) {
  const items = text.split(/\r?\n/).filter(line => /^\| (?!Item|---)/.test(line)).map(line => {
    const [code, number, title, motherUnit, status, grade] = line.split('|').slice(1, -1).map(value => value.trim());
    return { code, number, title: title.replace(/\\\*/g, '*'), motherUnit, status, grade: Number(grade) };
  });
  assert.equal(items.length, 212, 'The reference must contain all 212 items.');
  assert.equal(new Set(items.map(item => item.code)).size, 212, 'Reference item codes must be unique.');
  assert(items.every(item => item.number && item.title && item.motherUnit && item.status
    && Number.isInteger(item.grade) && item.grade >= 1 && item.grade <= 33), 'Invalid reference row.');
  return items;
}

function motherUnit(item) {
  const prefixes = {
    'Executive Offices': '',
    'Finance and Administration Department': 'FAD - ',
    'Research and Development Department': 'RDD - ',
    'Legal Department': 'LEGAL - ',
    'Sequestered Assets Group': 'AMD - SEQUESTERED ASSETS - ',
    'Surrendered Assets Group': 'AMD - SURRENDERED ASSETS - ',
  };
  assert(Object.hasOwn(prefixes, item.department_name), `Unexpected department for ${item.item_code}.`);
  let division = item.division_name === 'Office of the Director' ? "DIRECTOR'S OFFICE" : item.division_name;
  if (item.department_name === 'Sequestered Assets Group' && division === 'Special Projects Division') {
    division = 'Special Projects & Investigation Division';
  }
  return normalize(prefixes[item.department_name] + division + (item.sub_unit_desc ? ` - ${item.sub_unit_desc}` : ''));
}

async function verifyReference(client, reference) {
  const items = (await client.query(`
    SELECT p.*, d.name AS department_name, v.name AS division_name, s.description AS sub_unit_desc
    FROM plantilla_positions p JOIN departments d ON d.id = p.plantilla_department_id
    LEFT JOIN divisions v ON v.id = p.plantilla_division_id
    LEFT JOIN sub_units s ON s.id = p.plantilla_sub_unit_id
    WHERE p.item_code = ANY($1)
  `, [reference.map(item => item.code)])).rows;
  assert.equal(items.length, 212, 'All 212 reference items must exist.');
  for (const expected of reference) {
    const actual = items.find(item => item.item_code === expected.code);
    assert.deepEqual({
      code: actual.item_code, number: actual.item_number, title: actual.position_title,
      motherUnit: motherUnit(actual), status: actual.appointment_status, grade: actual.salary_grade,
    }, { ...expected, motherUnit: normalize(expected.motherUnit) }, `Reference mismatch: ${expected.code}`);
    assert(actual.is_active && !actual.archived_at, `Reference item is unavailable: ${expected.code}`);
  }
  const invalidEmployees = (await client.query(`
    SELECT count(*)::int AS count FROM employees e
    JOIN plantilla_positions p ON p.id = e.plantilla_id
    LEFT JOIN salary_grades g ON g.id = e.salary_grade_id
    WHERE e.position IS DISTINCT FROM p.position_title
       OR g.grade IS DISTINCT FROM p.salary_grade OR g.step IS DISTINCT FROM e.step
       OR e.official_department_id IS DISTINCT FROM p.plantilla_department_id
       OR e.official_division_id IS DISTINCT FROM p.plantilla_division_id
       OR upper(regexp_replace(e.employee_type, '[ -]', '', 'g'))
          IS DISTINCT FROM upper(regexp_replace(p.appointment_status, '[ -]', '', 'g'))
  `)).rows[0].count;
  assert.equal(invalidEmployees, 0, 'Seated employees must inherit the reference employment details.');
  return items;
}

async function protectedState(client) {
  const employees = (await client.query(`
    SELECT emp_id, plantilla_id, step,
      to_jsonb(e) - ARRAY['updated_at', 'position', 'position_id', 'salary_grade_id', 'employee_type',
        'official_department_id', 'official_division_id', 'deployed_department_id',
        'deployed_division_id', 'department', 'is_detached_deployment'] AS protected
    FROM employees e ORDER BY emp_id
  `)).rows;
  const tables = (await client.query(`
    SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      AND table_name NOT IN ('departments', 'divisions', 'sub_units', 'plantilla_positions', 'employees')
    ORDER BY table_name
  `)).rows;
  const related = tables.length ? (await client.query(tables.map(({ table_name: name }) => {
    assert(/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name), 'Unexpected table name; review before reconciliation.');
    return `SELECT '${name}' AS name, md5(coalesce(string_agg(to_jsonb(t)::text, ',' ORDER BY to_jsonb(t)::text), '')) AS digest FROM "${name}" t`;
  }).join(' UNION ALL ') + ' ORDER BY name')).rows : [];
  return { employees, related };
}

async function alignReference(client, text) {
  if (process.env.CONFIRM_DUMMY_PLANTILLA_ALIGNMENT !== 'fictional-data-only') {
    throw new Error('Explicit fictional-data-only confirmation is required.');
  }
  const database = (await client.query('SELECT current_database() AS name')).rows[0].name;
  if (database !== 'pcgg_hris_demo' && !/^plantilla_ref_test_[a-f0-9]+$/.test(database)) {
    throw new Error('Alignment is restricted to approved dummy databases.');
  }
  const reference = readReference(text);
  await client.query('BEGIN');
  try {
    await client.query("SET LOCAL lock_timeout = '10s'");
    await client.query('LOCK TABLE departments, divisions, sub_units, plantilla_positions, employees IN SHARE ROW EXCLUSIVE MODE');
    const before = await protectedState(client);
    const previousItems = (await client.query('SELECT id, item_code FROM plantilla_positions ORDER BY id')).rows;
    for (const name of ['add-sub-units-rename.sql', 'add-org-structure.sql', 'align-plantilla-reference.sql',
      'seed-official-plantilla.sql', 'enforce-org-integrity.sql']) {
      await client.query(fs.readFileSync(path.join(__dirname, 'migrations', name), 'utf8'));
    }
    await verifyReference(client, reference);
    const after = await protectedState(client);
    assert.deepEqual(after, before, 'Employee seating, steps or unrelated HR data changed.');
    const currentItems = (await client.query('SELECT id, item_code FROM plantilla_positions ORDER BY id')).rows;
    assert(previousItems.every(item => currentItems.some(current => current.id === item.id && current.item_code === item.item_code)),
      'An existing plantilla identity changed.');
    const offices = (await client.query(`
      SELECT (SELECT count(*)::int FROM departments WHERE is_active AND archived_at IS NULL) AS departments,
        (SELECT count(*)::int FROM divisions WHERE is_active AND archived_at IS NULL) AS divisions,
        (SELECT count(*)::int FROM sub_units WHERE is_active) AS sub_units
    `)).rows[0];
    assert.deepEqual(offices, { departments: 6, divisions: 27, sub_units: 3 });
    await client.query('COMMIT');
    return { referenceItems: 212, employees: after.employees.length,
      seatedEmployees: after.employees.filter(employee => employee.plantilla_id !== null).length, ...offices };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

async function main() {
  if (!process.argv[2]) throw new Error('Provide the Employee-Plantilla.md reference path.');
  const text = fs.readFileSync(process.argv[2], 'utf8');
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    console.log(JSON.stringify(await alignReference(client, text)));
  } finally {
    await client.end();
  }
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { alignReference, readReference, verifyReference };
