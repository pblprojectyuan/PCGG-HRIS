const EMPLOYMENT_TYPE_MANAGE_ROLES = ['Super Administrator', 'HR Administrator'];

function slugCode(name) {
  return name.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

function createEmploymentTypeService(pool) {
  async function logAudit(user, action, id, oldValue, newValue) {
    try {
      await pool.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
        [
          user.emp_id,
          action,
          'employment_type',
          String(id),
          oldValue ? JSON.stringify(oldValue) : null,
          newValue ? JSON.stringify(newValue) : null,
          user.emp_id,
        ]
      );
    } catch (auditErr) {
      console.error('Audit trail error (employment type):', auditErr.message);
    }
  }

  async function list(filters = {}) {
    const { is_active } = filters;
    const params = [];
    let where = '';
    if (is_active !== undefined) {
      params.push(is_active === 'true');
      where = ` WHERE et.is_active = $${params.length}`;
    }

    const result = await pool.query(`
      SELECT et.*,
             COUNT(DISTINCT p.id)     AS position_count,
             COUNT(DISTINCT e.emp_id) AS employee_count
      FROM employment_types et
      LEFT JOIN positions p ON p.employment_type_id = et.id
      LEFT JOIN employees e ON e.position_id = p.id AND e.status = 'Active'
      ${where}
      GROUP BY et.id
      ORDER BY et.sort_order, et.name
    `, params);
    return result.rows;
  }

  async function getById(id) {
    const result = await pool.query('SELECT * FROM employment_types WHERE id = $1', [id]);
    return result.rows[0] || null;
  }

  async function create(user, data = {}) {
    const { name, code, description, sort_order } = data;
    const finalName = name.trim();
    const finalCode = (code && code.trim()) ? slugCode(code) : slugCode(finalName);
    const duplicateMessage = `An employment type named "${finalName}" already exists.`;

    try {
      const dup = await pool.query(
        'SELECT id FROM employment_types WHERE LOWER(name) = LOWER($1) OR code = $2',
        [finalName, finalCode]
      );
      if (dup.rows.length > 0) throw createError(duplicateMessage, 400);

      const result = await pool.query(
        `INSERT INTO employment_types (code, name, description, sort_order)
         VALUES ($1, $2, $3, COALESCE($4, 0))
         RETURNING *`,
        [finalCode, finalName, description || null, sort_order]
      );

      await logAudit(user, 'CREATE_EMPLOYMENT_TYPE', result.rows[0].id, null, result.rows[0]);
      return result.rows[0];
    } catch (err) {
      if (err.code === '23505') throw createError(duplicateMessage, 400);
      throw err;
    }
  }

  async function update(user, id, data = {}) {
    const { name, description, sort_order, is_active } = data;

    const existing = await pool.query('SELECT * FROM employment_types WHERE id = $1', [id]);
    if (existing.rows.length === 0) throw createError('Employment type not found.', 404);
    const before = existing.rows[0];

    if (name !== undefined) {
      if (!name.trim()) throw createError('Employment type name cannot be empty.', 400);
      const dup = await pool.query(
        'SELECT id FROM employment_types WHERE LOWER(name) = LOWER($1) AND id != $2',
        [name.trim(), id]
      );
      if (dup.rows.length > 0) {
        throw createError(`An employment type named "${name.trim()}" already exists.`, 400);
      }
    }

    // Deactivating a type that positions still use would silently break
    // the employee dropdowns, so block it.
    if (is_active === false && before.is_active) {
      const inUse = await pool.query(
        'SELECT COUNT(*) AS count FROM positions WHERE employment_type_id = $1 AND is_active = TRUE',
        [id]
      );
      if (parseInt(inUse.rows[0].count) > 0) {
        throw createError(
          `Cannot deactivate "${before.name}" because ${inUse.rows[0].count} active position(s) still use it. Reassign those positions first.`,
          400
        );
      }
    }

    const result = await pool.query(
      `UPDATE employment_types
       SET name        = COALESCE($2, name),
           description = COALESCE($3, description),
           sort_order  = COALESCE($4, sort_order),
           is_active   = COALESCE($5, is_active),
           updated_at  = NOW()
       WHERE id = $1
       RETURNING *`,
      [id, name ? name.trim() : null, description, sort_order, is_active]
    );

    const after = result.rows[0];

    // Keep the denormalised employees.employee_type in sync on rename.
    if (after.name !== before.name) {
      await pool.query(
        `UPDATE employees e
         SET employee_type = $2, updated_at = NOW()
         FROM positions p
         WHERE e.position_id = p.id AND p.employment_type_id = $1`,
        [id, after.name]
      );
    }

    await logAudit(user, 'UPDATE_EMPLOYMENT_TYPE', id, before, after);
    return after;
  }

  // Hard delete retained unchanged from the original route (blocked while referenced).
  async function remove(user, id) {
    const existing = await pool.query('SELECT * FROM employment_types WHERE id = $1', [id]);
    if (existing.rows.length === 0) throw createError('Employment type not found.', 404);

    const inUse = await pool.query(
      'SELECT COUNT(*) AS count FROM positions WHERE employment_type_id = $1',
      [id]
    );
    if (parseInt(inUse.rows[0].count) > 0) {
      throw createError(
        `Cannot delete "${existing.rows[0].name}" because ${inUse.rows[0].count} position(s) are assigned to it. Reassign those positions before deleting, or deactivate this type instead.`,
        400
      );
    }

    await pool.query('DELETE FROM employment_types WHERE id = $1', [id]);
    await logAudit(user, 'DELETE_EMPLOYMENT_TYPE', id, existing.rows[0], null);
  }

  return { list, getById, create, update, remove };
}

function createError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createEmploymentTypeService, EMPLOYMENT_TYPE_MANAGE_ROLES, slugCode };
