// Attendance statuses (DTR remarks). The five system statuses are seeded by
// add-attendance-statuses.sql and are permanent; HR may add more and
// deactivate the ones it added. Nothing is ever deleted.
const HR_ROLES = ['Super Administrator', 'HR Administrator'];

// "Late" is a derived value kept on legacy attendance rows; it is not a status
// HR can create (a late arrival still reads "Present" on the DTR).
const RESERVED_NAMES = ['late'];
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

  async function list({ includeInactive = false } = {}) {
    const result = await pool.query(
      `SELECT id, name, description, is_system, is_active, created_by, created_at
         FROM attendance_statuses
        ${includeInactive ? '' : 'WHERE is_active = TRUE'}
        ORDER BY is_system DESC, id ASC`
    );
    return result.rows;
  }

  async function create(user, body = {}) {
    if (!HR_ROLES.includes(user.role)) throw createError('Only HR can add attendance statuses.', 403);
    const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : '';
    const description = typeof body.description === 'string' ? body.description.trim() : '';
    if (name.length < 2 || name.length > 20) throw createError('Status name must be 2 to 20 characters.', 400);
    if (!NAME_PATTERN.test(name)) {
      throw createError('Status name can only use letters, numbers, spaces, hyphens, slashes and &.', 400);
    }
    if (RESERVED_NAMES.includes(name.toLowerCase())) {
      throw createError('"Late" is calculated automatically and cannot be added as a status.', 400);
    }
    if (description.length > 200) throw createError('Description must be 200 characters or fewer.', 400);
    const result = await pool.query(
      `INSERT INTO attendance_statuses (name, description, created_by)
       VALUES ($1, $2, $3)
       ON CONFLICT DO NOTHING
       RETURNING id, name, description, is_system, is_active, created_by, created_at`,
      [name, description || null, user.emp_id]
    );
    if (!result.rows.length) throw createError(`A status named "${name}" already exists.`, 409);
    await audit('ATTENDANCE_STATUS_ADDED', result.rows[0].id, { name }, user);
    return result.rows[0];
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

  return { list, create, setActive, resolveAssignable };
}

function createError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createAttendanceStatusService, LEGACY_STATUSES };
