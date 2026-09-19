/**
 * Seeds initial HIRED entries in employment_history for all existing active employees.
 * Safe to run multiple times — skips employees who already have a HIRED entry.
 */
const pool = require('../db');

async function main() {
  const employees = await pool.query(`
    SELECT e.emp_id, e.first_name, e.last_name, e.department,
           e.date_hired, e.employee_type, e.status,
           p.title as position_title,
           sg.grade, sg.step, sg.monthly_salary
    FROM employees e
    LEFT JOIN positions p ON p.id = e.position_id
    LEFT JOIN salary_grades sg ON sg.id = e.salary_grade_id
    WHERE e.status = 'Active'
    ORDER BY e.date_hired ASC NULLS LAST
  `);

  let seeded = 0;
  let skipped = 0;

  for (const emp of employees.rows) {
    // Check if already has a HIRED entry
    const existing = await pool.query(
      "SELECT id FROM employment_history WHERE emp_id = $1 AND change_type = 'HIRED'",
      [emp.emp_id]
    );

    if (existing.rows.length > 0) {
      skipped++;
      continue;
    }

    const effectiveDate = emp.date_hired
      ? new Date(emp.date_hired).toISOString().split('T')[0]
      : new Date().toISOString().split('T')[0];

    await pool.query(
      `INSERT INTO employment_history
         (emp_id, change_type, new_value, effective_date, notes, recorded_by)
       VALUES ($1, 'HIRED', $2, $3, $4, NULL)`,
      [
        emp.emp_id,
        JSON.stringify({
          position_title: emp.position_title || null,
          department:     emp.department || null,
          employee_type:  emp.employee_type || 'Permanent',
          grade:          emp.grade || null,
          step:           emp.step || null,
          monthly_salary: emp.monthly_salary ? parseFloat(emp.monthly_salary) : null,
        }),
        effectiveDate,
        'Initial service record entry (system migration)'
      ]
    );

    console.log(`  Seeded HIRED entry for ${emp.first_name} ${emp.last_name} (${emp.emp_id}) — ${effectiveDate}`);
    seeded++;
  }

  console.log(`\nDone. Seeded: ${seeded}, Skipped (already had entry): ${skipped}`);
  process.exit(0);
}

main().catch(e => { console.error(e.message); process.exit(1); });
