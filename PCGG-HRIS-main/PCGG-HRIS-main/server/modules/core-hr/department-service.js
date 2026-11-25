function createDepartmentService(pool) {
  async function list() {
    const result = await pool.query(
      `SELECT d.*,
              (SELECT COUNT(*) FROM divisions dv WHERE dv.department_id = d.id AND dv.is_active AND dv.archived_at IS NULL)::int AS division_count,
              (SELECT COUNT(*) FROM sub_units su WHERE su.department_id = d.id AND su.is_active)::int AS sub_unit_count,
              (SELECT COUNT(*) FROM employees e2 WHERE e2.deployed_department_id = d.id)::int AS deployed_count
       FROM departments d
       WHERE d.archived_at IS NULL
       ORDER BY d.name`
    );
    return result.rows;
  }

  async function listEmployees(rawDepartmentId, query = {}) {
    const departmentId = parseInt(rawDepartmentId, 10);
    if (isNaN(departmentId)) throw createError('Invalid department id.');
    const type = query.type === 'deployed' ? 'deployed' : 'official';
    const where = type === 'official'
      ? 'pp.plantilla_department_id = $1'
      : 'e.deployed_department_id = $1';
    const { rows } = await pool.query(`
      SELECT e.emp_id,
             e.first_name || ' ' || e.last_name     AS full_name,
             COALESCE(pp.position_title, e.position) AS position_title,
             pp.appointment_status,
             pp.salary_grade,
             dv.name  AS division_name,
             su.name  AS sub_unit_name,
             su.description AS sub_unit_desc,
             e.is_detached_deployment
      FROM employees e
      LEFT JOIN plantilla_positions pp ON pp.id = e.plantilla_id AND pp.archived_at IS NULL
      LEFT JOIN divisions dv ON dv.id = ${type === 'official' ? 'pp.plantilla_division_id' : 'e.deployed_division_id'} AND dv.archived_at IS NULL
      LEFT JOIN sub_units su ON su.id = ${type === 'official' ? 'pp.plantilla_sub_unit_id' : 'e.deployed_sub_unit_id'}
      WHERE ${where}
      ORDER BY e.last_name, e.first_name
    `, [departmentId]);
    return { type, department_id: departmentId, employees: rows };
  }

  async function getById(id) {
    const result = await pool.query(
      'SELECT * FROM departments WHERE id = $1 AND archived_at IS NULL',
      [id]
    );
    return result.rows[0] || null;
  }

  async function create({ code, name, description, is_active }, performedBy) {
    const result = await pool.query(
      `INSERT INTO departments (code, name, description, is_active)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [code, name, description, is_active !== false]
    );
    const department = result.rows[0];

    try {
      await pool.query(
        `INSERT INTO audit_trail
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [null, 'DEPARTMENT_CREATED', 'department', department.id.toString(),
          JSON.stringify({ code: department.code, name: department.name }), performedBy]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    return department;
  }

  async function update(id, { name, description, is_active }, performedBy) {
    const oldResult = await pool.query(
      'SELECT * FROM departments WHERE id = $1 AND archived_at IS NULL',
      [id]
    );
    if (oldResult.rows.length === 0) return null;

    const oldDepartment = oldResult.rows[0];
    const result = await pool.query(
      `UPDATE departments
       SET name = COALESCE($2, name),
           description = COALESCE($3, description),
           is_active = COALESCE($4, is_active),
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [id, name, description, is_active]
    );
    const updatedDepartment = result.rows[0];

    // Keep the legacy `employees.department` text column in sync for any
    // employee actually deployed under this department, so reports/filters
    // that still key off the free-text column don't drift after a rename.
    if (name && name !== oldDepartment.name) {
      await pool.query(
        `UPDATE employees SET department = $1, updated_at = NOW()
         WHERE deployed_department_id = $2
            OR deployed_division_id IN (SELECT id FROM divisions WHERE department_id = $2)
            OR deployed_sub_unit_id IN (SELECT id FROM sub_units WHERE department_id = $2)`,
        [name, id]
      );
    }

    try {
      await pool.query(
        `INSERT INTO audit_trail
         (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
        [
          null,
          'DEPARTMENT_UPDATED',
          'department',
          updatedDepartment.id.toString(),
          JSON.stringify({
            name: oldDepartment.name,
            description: oldDepartment.description,
            is_active: oldDepartment.is_active,
          }),
          JSON.stringify({
            name: updatedDepartment.name,
            description: updatedDepartment.description,
            is_active: updatedDepartment.is_active,
          }),
          performedBy,
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    return updatedDepartment;
  }

  // Records are archived, never hard-deleted (AGENTS.md §5).
  async function archive(id, performedBy) {
    const deptRes = await pool.query('SELECT id, name FROM departments WHERE id = $1 AND archived_at IS NULL', [id]);
    if (!deptRes.rows.length) return null;

    // Every table with a FK back to departments (divisions, sub_units,
    // plantilla_positions, employees x2) is RESTRICT — check each and
    // return a specific, actionable message instead of letting the raw
    // Postgres constraint error surface to the UI.
    const [divs, subs, items, officials, deployed, legacy] = await Promise.all([
      pool.query('SELECT COUNT(*)::int n FROM divisions WHERE department_id = $1 AND archived_at IS NULL', [id]),
      pool.query('SELECT COUNT(*)::int n FROM sub_units WHERE department_id = $1', [id]),
      pool.query('SELECT COUNT(*)::int n FROM plantilla_positions WHERE plantilla_department_id = $1 AND archived_at IS NULL', [id]),
      pool.query('SELECT COUNT(*)::int n FROM employees WHERE official_department_id = $1', [id]),
      pool.query('SELECT COUNT(*)::int n FROM employees WHERE deployed_department_id = $1', [id]),
      pool.query('SELECT COUNT(*)::int n FROM employees WHERE department = (SELECT name FROM departments WHERE id = $1)', [id]),
    ]);
    if (divs.rows[0].n > 0) {
      throw createError(`Cannot archive: ${divs.rows[0].n} division(s) still belong to this department. Archive or reassign them first.`, 409);
    }
    if (subs.rows[0].n > 0) {
      throw createError(`Cannot archive: ${subs.rows[0].n} sub unit(s) still belong to this department. Archive or reassign them first.`, 409);
    }
    if (items.rows[0].n > 0) {
      throw createError(`Cannot archive: ${items.rows[0].n} plantilla item(s) are still assigned to this department. Reassign or archive them first.`, 409);
    }
    if (officials.rows[0].n > 0 || deployed.rows[0].n > 0 || legacy.rows[0].n > 0) {
      const count = Math.max(officials.rows[0].n, deployed.rows[0].n, legacy.rows[0].n);
      throw createError(`Cannot archive: ${count} employee(s) are officially assigned or deployed to this department. Reassign them first.`, 409);
    }

    const result = await pool.query(
      'UPDATE departments SET archived_at = NOW(), archived_by = $2 WHERE id = $1 AND archived_at IS NULL RETURNING *',
      [id, performedBy]
    );
    if (result.rows.length === 0) return null;

    const deletedDepartment = result.rows[0];
    try {
      await pool.query(
        `INSERT INTO audit_trail
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [null, 'DEPARTMENT_ARCHIVED', 'department', deletedDepartment.id.toString(),
          JSON.stringify({ code: deletedDepartment.code, name: deletedDepartment.name }), performedBy]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    return { message: 'Department archived successfully.' };
  }

  return { list, listEmployees, getById, create, update, archive };
}

function createError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createDepartmentService };
