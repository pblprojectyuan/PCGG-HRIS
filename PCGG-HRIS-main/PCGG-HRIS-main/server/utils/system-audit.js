const pool = require('../db');

async function audit() {
  const emps     = await pool.query("SELECT COUNT(*) as total, COUNT(CASE WHEN status='Active' THEN 1 END) as active, COUNT(CASE WHEN salary_grade_id IS NULL AND status='Active' THEN 1 END) as no_sg FROM employees");
  const att      = await pool.query('SELECT COUNT(*) as total FROM attendance');
  const pay      = await pool.query("SELECT COUNT(*) as total, COUNT(CASE WHEN status='Draft' THEN 1 END) as draft, COUNT(CASE WHEN status='Released' THEN 1 END) as released FROM payroll_records");
  const sg       = await pool.query('SELECT COUNT(*) as total FROM salary_grades');
  const pos      = await pool.query('SELECT COUNT(*) as total FROM positions');
  const shifts   = await pool.query("SELECT COUNT(*) as total, COUNT(CASE WHEN shift_type='FLEXI' THEN 1 END) as flexi FROM shift_templates");
  const assigned = await pool.query("SELECT COUNT(DISTINCT es.emp_id) as assigned FROM employee_shifts es JOIN employees e ON e.emp_id=es.emp_id WHERE e.status='Active'");
  const hist     = await pool.query('SELECT COUNT(*) as total FROM employment_history');
  const noSg     = await pool.query("SELECT emp_id, first_name, last_name, employee_type FROM employees WHERE salary_grade_id IS NULL AND status='Active'");

  console.log('=== SYSTEM AUDIT ===');
  console.log('Employees:          total=' + emps.rows[0].total + '  active=' + emps.rows[0].active + '  missing_salary_grade=' + emps.rows[0].no_sg);
  console.log('Attendance records: ' + att.rows[0].total);
  console.log('Payroll records:    total=' + pay.rows[0].total + '  draft=' + pay.rows[0].draft + '  released=' + pay.rows[0].released);
  console.log('Salary grades:      ' + sg.rows[0].total);
  console.log('Positions:          ' + pos.rows[0].total);
  console.log('Shift templates:    total=' + shifts.rows[0].total + '  flexi=' + shifts.rows[0].flexi);
  console.log('Shift-assigned:     ' + assigned.rows[0].assigned + ' active employees');
  console.log('Employment history: ' + hist.rows[0].total + ' entries');

  if (noSg.rows.length > 0) {
    console.log('\n⚠️  Active employees WITHOUT salary grade (cannot generate payroll):');
    noSg.rows.forEach(e => console.log('   ', e.emp_id, e.first_name, e.last_name, '(' + e.employee_type + ')'));
  }

  process.exit(0);
}

audit().catch(e => { console.error(e.message); process.exit(1); });
