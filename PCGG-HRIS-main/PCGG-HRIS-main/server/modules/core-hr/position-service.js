const POSITION_MANAGE_ROLES = ['Super Administrator', 'HR Administrator'];
const POSITION_LIST_ROLES = ['Super Administrator', 'HR Administrator', 'Payroll Officer', 'Department Supervisor'];

function createPositionService(pool) {
  async function audit(user, action, entityId, oldValue, newValue) {
    try {
      await pool.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
        [user.emp_id, action, 'position', entityId, oldValue, newValue, user.emp_id]
      );
    } catch (auditErr) {
      console.error('Audit trail error:', auditErr);
    }
  }

  // Returns true if the change would create a circular reporting line.
  // On any error it conservatively assumes a cycle.
  async function checkCircularReporting(positionId, reportsToId) {
    try {
      if (positionId === reportsToId) return true;

      let currentId = reportsToId;
      const visited = new Set();

      while (currentId) {
        if (visited.has(currentId)) return true;
        visited.add(currentId);

        if (currentId.toString() === positionId.toString()) return true;

        const result = await pool.query(
          'SELECT reports_to_position_id FROM positions WHERE id = $1',
          [currentId]
        );

        if (result.rows.length === 0 || !result.rows[0].reports_to_position_id) return false;

        currentId = result.rows[0].reports_to_position_id;
      }

      return false;
    } catch (err) {
      console.error('Error checking circular reporting:', err);
      return true;
    }
  }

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

  async function getHierarchy() {
    const result = await pool.query(`
      SELECT p.*, 
             sg.grade, sg.step, sg.monthly_salary,
             COUNT(e.emp_id) as employee_count
      FROM positions p
      JOIN salary_grades sg ON p.salary_grade_id = sg.id
      LEFT JOIN employees e ON e.position_id = p.id AND e.status = 'Active'
      GROUP BY p.id, sg.grade, sg.step, sg.monthly_salary
      ORDER BY p.title ASC
    `);

    const positions = result.rows;
    const positionMap = {};
    const rootPositions = [];

    positions.forEach(pos => {
      positionMap[pos.id] = { ...pos, children: [] };
    });

    positions.forEach(pos => {
      if (pos.reports_to_position_id) {
        const parent = positionMap[pos.reports_to_position_id];
        if (parent) {
          parent.children.push(positionMap[pos.id]);
        } else {
          // Parent not found, treat as root
          rootPositions.push(positionMap[pos.id]);
        }
      } else {
        rootPositions.push(positionMap[pos.id]);
      }
    });

    return rootPositions;
  }

  async function getById(id) {
    const result = await pool.query(`
      SELECT p.*, 
             sg.grade, sg.step, sg.monthly_salary,
             COUNT(e.emp_id) as employee_count,
             rp.title as reports_to_title,
             rp.id as reports_to_id,
             et.name as employment_type
      FROM positions p
      JOIN salary_grades sg ON p.salary_grade_id = sg.id
      LEFT JOIN employees e ON e.position_id = p.id AND e.status = 'Active'
      LEFT JOIN positions rp ON p.reports_to_position_id = rp.id
      LEFT JOIN employment_types et ON p.employment_type_id = et.id
      WHERE p.id = $1
      GROUP BY p.id, sg.grade, sg.step, sg.monthly_salary, rp.title, rp.id, et.name
    `, [id]);
    return result.rows[0] || null;
  }

  async function listEmployees(id) {
    const result = await pool.query(`
      SELECT e.emp_id, e.first_name, e.last_name, e.step,
             sg.grade, sg.monthly_salary
      FROM employees e
      JOIN salary_grades sg ON e.salary_grade_id = sg.id
      WHERE e.position_id = $1 AND e.status = 'Active'
      ORDER BY e.last_name ASC, e.first_name ASC
    `, [id]);
    return result.rows;
  }

  async function assertEmploymentTypeActive(employmentTypeId) {
    const typeCheck = await pool.query(
      'SELECT id FROM employment_types WHERE id = $1 AND is_active = TRUE',
      [employmentTypeId]
    );
    if (typeCheck.rows.length === 0) {
      throw createError(`The selected employment type (ID: ${employmentTypeId}) does not exist or is inactive. Please select a valid employment type from the list.`, 400);
    }
  }

  async function assertSalaryGradeExists(salaryGradeId) {
    const gradeCheck = await pool.query('SELECT id FROM salary_grades WHERE id = $1', [salaryGradeId]);
    if (gradeCheck.rows.length === 0) {
      throw createError(`The selected salary grade (ID: ${salaryGradeId}) does not exist in the system. Please select a valid salary grade from the list.`, 400);
    }
  }

  async function assertSupervisorExists(positionId) {
    const reportsToCheck = await pool.query('SELECT id FROM positions WHERE id = $1', [positionId]);
    if (reportsToCheck.rows.length === 0) {
      throw createError(`The selected supervisor position (ID: ${positionId}) does not exist. Please select a valid position from the list.`, 400);
    }
  }

  async function create(user, data = {}) {
    const {
      title,
      salary_grade_id,
      department,
      education_requirement,
      eligibility_requirement,
      reports_to_position_id,
      position_level,
      employment_type_id,
    } = data;

    try {
      const titleCheck = await pool.query(
        'SELECT id FROM positions WHERE LOWER(title) = LOWER($1)',
        [title.trim()]
      );
      if (titleCheck.rows.length > 0) {
        throw createError(`A position with the title "${title.trim()}" already exists. Please use a unique position title.`, 400);
      }

      await assertSalaryGradeExists(salary_grade_id);
      if (reports_to_position_id) await assertSupervisorExists(reports_to_position_id);
      if (employment_type_id) await assertEmploymentTypeActive(employment_type_id);

      const result = await pool.query(`
        INSERT INTO positions (
          title, salary_grade_id, department, education_requirement, 
          eligibility_requirement, reports_to_position_id, position_level, employment_type_id
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        RETURNING *
      `, [
        title.trim(),
        salary_grade_id,
        department,
        education_requirement,
        eligibility_requirement,
        reports_to_position_id,
        position_level,
        employment_type_id || null,
      ]);

      await audit(
        user,
        'CREATE_POSITION',
        result.rows[0].id,
        null,
        JSON.stringify({ title, salary_grade_id, department, position_level })
      );

      return result.rows[0];
    } catch (err) {
      if (err.code === '23505') {
        throw createError(`A position with the title "${title.trim()}" already exists. Please use a unique position title.`, 400);
      }
      throw err;
    }
  }

  async function update(user, id, data = {}) {
    const {
      title,
      salary_grade_id,
      department,
      education_requirement,
      eligibility_requirement,
      reports_to_position_id,
      position_level,
      is_active,
      employment_type_id,
    } = data;

    try {
      const existingPosition = await pool.query('SELECT * FROM positions WHERE id = $1', [id]);
      if (existingPosition.rows.length === 0) {
        throw createError('The position you are trying to update does not exist. It may have been deleted.', 404);
      }
      const existing = existingPosition.rows[0];

      if (title) {
        if (!title.trim()) {
          throw createError('Position title cannot be empty or contain only whitespace. Please enter a valid position title.', 400);
        }

        const titleCheck = await pool.query(
          'SELECT id FROM positions WHERE LOWER(title) = LOWER($1) AND id != $2',
          [title.trim(), id]
        );
        if (titleCheck.rows.length > 0) {
          throw createError(`A position with the title "${title.trim()}" already exists. Please use a unique position title.`, 400);
        }
      }

      if (salary_grade_id) await assertSalaryGradeExists(salary_grade_id);

      if (reports_to_position_id !== undefined && reports_to_position_id !== null) {
        await assertSupervisorExists(reports_to_position_id);

        // Prevent circular reporting relationships
        if (await checkCircularReporting(id, reports_to_position_id)) {
          throw createError('This change would create a circular reporting relationship (a position cannot report to itself or its subordinates). Please select a different supervisor position.', 400);
        }
      }

      if (employment_type_id) await assertEmploymentTypeActive(employment_type_id);

      const result = await pool.query(`
        UPDATE positions 
        SET title = COALESCE($2, title),
            salary_grade_id = COALESCE($3, salary_grade_id),
            department = COALESCE($4, department),
            education_requirement = COALESCE($5, education_requirement),
            eligibility_requirement = COALESCE($6, eligibility_requirement),
            reports_to_position_id = $7,
            position_level = COALESCE($8, position_level),
            is_active = COALESCE($9, is_active),
            employment_type_id = COALESCE($10, employment_type_id),
            updated_at = NOW()
        WHERE id = $1
        RETURNING *
      `, [
        id,
        title ? title.trim() : null,
        salary_grade_id,
        department,
        education_requirement,
        eligibility_requirement,
        reports_to_position_id !== undefined ? reports_to_position_id : existing.reports_to_position_id,
        position_level,
        is_active,
        employment_type_id,
      ]);

      // Employment type belongs to the plantilla position, so cascade the change
      // to every employee currently occupying it.
      if (employment_type_id && employment_type_id !== existing.employment_type_id) {
        await pool.query(
          `UPDATE employees e
           SET employee_type = et.name, updated_at = NOW()
           FROM employment_types et
           WHERE et.id = $2 AND e.position_id = $1`,
          [id, employment_type_id]
        );
      }

      const updated = result.rows[0];
      await audit(
        user,
        'UPDATE_POSITION',
        id,
        JSON.stringify({
          title: existing.title,
          salary_grade_id: existing.salary_grade_id,
          department: existing.department,
          position_level: existing.position_level,
          is_active: existing.is_active,
        }),
        JSON.stringify({
          title: updated.title,
          salary_grade_id: updated.salary_grade_id,
          department: updated.department,
          position_level: updated.position_level,
          is_active: updated.is_active,
        })
      );

      return updated;
    } catch (err) {
      if (err.code === '23505') {
        throw createError(`A position with the title "${title ? title.trim() : 'this name'}" already exists. Please use a unique position title.`, 400);
      }
      throw err;
    }
  }

  // Hard delete retained unchanged from the original route (out of scope to convert to archive).
  async function remove(user, id) {
    const empCheck = await pool.query(
      'SELECT COUNT(*) as count FROM employees WHERE position_id = $1',
      [id]
    );
    if (parseInt(empCheck.rows[0].count) > 0) {
      throw createError(`Cannot delete this position because ${empCheck.rows[0].count} employee(s) are currently assigned to it. Please reassign these employees to a different position before deleting.`, 400);
    }

    const promoCheck = await pool.query(
      'SELECT COUNT(*) as count FROM promotion_requirements WHERE from_position_id = $1 OR to_position_id = $1',
      [id]
    );
    if (parseInt(promoCheck.rows[0].count) > 0) {
      throw createError(`Cannot delete this position because it is referenced by ${promoCheck.rows[0].count} promotion track(s). Please remove these promotion tracks before deleting the position.`, 400);
    }

    const positionResult = await pool.query('SELECT title FROM positions WHERE id = $1', [id]);
    if (positionResult.rows.length === 0) {
      throw createError('The position you are trying to delete does not exist. It may have already been deleted.', 404);
    }
    const positionTitle = positionResult.rows[0].title;

    await pool.query('DELETE FROM positions WHERE id = $1', [id]);

    await audit(user, 'DELETE_POSITION', id, JSON.stringify({ title: positionTitle }), null);
  }

  return { list, getHierarchy, getById, listEmployees, create, update, remove };
}

function createError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createPositionService, POSITION_MANAGE_ROLES, POSITION_LIST_ROLES };
