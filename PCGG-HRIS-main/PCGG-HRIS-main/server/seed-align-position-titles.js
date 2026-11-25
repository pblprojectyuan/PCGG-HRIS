const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('pg');

const replacements = new Map(Object.entries({
  'SYSTEM ADMINISTRATOR': 'EXECUTIVE ASSISTANT V *',
  'BUDGET OFFICER I': 'ADMINISTRATIVE OFFICER V',
  'HR OFFICER III': 'ADMINISTRATIVE OFFICER V',
  'HUMAN RESOURCE MANAGEMENT OFFICER I': 'ADMINISTRATIVE OFFICER II',
  'CASHIER I': 'ACCOUNTING CLERK II',
  'INTERNAL AUDITOR III': 'ACCOUNTANT II',
  'PAYROLL OFFICER II': 'ACCOUNTING CLERK III',
  'DIVISION CHIEF': 'ATTORNEY V',
  'IT OFFICER I': 'INFO. TECHNOLOGY OFFICER II',
  'IT OFFICER II': 'INFO. TECHNOLOGY OFFICER II',
  'COMPUTER PROGRAMMER I': 'COMPUTER PROGRAMMER II',
  'INFORMATION SYSTEMS ANALYST I': 'INFO. SYSTEMS ANALYST II',
  'LEGAL OFFICER I': 'LEGAL ASSISTANT I',
  'LEGAL OFFICER II': 'LEGAL ASSISTANT II',
  'LEGAL RESEARCHER': 'LEGAL ASSISTANT I',
  'TEST': 'LEGAL ASSISTANT I',
}));

async function protectedState(client) {
  const tables = (await client.query(`SELECT table_name FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name`)).rows;
  return (await client.query(tables.map(({ table_name: name }) => {
    assert(/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name), 'Unexpected table name.');
    const omissions = name === 'employees' ? " - ARRAY['position', 'position_id', 'updated_at']"
      : name === 'positions' ? " - ARRAY['is_active', 'updated_at']" : '';
    return `SELECT '${name}' AS name, md5(coalesce(string_agg((to_jsonb(t)${omissions})::text, ','
      ORDER BY (to_jsonb(t)${omissions})::text), '')) AS digest FROM "${name}" t`;
  }).join(' UNION ALL ') + ' ORDER BY name')).rows;
}

async function alignPositionTitles(client) {
  if (process.env.CONFIRM_DUMMY_POSITION_TITLES !== 'fictional-data-only') {
    throw new Error('Explicit fictional-data-only confirmation is required.');
  }
  const database = (await client.query('SELECT current_database() AS name')).rows[0].name;
  if (database !== 'pcgg_hris_demo' && !/^position_title_test_[a-f0-9]+$/.test(database)) {
    throw new Error('Title reassignment is restricted to approved dummy databases.');
  }
  await client.query('BEGIN');
  try {
    await client.query("SET LOCAL lock_timeout = '10s'");
    await client.query('LOCK TABLE employees, positions, plantilla_positions IN SHARE ROW EXCLUSIVE MODE');
    const before = await protectedState(client);
    const reference = (await client.query(`SELECT DISTINCT position_title FROM plantilla_positions
      WHERE is_active AND archived_at IS NULL`)).rows;
    assert(reference.length, 'Seed the approved plantilla first.');
    const titles = new Map(reference.map(row => [row.position_title.trim().toUpperCase(), row.position_title]));
    const employees = (await client.query('SELECT emp_id, position, position_id, plantilla_id FROM employees ORDER BY emp_id')).rows;
    let renamedEmployees = 0;
    let detachedLegacyLinks = 0;
    for (const employee of employees) {
      const key = (employee.position || '').trim().toUpperCase();
      const title = titles.get(key) || titles.get(replacements.get(key));
      assert(title, `Review an unmapped employee title before reassignment: ${employee.position}`);
      if (employee.plantilla_id !== null) {
        assert.equal(employee.position, title, 'Review the seated employee through its plantilla item.');
        continue;
      }
      if (employee.position !== title || employee.position_id !== null) {
        await client.query('UPDATE employees SET position = $1, position_id = NULL, updated_at = NOW() WHERE emp_id = $2',
          [title, employee.emp_id]);
        if (employee.position !== title) renamedEmployees++;
        if (employee.position_id !== null) detachedLegacyLinks++;
      }
    }
    const obsolete = (await client.query(`SELECT count(*)::int AS n FROM positions legacy WHERE legacy.is_active
      AND NOT EXISTS (SELECT 1 FROM plantilla_positions p WHERE p.is_active AND p.archived_at IS NULL
        AND upper(btrim(p.position_title)) = upper(btrim(legacy.title)))`)).rows[0].n;
    await client.query(fs.readFileSync(path.join(__dirname, 'migrations', 'restrict-legacy-position-titles.sql'), 'utf8'));
    assert.deepEqual(await protectedState(client), before, 'Salary, assignments, accounts or unrelated HR records changed.');
    const invalid = (await client.query(`SELECT count(*)::int AS n FROM employees e WHERE NOT EXISTS (
      SELECT 1 FROM plantilla_positions p WHERE p.is_active AND p.archived_at IS NULL AND p.position_title = e.position)`)).rows[0].n;
    assert.equal(invalid, 0, 'Every current employee title must match the plantilla.');
    await client.query('COMMIT');
    return { employees: employees.length, seatedEmployees: employees.filter(e => e.plantilla_id !== null).length,
      renamedEmployees, detachedLegacyLinks, deactivatedLegacyPositions: obsolete };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

async function main() {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try { console.log(JSON.stringify(await alignPositionTitles(client))); }
  finally { await client.end(); }
}
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { alignPositionTitles };
