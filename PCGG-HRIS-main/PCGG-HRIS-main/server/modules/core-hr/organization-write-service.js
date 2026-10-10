function createOrganizationWriteService(pool) {
  async function createDivision({ name, code, department_id } = {}) {
    if (!name || !department_id) throw createError('name and department_id are required.');
    const { rows } = await pool.query(`
      INSERT INTO divisions (department_id, name, code)
      VALUES ($1, $2, $3) RETURNING *
    `, [department_id, name, code || null]);
    return rows[0];
  }

  // Records are archived, never hard-deleted (AGENTS.md §5).
  async function archiveDivision(rawId, performedBy) {
    const divId = parseInt(rawId, 10);
    if (isNaN(divId)) throw createError('Invalid division id.');

    const { rows: divRows } = await pool.query('SELECT id, name FROM divisions WHERE id = $1 AND archived_at IS NULL', [divId]);
    if (!divRows.length) return null;

    const [subs, items, officials, deployed] = await Promise.all([
      pool.query('SELECT COUNT(*)::int n FROM sub_units WHERE division_id = $1', [divId]),
      pool.query('SELECT COUNT(*)::int n FROM plantilla_positions WHERE plantilla_division_id = $1 AND archived_at IS NULL', [divId]),
      pool.query('SELECT COUNT(*)::int n FROM employees WHERE official_division_id = $1', [divId]),
      pool.query('SELECT COUNT(*)::int n FROM employees WHERE deployed_division_id = $1', [divId]),
    ]);
    if (subs.rows[0].n > 0) {
      throw createError(`Cannot archive: ${subs.rows[0].n} sub unit(s) still belong to this division. Archive or reassign them first.`, 409);
    }
    if (items.rows[0].n > 0) {
      throw createError(`Cannot archive: ${items.rows[0].n} plantilla item(s) are still assigned to this division. Reassign or archive them first.`, 409);
    }
    if (officials.rows[0].n > 0 || deployed.rows[0].n > 0) {
      const n = Math.max(officials.rows[0].n, deployed.rows[0].n);
      throw createError(`Cannot archive: ${n} employee(s) are officially assigned or deployed to this division. Reassign them first.`, 409);
    }

    await pool.query(
      'UPDATE divisions SET archived_at = NOW(), archived_by = $2 WHERE id = $1 AND archived_at IS NULL',
      [divId, performedBy]
    );
    return { message: `Division "${divRows[0].name}" archived.` };
  }

  return { createDivision, archiveDivision };
}

function createError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createOrganizationWriteService };
