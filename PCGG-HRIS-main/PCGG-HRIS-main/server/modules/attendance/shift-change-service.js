const HR_ROLES = ['Super Administrator', 'HR Administrator'];

function createShiftChangeService(pool) {
  async function list(user, filters = {}) {
    let query = `
      SELECT
        scr.*,
        e.first_name || ' ' || e.last_name AS employee_name,
        e.department,
        a.first_name || ' ' || a.last_name AS approver_name,
        cs.shift_name AS current_shift_name,
        rs.shift_name AS requested_shift_name
      FROM shift_change_requests scr
      JOIN employees e ON scr.emp_id = e.emp_id
      LEFT JOIN employees a ON scr.approved_by = a.emp_id
      LEFT JOIN shift_templates cs ON scr.current_shift_id = cs.id AND cs.archived_at IS NULL
      LEFT JOIN shift_templates rs ON scr.requested_shift_id = rs.id AND rs.archived_at IS NULL
    `;
    const params = [];
    let paramCount = 0;

    // Scope by role
    if (user.role === 'Department Supervisor') {
      paramCount++;
      query += ` WHERE e.department = $${paramCount}`;
      params.push(user.department);
    } else if (!HR_ROLES.includes(user.role)) {
      // Regular employee: see only own requests
      paramCount++;
      query += ` WHERE scr.emp_id = $${paramCount}`;
      params.push(user.emp_id);
    } else {
      query += ' WHERE 1=1';
    }

    query += ' AND scr.archived_at IS NULL';

    if (filters.status) {
      paramCount++;
      query += ` AND scr.status = $${paramCount}`;
      params.push(filters.status);
    }

    if (filters.change_type) {
      paramCount++;
      query += ` AND scr.change_type = $${paramCount}`;
      params.push(filters.change_type);
    }

    query += ' ORDER BY scr.created_at DESC';

    const result = await pool.query(query, params);
    return result.rows;
  }

  async function create(user, input, now = new Date()) {
    const {
      emp_id,
      current_shift_id,
      requested_shift_id,
      change_type,
      effective_date,
      end_date,
      reason,
      remarks,
    } = input;

    // Ownership check: non-admin cannot file for another employee
    if (user.emp_id !== emp_id && !HR_ROLES.includes(user.role)) {
      throw createError('Access denied.', 403);
    }

    // Validate required fields
    if (!current_shift_id) throw createError('current_shift_id is required.');
    if (!requested_shift_id) throw createError('requested_shift_id is required.');
    if (!effective_date) throw createError('effective_date is required.');
    if (!reason) throw createError('reason is required.');

    // Validate effective_date > TODAY
    // Use string comparison on YYYY-MM-DD format for reliability
    const todayStr = now.toISOString().split('T')[0];
    // Normalize effective_date to YYYY-MM-DD string for comparison
    const effectiveDateStr = String(effective_date).split('T')[0];

    if (effectiveDateStr <= todayStr) {
      throw createError('effective_date must be a future date.');
    }

    // For Temporary change_type: validate end_date is provided
    const resolvedChangeType = change_type || 'Temporary';
    if (resolvedChangeType === 'Temporary' && !end_date) {
      throw createError('end_date is required for Temporary shift changes.');
    }

    // Generate request_id: SCR{empNum}{timestamp}
    const timestamp = Date.now().toString().slice(-8);
    const empNum = emp_id.split('-').pop();
    const requestId = `SCR${empNum}${timestamp}`;

    const result = await pool.query(
      `INSERT INTO shift_change_requests
         (request_id, emp_id, current_shift_id, requested_shift_id, change_type,
          effective_date, end_date, reason, remarks, status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'Pending', NOW())
       RETURNING *`,
      [
        requestId,
        emp_id,
        current_shift_id,
        requested_shift_id,
        resolvedChangeType,
        effective_date,
        end_date || null,
        reason,
        remarks || null,
      ]
    );

    try {
      await pool.query(
        `INSERT INTO audit_trail
           (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          emp_id,
          'SHIFT_CHANGE_SUBMITTED',
          'shift_change_request',
          requestId,
          JSON.stringify({ change_type: resolvedChangeType, requested_shift_id, effective_date }),
          user.emp_id,
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    return result.rows[0];
  }

  async function decide(id, user, { status, remarks } = {}) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // Fetch the shift change request
      const fetchResult = await client.query(
        'SELECT * FROM shift_change_requests WHERE id = $1 AND archived_at IS NULL',
        [id]
      );

      if (fetchResult.rows.length === 0) {
        await client.query('ROLLBACK');
        return null;
      }

      const shiftChangeRequest = fetchResult.rows[0];

      // UPDATE status, approved_by, approved_date
      const updateResult = await client.query(
        `UPDATE shift_change_requests
         SET status = $2,
             approved_by = $3,
             approved_date = CURRENT_DATE,
             remarks = COALESCE($4, remarks)
         WHERE id = $1
         RETURNING *`,
        [id, status, user.emp_id, remarks || null]
      );

      // On Approved: INSERT into employee_shifts
      if (status === 'Approved') {
        await client.query(
          `INSERT INTO employee_shifts (emp_id, shift_id, effective_date, end_date, assigned_by, created_at)
           VALUES ($1, $2, $3, $4, $5, NOW())`,
          [
            shiftChangeRequest.emp_id,
            shiftChangeRequest.requested_shift_id,
            shiftChangeRequest.effective_date,
            shiftChangeRequest.end_date || null,
            user.emp_id,
          ]
        );
      }

      await client.query('SAVEPOINT shift_change_audit');
      try {
        await client.query(
          `INSERT INTO audit_trail
             (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
          [
            shiftChangeRequest.emp_id,
            status === 'Approved' ? 'SHIFT_CHANGE_APPROVED' : 'SHIFT_CHANGE_REJECTED',
            'shift_change_request',
            shiftChangeRequest.request_id,
            JSON.stringify({ status, remarks, approved_by: user.emp_id }),
            user.emp_id,
          ]
        );
      } catch (auditError) {
        await client.query('ROLLBACK TO SAVEPOINT shift_change_audit');
        console.error('Error logging audit trail:', auditError);
      }

      await client.query('COMMIT');
      return updateResult.rows[0];
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('Shift change decision rollback error:', rollbackError.message);
      }
      throw err;
    } finally {
      client.release();
    }
  }

  return { list, create, decide };
}

function createError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createShiftChangeService };
