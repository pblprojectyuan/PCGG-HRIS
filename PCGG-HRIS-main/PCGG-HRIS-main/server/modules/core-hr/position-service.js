const POSITION_LIST_ROLES = ['Super Administrator', 'HR Administrator', 'Payroll Officer', 'Department Supervisor'];

async function resolvePlantillaTitle(db, title) {
  const { rows } = await db.query(`
    SELECT DISTINCT position_title FROM plantilla_positions
    WHERE is_active AND archived_at IS NULL
      AND upper(btrim(position_title)) = upper(btrim($1))
  `, [title]);
  if (!rows.length) {
    throw Object.assign(new Error('Select a position title from the active plantilla.'), { status: 400 });
  }
  return rows[0].position_title;
}

// Keep legacy IDs available without offering titles outside the plantilla.
function createPositionService(pool) {
  async function list(filters = {}) {
    const { department, active, salary_grade } = filters;

    let query = `
      SELECT p.*, reference.position_title AS canonical_title,
             sg.grade, sg.step, sg.monthly_salary,
             COUNT(e.emp_id) as employee_count,
             rp.title as reports_to_title,
             et.name as employment_type
      FROM positions p
      JOIN (SELECT DISTINCT position_title FROM plantilla_positions
            WHERE is_active AND archived_at IS NULL) reference
        ON upper(btrim(reference.position_title)) = upper(btrim(p.title))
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
      GROUP BY p.id, reference.position_title, sg.grade, sg.step, sg.monthly_salary, rp.title, et.name
      ORDER BY p.title ASC
    `;

    const result = await pool.query(query, params);
    return result.rows.map(({ canonical_title, ...position }) => ({ ...position, title: canonical_title }));
  }

  return { list };
}

module.exports = { createPositionService, resolvePlantillaTitle, POSITION_LIST_ROLES };
