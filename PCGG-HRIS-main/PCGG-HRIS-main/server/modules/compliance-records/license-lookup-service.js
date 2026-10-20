/**
 * Shared service for the admin-managed License Type / Issuing Authority lookup lists.
 *
 * @param {object} pool
 * @param {object} cfg
 * @param {string} cfg.table        - Table name (trusted constant, never user input)
 * @param {string} cfg.label        - Human readable singular label for messages
 * @param {string} cfg.usageColumn  - employee_licenses column that stores this value (by name)
 * @param {string[]} cfg.extraFields - Additional editable columns beyond the shared ones
 */
function createLicenseLookupService(pool, { table, label, usageColumn, extraFields = [] }) {
  const editable = ['name', 'description', 'sort_order', 'is_active', ...extraFields];

  async function logAudit(user, action, id, oldValue, newValue) {
    try {
      await pool.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
        [
          user.emp_id,
          action,
          table,
          String(id),
          oldValue ? JSON.stringify(oldValue) : null,
          newValue ? JSON.stringify(newValue) : null,
          user.emp_id
        ]
      );
    } catch (auditErr) {
      console.error(`Audit trail error (${table}):`, auditErr.message);
    }
  }

  // List with usage counts
  async function list(filters = {}) {
    const { is_active } = filters;
    const params = [];
    let where = '';
    if (is_active !== undefined) {
      params.push(is_active === 'true');
      where = ` WHERE t.is_active = $${params.length}`;
    }

    const result = await pool.query(`
      SELECT t.*, COUNT(el.id) AS usage_count
      FROM ${table} t
      LEFT JOIN employee_licenses el ON el.${usageColumn} = t.name
      ${where}
      GROUP BY t.id
      ORDER BY t.sort_order, t.name
    `, params);

    return result.rows;
  }

  async function create(user, body = {}) {
    const { name } = body;
    if (!name || !name.trim()) {
      throw createError(`${label} name is required.`, 400);
    }

    try {
      const cols = ['name'];
      const values = [name.trim()];
      for (const field of editable) {
        if (field !== 'name' && body[field] !== undefined) {
          cols.push(field);
          values.push(body[field]);
        }
      }

      const placeholders = values.map((_, i) => `$${i + 1}`).join(', ');
      const result = await pool.query(
        `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders}) RETURNING *`,
        values
      );

      await logAudit(user, `CREATE_${table.toUpperCase()}`, result.rows[0].id, null, result.rows[0]);
      return result.rows[0];
    } catch (err) {
      if (err.code === '23505') {
        throw createError(`A ${label.toLowerCase()} named "${name.trim()}" already exists.`, 400);
      }
      throw err;
    }
  }

  async function update(user, id, body = {}) {
    try {
      const existing = await pool.query(`SELECT * FROM ${table} WHERE id = $1`, [id]);
      if (existing.rows.length === 0) {
        throw createError(`${label} not found.`, 404);
      }
      const before = existing.rows[0];

      if (body.name !== undefined && !body.name.trim()) {
        throw createError(`${label} name cannot be empty.`, 400);
      }

      const sets = [];
      const values = [id];
      for (const field of editable) {
        if (body[field] !== undefined) {
          values.push(field === 'name' ? body[field].trim() : body[field]);
          sets.push(`${field} = $${values.length}`);
        }
      }

      if (!sets.length) return before;
      sets.push('updated_at = NOW()');

      const result = await pool.query(
        `UPDATE ${table} SET ${sets.join(', ')} WHERE id = $1 RETURNING *`,
        values
      );
      const after = result.rows[0];

      // Licence records store the value by name, so keep them in sync on rename.
      if (after.name !== before.name) {
        await pool.query(
          `UPDATE employee_licenses SET ${usageColumn} = $2, updated_at = NOW() WHERE ${usageColumn} = $1`,
          [before.name, after.name]
        );
      }

      await logAudit(user, `UPDATE_${table.toUpperCase()}`, id, before, after);
      return after;
    } catch (err) {
      if (err.code === '23505') {
        throw createError(`A ${label.toLowerCase()} with that name already exists.`, 400);
      }
      throw err;
    }
  }

  // NOTE: hard delete preserved from the original route (out of scope to convert);
  // blocked while referenced by licence records.
  async function remove(user, id) {
    const existing = await pool.query(`SELECT * FROM ${table} WHERE id = $1`, [id]);
    if (existing.rows.length === 0) {
      throw createError(`${label} not found.`, 404);
    }

    const inUse = await pool.query(
      `SELECT COUNT(*) AS count FROM employee_licenses WHERE ${usageColumn} = $1`,
      [existing.rows[0].name]
    );
    if (parseInt(inUse.rows[0].count) > 0) {
      throw createError(
        `Cannot delete "${existing.rows[0].name}" because ${inUse.rows[0].count} licence record(s) use it. Reassign those records first, or deactivate this entry instead.`,
        400
      );
    }

    await pool.query(`DELETE FROM ${table} WHERE id = $1`, [id]);
    await logAudit(user, `DELETE_${table.toUpperCase()}`, id, existing.rows[0], null);
  }

  return { list, create, update, remove };
}

function createError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createLicenseLookupService };
