const ADMIN_ROLES = ['Super Administrator', 'HR Administrator'];
const { canReviewRequest } = require('./request-review-policy');

function createPassSlipService(pool) {
  async function audit(sql, params) {
    try {
      await pool.query(sql, params);
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }
  }

  async function listPassSlips(user, filters = {}) {
    let query = `
      SELECT
        ps.*,
        e.first_name || ' ' || e.last_name AS employee_name,
        e.department,
        a.first_name || ' ' || a.last_name AS approver_name
      FROM pass_slips ps
      JOIN employees e ON ps.emp_id = e.emp_id
      LEFT JOIN employees a ON ps.approved_by = a.emp_id
    `;
    const params = [];
    let paramCount = 0;

    // Scope by role
    if (user.role === 'Department Supervisor') {
      paramCount++;
      query += ` WHERE e.department = $${paramCount}`;
      params.push(user.department);
    } else if (!ADMIN_ROLES.includes(user.role)) {
      // Regular employee: see only own requests
      paramCount++;
      query += ` WHERE ps.emp_id = $${paramCount}`;
      params.push(user.emp_id);
    } else {
      query += ' WHERE 1=1';
    }

    if (filters.date_from) {
      paramCount++;
      query += ` AND ps.date >= $${paramCount}`;
      params.push(filters.date_from);
    }

    if (filters.date_to) {
      paramCount++;
      query += ` AND ps.date <= $${paramCount}`;
      params.push(filters.date_to);
    }

    if (filters.status) {
      paramCount++;
      query += ` AND ps.status = $${paramCount}`;
      params.push(filters.status);
    }

    query += ' ORDER BY ps.date DESC';

    const result = await pool.query(query, params);
    return result.rows.map(slip => ({ ...slip, can_review: canReviewRequest(user, slip, true) }));
  }

  async function createPassSlip(user, data = {}) {
    const { emp_id, date, time_out, time_in, destination, purpose, remarks } = data;

    // Ownership check: non-admin cannot file for another employee
    if (user.emp_id !== emp_id && !ADMIN_ROLES.includes(user.role)) {
      throw createError('Access denied.', 403);
    }

    if (!date) throw createError('date is required.', 400);
    if (!time_out) throw createError('time_out is required.', 400);
    if (!time_in) throw createError('time_in is required.', 400);
    if (!purpose) throw createError('purpose is required.', 400);
    if (time_in <= time_out) throw createError('time_in must be later than time_out.', 400);

    try {
      // "Today" comes from the database so the check does not depend on the
      // server process timezone (the rest of the app uses CURRENT_DATE/NOW() too).
      // Only the date is restricted: a slip filed for today may record a trip
      // that already happened earlier in the day.
      const { rows: [now] } = await pool.query('SELECT CURRENT_DATE::text AS today');
      if (date < now.today) {
        throw createError('date cannot be in the past.', 400);
      }
    } catch (err) {
      if (err.status) throw err;
      console.error('Error validating pass slip date:', err);
      const validationError = new Error('Failed to validate pass slip.');
      validationError.status = 500;
      validationError.code = 'PASS_SLIP_DATE_CHECK_FAILED';
      throw validationError;
    }

    // Generate pass_slip_id: PS{empNum}{timestamp}
    const timestamp = Date.now().toString().slice(-8);
    const empNum = emp_id.split('-').pop();
    const pass_slip_id = `PS${empNum}${timestamp}`;

    const result = await pool.query(
      `INSERT INTO pass_slips
         (pass_slip_id, emp_id, date, time_out, time_in, destination, purpose, remarks, filed_by, filed_by_role, status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'Pending', NOW())
       RETURNING *`,
      [
        pass_slip_id,
        emp_id,
        date,
        time_out,
        time_in || null,
        destination || null,
        purpose,
        remarks || null,
        user.emp_id,
        user.role,
      ]
    );

    await audit(
      `INSERT INTO audit_trail
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
      [
        emp_id,
        'PASS_SLIP_SUBMITTED',
        'pass_slip',
        pass_slip_id,
        JSON.stringify({ date, time_out, purpose }),
        user.emp_id,
      ]
    );

    return result.rows[0];
  }

  async function reviewPassSlip(user, id, data = {}) {
    const { status, remarks } = data;
    if (!['Approved', 'Rejected'].includes(status)) throw createError('Invalid review status.', 400);

    const fetchResult = await pool.query(
      'SELECT ps.*, e.department FROM pass_slips ps JOIN employees e ON e.emp_id = ps.emp_id WHERE ps.id = $1', [id]
    );
    if (fetchResult.rows.length === 0) {
      throw createError('Pass slip not found.', 404);
    }
    const passSlip = fetchResult.rows[0];
    if (passSlip.status !== 'Pending') throw createError('Only pending O.B. slips can be reviewed.', 409);
    if (!canReviewRequest(user, passSlip, true)) throw createError('Access denied.', 403);

    const updateResult = await pool.query(
      `UPDATE pass_slips
       SET status = $2,
           approved_by = $3,
           approved_date = CURRENT_DATE,
           remarks = COALESCE($4, remarks)
       WHERE id = $1 AND status = 'Pending'
       RETURNING *`,
      [id, status, user.emp_id, remarks || null]
    );
    if (!updateResult.rows.length) throw createError('Only pending O.B. slips can be reviewed.', 409);

    // On Approved: mark attendance record as official business using the status column
    if (status === 'Approved') {
      await pool.query(
        `UPDATE attendance
         SET status = 'Official Business'
         WHERE emp_id = $1 AND date = $2 AND archived_at IS NULL`,
        [passSlip.emp_id, passSlip.date]
      );
    }

    await audit(
      `INSERT INTO audit_trail
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
      [
        passSlip.emp_id,
        status === 'Approved' ? 'PASS_SLIP_APPROVED' : 'PASS_SLIP_REJECTED',
        'pass_slip',
        passSlip.pass_slip_id,
        JSON.stringify({ status, remarks, approved_by: user.emp_id }),
        user.emp_id,
      ]
    );

    return updateResult.rows[0];
  }

  return { listPassSlips, createPassSlip, reviewPassSlip };
}

function createError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createPassSlipService };
