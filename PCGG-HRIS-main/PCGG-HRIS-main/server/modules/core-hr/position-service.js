const POSITION_LIST_ROLES = ['Super Administrator', 'HR Administrator', 'Payroll Officer', 'Department Supervisor'];

// Read-only access to the legacy `positions` table. The employee pages still
// use it for legacy position_id lookups; plantilla is the source of truth for
// position management.
function createPositionService(pool) {
  async function list(filters = {}) {
    const { department, active, salary_grade } = filters;

    let query = `
      SELECT p.*, 
             sg.grade, sg.step, sg.monthly_salary,
             COUNT(e.emp_id) as employee_count,
             rp.title as reports_to_title,
             et.name as employment_type
      FROM positions p
      JOIN salary_grades sg ON p.salary_grade_id = sg.id
      LEFT JOIN employees e ON e.position_id = p.id AND e.status = 'Active'
      LEFT JOIN positions rp ON p.reports_to_position_id = rp.id
      LEFT JOIN employment_types et ON p.employment_type_id = et.id
      WHERE 1=1
    `;

    const params = [];
    let paramIndex = 1;

    if (department) {
      query += ` AND p.department = $${paramIndex}`;
      params.push(department);
      paramIndex++;
    }

    if (active !== undefined) {
      query += ` AND p.is_active = $${paramIndex}`;
      params.push(active === 'true');
      paramIndex++;
    }

    if (salary_grade) {
      query += ` AND sg.grade = $${paramIndex}`;
      params.push(parseInt(salary_grade));
      paramIndex++;
    }

    query += `
      GROUP BY p.id, sg.grade, sg.step, sg.monthly_salary, rp.title, et.name
      ORDER BY p.title ASC
    `;

    const result = await pool.query(query, params);
    return result.rows;
  }

  return { list };
}

module.exports = { createPositionService, POSITION_LIST_ROLES };
