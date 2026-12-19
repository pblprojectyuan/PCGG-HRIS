require('./utils/dev-only-guard').assertDevOnly(module, __filename); // dev-only: refuses production/non-local DBs
/**
 * Enriches the 10 test employees with data needed for dashboard statistics:
 *   - employee_type  (Employment Status chart)
 *   - employee stats (dashboard charts)
 *   - pds.sex        (Gender Distribution chart)
 *   - pds.civil_status (Civil Status chart)
 *   - pds.date_of_birth (Age Group Distribution chart)
 *
 * Run: node server/seed-employee-stats-data.js
 */
const pool = require('./db');

const updates = [
  {
    emp_id: 'PCGG-2024-011',
    employee_type: 'Permanent',
    pds_patch: { sex: 'Male',   civil_status: 'Married',  date_of_birth: '1988-03-14' },
  },
  {
    emp_id: 'PCGG-2024-012',
    employee_type: 'Permanent',
    pds_patch: { sex: 'Female', civil_status: 'Single',   date_of_birth: '1993-07-22' },
  },
  {
    emp_id: 'PCGG-2024-013',
    employee_type: 'Permanent',
    pds_patch: { sex: 'Male',   civil_status: 'Married',  date_of_birth: '1985-11-05' },
  },
  {
    emp_id: 'PCGG-2024-014',
    employee_type: 'Contractual',
    pds_patch: { sex: 'Female', civil_status: 'Single',   date_of_birth: '1996-01-30' },
  },
  {
    emp_id: 'PCGG-2024-015',
    employee_type: 'Permanent',
    pds_patch: { sex: 'Male',   civil_status: 'Married',  date_of_birth: '1990-09-18' },
  },
  {
    emp_id: 'PCGG-2024-016',
    employee_type: 'Permanent',
    pds_patch: { sex: 'Female', civil_status: 'Married',  date_of_birth: '1987-04-25' },
  },
  {
    emp_id: 'PCGG-2024-017',
    employee_type: 'Casual',
    pds_patch: { sex: 'Male',   civil_status: 'Single',   date_of_birth: '1998-12-10' },
  },
  {
    emp_id: 'PCGG-2024-018',
    employee_type: 'Permanent',
    pds_patch: { sex: 'Female', civil_status: 'Widowed',  date_of_birth: '1979-06-03' },
  },
  {
    emp_id: 'PCGG-2024-019',
    employee_type: 'Contractual',
    pds_patch: { sex: 'Male',   civil_status: 'Single',   date_of_birth: '1994-08-17' },
  },
  {
    emp_id: 'PCGG-2024-020',
    employee_type: 'Permanent',
    pds_patch: { sex: 'Female', civil_status: 'Separated', date_of_birth: '1982-02-28' },
  },
];

const run = async () => {
  console.log('=== Enriching 10 employees with stats data ===\n');
  try {
    for (const u of updates) {
      // Update employee_type
      await pool.query(
        `UPDATE employees
         SET employee_type  = $1,
             updated_at     = NOW()
         WHERE emp_id = $2`,
        [u.employee_type, u.emp_id]
      );

      // Merge pds patch into existing pds JSONB (creates {} if null)
      await pool.query(
        `UPDATE employees
         SET pds = COALESCE(pds, '{}'::jsonb) || $1::jsonb
         WHERE emp_id = $2`,
        [JSON.stringify(u.pds_patch), u.emp_id]
      );

      console.log(`  ✓ ${u.emp_id} — ${u.employee_type}, sex: ${u.pds_patch.sex}, civil: ${u.pds_patch.civil_status}, dob: ${u.pds_patch.date_of_birth}`);
    }

    // Also patch the existing employees that have pds but missing sex/civil_status
    const existing = [
      { emp_id: 'PCGG-2024-001', employee_type: 'Permanent', pds_patch: { sex: 'Male',   civil_status: 'Married',  date_of_birth: '1990-05-12' } },
      { emp_id: 'PCGG-2024-002', employee_type: 'Permanent', pds_patch: { sex: 'Female', civil_status: 'Single',   date_of_birth: '1988-09-20' } },
      { emp_id: 'PCGG-2024-003', employee_type: 'Permanent', pds_patch: { sex: 'Male',   civil_status: 'Married',  date_of_birth: '1975-03-08' } },
      { emp_id: 'PCGG-2024-004', employee_type: 'Permanent', pds_patch: { sex: 'Female', civil_status: 'Married',  date_of_birth: '1983-11-15' } },
      { emp_id: 'PCGG-2024-005', employee_type: 'Permanent', pds_patch: { sex: 'Male',   civil_status: 'Single',   date_of_birth: '1995-07-04' } },
      { emp_id: 'PCGG-2024-006', employee_type: 'Permanent', pds_patch: { sex: 'Female', civil_status: 'Married',  date_of_birth: '1980-01-22' } },
      { emp_id: 'PCGG-2024-007', employee_type: 'Casual', pds_patch: { sex: 'Male',   civil_status: 'Single',   date_of_birth: '1997-04-30' } },
      { emp_id: 'PCGG-2024-008', employee_type: 'Permanent', pds_patch: { sex: 'Female', civil_status: 'Widowed',  date_of_birth: '1978-08-11' } },
    ];

    console.log('\n  Patching existing employees...');
    for (const u of existing) {
      const res = await pool.query('SELECT emp_id FROM employees WHERE emp_id = $1', [u.emp_id]);
      if (res.rows.length === 0) continue;

      await pool.query(
        `UPDATE employees
         SET employee_type  = $1,
             pds = COALESCE(pds, '{}'::jsonb) || $2::jsonb,
             updated_at = NOW()
         WHERE emp_id = $3`,
        [u.employee_type, JSON.stringify(u.pds_patch), u.emp_id]
      );
      console.log(`  ✓ ${u.emp_id} patched`);
    }

    console.log('\n=== Done! Charts should now show varied data. ===');
  } catch (err) {
    console.error('\nError:', err.message);
  } finally {
    await pool.end();
  }
};

run();
