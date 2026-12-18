const OVERTIME_APPROVER_ROLES = ['Super Administrator', 'HR Administrator'];
const OVERTIME_VIEW_ALL_ROLES = ['Super Administrator', 'HR Administrator'];
const { randomUUID } = require('crypto');
const { canReviewRequest } = require('./request-review-policy');

// Public view of the stored memo metadata — never expose the on-disk name.
function publicMemo(attachment) {
  if (!attachment) return null;
  return {
    original_name: attachment.original_name,
    size: attachment.size,
    mime: attachment.mime,
    uploaded_by: attachment.uploaded_by,
    uploaded_at: attachment.uploaded_at,
  };
}

function withPublicMemo(row) {
  if (!row) return row;
  const { memo_attachment: attachment, ...rest } = row;
  return { ...rest, memo: publicMemo(attachment) };
}

function createOvertimeService(pool) {
  async function audit(query, params) {
    try {
      await pool.query(query, params);
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }
  }

  async function listRequests(user, filters = {}) {
    let query = `
      SELECT
        o.*,
        e.first_name || ' ' || e.last_name AS employee_name,
        e.department,
        a.first_name || ' ' || a.last_name AS approver_name
      FROM overtime_requests o
      JOIN employees e ON o.emp_id = e.emp_id
      LEFT JOIN employees a ON o.approved_by = a.emp_id
    `;
    const params = [];
    let paramCount = 0;

    // Role-based scoping
    if (user.role === 'Department Supervisor') {
      paramCount++;
      query += ` WHERE e.department = $${paramCount}`;
      params.push(user.department);
    } else if (!OVERTIME_VIEW_ALL_ROLES.includes(user.role)) {
      // Regular employee: see only own requests
      paramCount++;
      query += ` WHERE o.emp_id = $${paramCount}`;
      params.push(user.emp_id);
    } else {
      query += ' WHERE 1=1';
    }

    // Optional filters
    if (filters.status) {
      paramCount++;
      query += ` AND o.status = $${paramCount}`;
      params.push(filters.status);
    }
    if (filters.overtime_date_from) {
      paramCount++;
      query += ` AND o.overtime_date >= $${paramCount}`;
      params.push(filters.overtime_date_from);
    }
    if (filters.overtime_date_to) {
      paramCount++;
      query += ` AND o.overtime_date <= $${paramCount}`;
      params.push(filters.overtime_date_to);
    }
    if (filters.compensation_type) {
      paramCount++;
      query += ` AND o.compensation_type = $${paramCount}`;
      params.push(filters.compensation_type);
    }

    query += ' ORDER BY o.overtime_date DESC';
    const result = await pool.query(query, params);
    return result.rows.map(request => ({ ...withPublicMemo(request), can_review: canReviewRequest(user, request) }));
  }

  async function createRequest(user, data = {}, file) {
    const {
      emp_id, overtime_date, planned_hours, reason,
      work_description, compensation_type, remarks,
    } = data;

    // Ownership check: non-admin cannot file for another employee
    if (user.emp_id !== emp_id && !['Super Administrator', 'HR Administrator'].includes(user.role)) {
      throw createError('Access denied.', 403);
    }
    // Validate required fields
    if (!overtime_date) throw createError('overtime_date is required.', 400);
    if (!planned_hours) throw createError('planned_hours is required.', 400);
    if (!['number', 'string'].includes(typeof planned_hours) || !Number.isFinite(Number(planned_hours))
      || Number(planned_hours) <= 0 || Number(planned_hours) > 3) {
      throw createError('Planned hours must be greater than zero and cannot exceed 3 hours.', 400);
    }
    if (!reason) throw createError('reason is required.', 400);
    if (!file) throw createError('Attach the memo that supports this overtime request.', 400);
    // CTO Filing has been removed — overtime can only be compensated as 'Pay'.
    if (compensation_type && compensation_type !== 'Pay') {
      throw createError("compensation_type must be 'Pay'.", 400);
    }

    // Overtime must fall on a day the employee actually has attendance (a recorded time-in).
    const attendance = await pool.query(
      `SELECT 1 FROM attendance
        WHERE emp_id = $1 AND date = $2::date AND archived_at IS NULL
          AND time_in IS NOT NULL AND time_in <> ''
        LIMIT 1`,
      [emp_id, overtime_date]
    );
    if (!attendance.rows.length) {
      throw createError(
        'No attendance record was found for this employee on the overtime date. Overtime can only be filed for a day with a recorded time-in.',
        400
      );
    }

    // Generate overtime_id: OT{empNum}{timestamp}
    const timestamp = Date.now().toString().slice(-8);
    const empNum = emp_id.split('-').pop();
    const overtimeId = `OT${empNum}${timestamp}`;
    const resolvedCompensationType = 'Pay';
    const memo = {
      id: randomUUID(),
      stored_name: file.filename,
      original_name: String(file.originalname || 'memo').slice(0, 200),
      size: file.size,
      mime: file.mimetype,
      uploaded_by: user.emp_id,
      uploaded_at: new Date().toISOString(),
    };
    const result = await pool.query(
      `INSERT INTO overtime_requests
         (overtime_id, emp_id, request_date, overtime_date, planned_hours,
          reason, work_description, compensation_type, remarks, filed_by, filed_by_role, memo_attachment, status, created_at)
       VALUES ($1, $2, CURRENT_DATE, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'Pending', NOW())
       RETURNING *`,
      [overtimeId, emp_id, overtime_date, planned_hours, reason,
        work_description || null, resolvedCompensationType, remarks || null, user.emp_id, user.role,
        JSON.stringify(memo)]
    );

    // Audit logging — wrapped in try/catch so it never fails the main operation
    await audit(
      `INSERT INTO audit_trail
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
      [emp_id, 'OVERTIME_SUBMITTED', 'overtime_request', overtimeId,
        JSON.stringify({ overtime_date, planned_hours, compensation_type: resolvedCompensationType, memo_name: memo.original_name }), user.emp_id]
    );
    return withPublicMemo(result.rows[0]);
  }

  // Memo access follows list visibility: the employee, whoever filed it, HR /
  // Super Administrator, and a Department Supervisor for their own department.
  async function getMemo(user, id) {
    const result = await pool.query(
      `SELECT o.emp_id, o.filed_by, o.memo_attachment, e.department
         FROM overtime_requests o
         JOIN employees e ON o.emp_id = e.emp_id
        WHERE o.id = $1`,
      [id]
    );
    const row = result.rows[0];
    const allowed = row && (
      OVERTIME_VIEW_ALL_ROLES.includes(user.role)
      || row.emp_id === user.emp_id
      || row.filed_by === user.emp_id
      || (user.role === 'Department Supervisor' && row.department === user.department)
    );
    if (!allowed) throw createError('Overtime request not found.', 404);
    if (!row.memo_attachment) throw createError('This overtime request has no memo attached.', 404);
    return row.memo_attachment;
  }

  async function listPayrollPending() {
    const result = await pool.query(
      `SELECT
         o.*,
         e.first_name || ' ' || e.last_name AS employee_name,
         e.department
       FROM overtime_requests o
       JOIN employees e ON o.emp_id = e.emp_id
       WHERE o.status = 'Approved'
         AND o.compensation_type = 'Pay'
         AND o.is_paid = FALSE
         AND o.actual_hours > 0
       ORDER BY o.overtime_date ASC`
    );
    return result.rows;
  }

  async function reviewRequest(id, user, { status, remarks, actual_hours } = {}) {
    if (!OVERTIME_APPROVER_ROLES.includes(user.role)) throw createError('Access denied.', 403);
    if (!['Approved', 'Rejected'].includes(status)) throw createError('Invalid review status.', 400);
    if (status === 'Approved') validateActualHours(actual_hours);
    // Fetch the overtime request
    const fetchResult = await pool.query('SELECT * FROM overtime_requests WHERE id = $1', [id]);
    if (fetchResult.rows.length === 0) return null;
    const overtimeRequest = fetchResult.rows[0];
    if (overtimeRequest.status !== 'Pending') throw createError('Only pending overtime requests can be reviewed.', 409);
    if (!canReviewRequest(user, overtimeRequest)) throw createError('Access denied.', 403);

    // UPDATE status, approved_by, approved_date
    const updateResult = await pool.query(
      `UPDATE overtime_requests
       SET status = $2,
           approved_by = $3,
           approved_date = CURRENT_DATE,
           remarks = COALESCE($4, remarks),
           actual_hours = CASE WHEN $2::varchar = 'Approved' THEN $5 ELSE actual_hours END
       WHERE id = $1 AND status = 'Pending'
       RETURNING *`,
      [id, status, user.emp_id, remarks || null, status === 'Approved' ? Number(actual_hours) : null]
    );
    if (!updateResult.rows.length) throw createError('Only pending overtime requests can be reviewed.', 409);

    // Audit logging
    await audit(
      `INSERT INTO audit_trail
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
      [overtimeRequest.emp_id, status === 'Approved' ? 'OVERTIME_APPROVED' : 'OVERTIME_REJECTED',
        'overtime_request', overtimeRequest.overtime_id,
        JSON.stringify({ status, remarks, actual_hours: status === 'Approved' ? Number(actual_hours) : null, approved_by: user.emp_id }), user.emp_id]
    );
    return withPublicMemo(updateResult.rows[0]);
  }

  async function recordActualHours(id, user, actualHours) {
    if (!OVERTIME_APPROVER_ROLES.includes(user.role)) throw createError('Access denied.', 403);
    validateActualHours(actualHours);
    // Fetch the overtime request
    const fetchResult = await pool.query('SELECT * FROM overtime_requests WHERE id = $1', [id]);
    if (fetchResult.rows.length === 0) return null;
    const overtimeRequest = fetchResult.rows[0];

    // Validate status = 'Approved'
    if (overtimeRequest.status !== 'Approved') {
      throw createError('Actual hours can only be recorded on approved overtime requests.', 400);
    }
    if (overtimeRequest.is_paid) throw createError('Paid overtime cannot be changed.', 409);
    const updated = await pool.query(
      `UPDATE overtime_requests
       SET actual_hours = $2
       WHERE id = $1 AND status = 'Approved' AND is_paid = FALSE
       RETURNING *`,
      [id, Number(actualHours)]
    );
    if (!updated.rows.length) throw createError('Overtime request changed; reload and try again.', 409);
    await audit(
      `INSERT INTO audit_trail
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
      [overtimeRequest.emp_id, 'OVERTIME_ACTUAL_HOURS_UPDATED', 'overtime_request', overtimeRequest.overtime_id,
        JSON.stringify({ previous_hours: overtimeRequest.actual_hours, actual_hours: Number(actualHours) }), user.emp_id]
    );
    return withPublicMemo(updated.rows[0]);
  }

  function validateActualHours(value) {
    const hours = Number(value);
    if (value === '' || value == null || !Number.isFinite(hours) || hours <= 0 || hours > 99.99 || !/^\d+(?:\.\d{1,2})?$/.test(String(value))) {
      throw createError('Actual hours must be between 0.01 and 99.99, with at most two decimal places.', 400);
    }
  }

  return { listRequests, createRequest, getMemo, listPayrollPending, reviewRequest, recordActualHours };
}

function createError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createOvertimeService, OVERTIME_APPROVER_ROLES, OVERTIME_VIEW_ALL_ROLES };
