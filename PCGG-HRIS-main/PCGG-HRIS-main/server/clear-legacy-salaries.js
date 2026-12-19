require('./utils/dev-only-guard').assertDevOnly(module, __filename); // dev-only: refuses production/non-local DBs
/**
 * Clear Legacy Salary Values
 * 
 * Sets the salary column to NULL for all employees that have been
 * migrated to the salary grade system.
 * 
 * Run: node server/clear-legacy-salaries.js
 */

const pool = require('./db');

async function clearLegacySalaries() {
  console.log('\n=== Clear Legacy Salary Values ===\n');

  try {
    // Update employees with salary grades to have NULL salary
    const result = await pool.query(`
      UPDATE employees
      SET salary = NULL
      WHERE position_id IS NOT NULL 
        AND salary_grade_id IS NOT NULL
        AND salary IS NOT NULL
      RETURNING emp_id, first_name, last_name
    `);

    console.log(`✓ Updated ${result.rows.length} employees`);
    console.log('  Set salary to NULL for employees with salary grades\n');

    if (result.rows.length > 0) {
      console.log('Updated employees:');
      result.rows.forEach(emp => {
        console.log(`  - ${emp.emp_id}: ${emp.first_name} ${emp.last_name}`);
      });
      console.log('');
    }

    // Verify the update
    const verifyResult = await pool.query(`
      SELECT 
        COUNT(*) FILTER (WHERE position_id IS NOT NULL AND salary_grade_id IS NOT NULL) as with_grades,
        COUNT(*) FILTER (WHERE position_id IS NOT NULL AND salary_grade_id IS NOT NULL AND salary IS NOT NULL) as with_legacy_salary
      FROM employees
    `);

    const { with_grades, with_legacy_salary } = verifyResult.rows[0];

    console.log('Verification:');
    console.log(`  Employees with salary grades: ${with_grades}`);
    console.log(`  Employees with salary grades AND legacy salary: ${with_legacy_salary}`);

    if (parseInt(with_legacy_salary) === 0) {
      console.log('  ✓ All migrated employees have NULL salary\n');
      console.log('✅ Success! Legacy salary values cleared.');
      console.log('   Employees with salary grades now have salary = NULL');
      console.log('   "Legacy Salary" will no longer show in the UI\n');
    } else {
      console.log(`  ⚠ Warning: ${with_legacy_salary} employees still have legacy salary values\n`);
    }

  } catch (err) {
    console.error('❌ Error:', err.message);
    console.error(err.stack);
    throw err;
  } finally {
    await pool.end();
  }
}

clearLegacySalaries();
