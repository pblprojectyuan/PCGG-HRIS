function createEmployeeProfileService(pool) {
  async function getByEmployeeId(empId) {
    const result = await pool.query(
      `SELECT e.*, u.role, lb.vacation_leave, lb.sick_leave,
              COALESCE((SELECT pp.position_title FROM plantilla_positions pp WHERE pp.id = e.plantilla_id AND pp.archived_at IS NULL), p.title, e.position) AS position_title, p.salary_grade_id as pos_salary_grade_id,
              sg_base.grade as base_grade,
              sg_current.grade, sg_current.monthly_salary
       FROM employees e
       LEFT JOIN users u ON e.emp_id = u.emp_id
       LEFT JOIN leave_balances lb ON e.emp_id = lb.emp_id
       LEFT JOIN positions p ON e.position_id = p.id
       LEFT JOIN salary_grades sg_base ON sg_base.id = e.salary_grade_id
       LEFT JOIN salary_grades sg_current ON sg_current.grade = sg_base.grade AND sg_current.step = e.step
       WHERE e.emp_id = $1`,
      [empId]
    );

    if (result.rows.length === 0) return null;

    const row = result.rows[0];
    return {
      emp_id: row.emp_id,
      biometric_id: row.biometric_id,
      first_name: row.first_name,
      last_name: row.last_name,
      email: row.email,
      role: row.role,
      department: row.department,
      position: row.position,
      status: row.status,
      date_hired: row.date_hired,
      // Legacy salary field - only include if employee has no salary grade
      salary: ((row.position_id || row.plantilla_id) && row.salary_grade_id) ? null : parseFloat(row.salary || 0),
      leave_balances: {
        vacation_leave: parseFloat(row.vacation_leave || 0),
        sick_leave: parseFloat(row.sick_leave || 0)
      },
      pds: row.pds || null,
      // New salary grade fields
      position_id: row.position_id || null,
      step: row.step || null,
      salary_grade_id: row.salary_grade_id || null,
      position_title: row.position_title || null,
      grade: row.grade || null,
      monthly_salary: row.monthly_salary ? parseFloat(row.monthly_salary) : null,
      employee_type: row.employee_type || 'Permanent',
      // Org-structure assignment fields
      plantilla_id: row.plantilla_id || null,
      official_department_id: row.official_department_id || null,
      official_division_id: row.official_division_id || null,
      deployed_department_id: row.deployed_department_id || null,
      deployed_division_id: row.deployed_division_id || null,
      deployed_sub_unit_id: row.deployed_sub_unit_id || null,
      is_detached_deployment: row.is_detached_deployment || false
    };
  }

  return { getByEmployeeId };
}

module.exports = { createEmployeeProfileService };
