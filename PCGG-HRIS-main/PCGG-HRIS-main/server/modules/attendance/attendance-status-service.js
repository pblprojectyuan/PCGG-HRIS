// Attendance statuses (DTR remarks). The five system statuses are seeded by
// add-attendance-statuses.sql and are permanent; HR may add more and
// deactivate the ones it added. Nothing is ever deleted.
const HR_ROLES = ['Super Administrator', 'HR Administrator'];

// "Late" is a derived value kept on legacy attendance rows; it is not a status
// HR can create (a late arrival still reads "Present" on the DTR).
const RESERVED_NAMES = ['late'];

function slugCode(name) {
  return name.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

const COLUMNS = 'id, code, name, description, sort_order, is_system, is_active, created_by, created_at';
const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 /&-]*$/;
const LEGACY_STATUSES = ['Present', 'Late', 'Absent'];

function createAttendanceStatusService(pool) {
  async function audit(action, entityId, details, user) {
    try {
      await pool.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, 'attendance_status', $3, $4, $5, NOW())`,
        [user.emp_id, action, String(entityId), JSON.stringify(details), user.emp_id]
      );
    } catch (error) {
      console.error('Error logging audit trail:', error);
    }
  }

  // Each row also says how many attendance records carry the status (archived rows excluded).
  async function list({ includeInactive = false } = {}) {
    const result = await pool.query(
      `SELECT s.id, s.code, s.name, s.description, s.sort_order, s.is_system, s.is_active, s.created_by, s.created_at,
              (SELECT COUNT(*) FROM attendance a WHERE a.status = s.name AND a.archived_at IS NULL) AS record_count
         FROM attendance_statuses s
        ${includeInactive ? '' : 'WHERE s.is_active = TRUE'}
        ORDER BY s.sort_order, s.name`
    );
    return result.rows.map(row => ({ ...row, record_count: Number(row.record_count) || 0 }));
  }

  function checkName(raw) {
    const name = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
    if (name.length < 2 || name.length > 20) throw createError('Status name must be 2 to 20 characters.', 400);
    if (!NAME_PATTERN.test(name)) {
      throw createError('Status name can only use letters, numbers, spaces, hyphens, slashes and &.', 400);
    }
    if (RESERVED_NAMES.includes(name.toLowerCase())) {
      throw createError('"Late" is calculated automatically and cannot be added as a status.', 400);
    }
    return name;
  }

  function checkSortOrder(value) {
    if (value === undefined || value === null || value === '') return undefined;
    const number = Number(value);
    if (!Number.isInteger(number) || number < 0 || number > 9999) {
      throw createError('Sort order must be a whole number from 0 to 9999.', 400);
    }
    return number;
  }

  async function create(user, body = {}) {
    if (!HR_ROLES.includes(user.role)) throw createError('Only HR can add attendance statuses.', 403);
    const name = checkName(body.name);
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    if (description.length > 200) throw createError('Description must be 200 characters or fewer.', 400);
    const sortOrder = checkSortOrder(body.sort_order);
    const code = slugCode(name);
    const duplicate = `A status named "${name}" already exists.`;
    try {
      const result = await pool.query(
        `INSERT INTO attendance_statuses (code, name, description, sort_order, created_by)
         VALUES ($1, $2, $3, COALESCE($4, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM attendance_statuses)), $5)
         ON CONFLICT DO NOTHING
         RETURNING ${COLUMNS}`,
        [code, name, description || null, sortOrder ?? null, user.emp_id]
      );
      if (!result.rows.length) throw createError(duplicate, 409);
      await audit('ATTENDANCE_STATUS_ADDED', result.rows[0].id, { name, code }, user);
      return { ...result.rows[0], record_count: 0 };
    } catch (error) {
      if (error.code === '23505') throw createError(duplicate, 409);
      throw error;
    }
  }

  // Edit a status. The five standard statuses keep their name and stay active (the DTR and payroll
  // rules refer to them by name); their description and order can still be changed. A rename of an
  // HR-added status is carried over to the attendance records that already use it.
  async function update(user, id, body = {}) {
    if (!HR_ROLES.includes(user.role)) throw createError('Only HR can change attendance statuses.', 403);
    const found = await pool.query(`SELECT ${COLUMNS} FROM attendance_statuses WHERE id = $1`, [id]);
    const before = found.rows[0];
    if (!before) return null;

    const changes = {};
    if (body.name !== undefined) {
      const name = checkName(body.name);
      if (name !== before.name) {
        if (before.is_system) throw createError('The standard statuses cannot be renamed.', 409);
        changes.name = name;
      }
    }
    if (body.description !== undefined) {
      const description = typeof body.description === 'string' ? body.description.trim() : '';
      if (description.length > 200) throw createError('Description must be 200 characters or fewer.', 400);
      changes.description = description || null;
    }
    const sortOrder = checkSortOrder(body.sort_order);
    if (sortOrder !== undefined) changes.sort_order = sortOrder;
    if (body.is_active !== undefined) {
      if (typeof body.is_active !== 'boolean') throw createError('is_active must be true or false.', 400);
      if (body.is_active === false && before.is_system) throw createError('The standard statuses cannot be deactivated.', 409);
      changes.is_active = body.is_active;
    }

    const client = await pool.connect();
    let after;
    try {
      await client.query('BEGIN');
      const result = await client.query(
        `UPDATE attendance_statuses
            SET name = COALESCE($2, name),
                description = CASE WHEN $3::boolean THEN $4 ELSE description END,
                sort_order = COALESCE($5, sort_order),
                is_active = COALESCE($6, is_active),
                updated_at = NOW()
          WHERE id = $1
          RETURNING ${COLUMNS}`,
        [id, changes.name ?? null, 'description' in changes, changes.description ?? null,
          changes.sort_order ?? null, changes.is_active ?? null]
      );
      after = result.rows[0];
      if (changes.name) {
        await client.query('UPDATE attendance SET status = $2 WHERE status = $1', [before.name, changes.name]);
      }
      await client.query('COMMIT');
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch { /* connection already gone */ }
      if (error.code === '23505') throw createError(`A status named "${changes.name}" already exists.`, 409);
      throw error;
    } finally {
      client.release();
    }
    const count = await pool.query('SELECT COUNT(*) AS count FROM attendance WHERE status = $1 AND archived_at IS NULL', [after.name]);
    await audit('ATTENDANCE_STATUS_UPDATED', id, { before: { name: before.name, description: before.description, sort_order: before.sort_order, is_active: before.is_active }, after: { name: after.name, description: after.description, sort_order: after.sort_order, is_active: after.is_active } }, user);
    return { ...after, record_count: Number(count.rows[0]?.count) || 0 };
  }

  async function setActive(user, id, isActive) {
    if (!HR_ROLES.includes(user.role)) throw createError('Only HR can change attendance statuses.', 403);
    if (typeof isActive !== 'boolean') throw createError('is_active must be true or false.', 400);
    const found = await pool.query('SELECT id, name, is_system, is_active FROM attendance_statuses WHERE id = $1', [id]);
    const row = found.rows[0];
    if (!row) return null;
    if (row.is_system) throw createError('The standard statuses cannot be deactivated.', 409);
    const result = await pool.query(
      `UPDATE attendance_statuses SET is_active = $2, updated_at = NOW() WHERE id = $1
       RETURNING id, name, description, is_system, is_active, created_by, created_at`,
      [id, isActive]
    );
    await audit(isActive ? 'ATTENDANCE_STATUS_ACTIVATED' : 'ATTENDANCE_STATUS_DEACTIVATED', id, { name: row.name }, user);
    return result.rows[0];
  }

  // Returns the stored spelling of a status HR may assign, or null if it is not allowed.
  async function resolveAssignable(name) {
    if (typeof name !== 'string' || !name.trim()) return null;
    const legacy = LEGACY_STATUSES.find(item => item.toLowerCase() === name.trim().toLowerCase());
    if (legacy) return legacy;
    const result = await pool.query(
      'SELECT name FROM attendance_statuses WHERE LOWER(name) = LOWER($1) AND is_active = TRUE',
      [name.trim()]
    );
    return result.rows[0]?.name || null;
  }

  return { list, create, update, setActive, resolveAssignable };
}

function createError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createAttendanceStatusService, LEGACY_STATUSES };
