const OVERTIME_APPROVER_ROLES = ['Super Administrator', 'HR Administrator', 'Department Supervisor'];
const OVERTIME_VIEW_ALL_ROLES = ['Super Administrator', 'HR Administrator'];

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
    return result.rows;
  }

  async function createRequest(user, data = {}) {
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
    if (!reason) throw createError('reason is required.', 400);
    // CTO Filing has been removed — overtime can only be compensated as 'Pay'.
    if (compensation_type && compensation_type !== 'Pay') {
      throw createError("compensation_type must be 'Pay'.", 400);
    }

    // Generate overtime_id: OT{empNum}{timestamp}
    const timestamp = Date.now().toString().slice(-8);
    const empNum = emp_id.split('-').pop();
    const overtimeId = `OT${empNum}${timestamp}`;
    const resolvedCompensationType = 'Pay';
    const result = await pool.query(
      `INSERT INTO overtime_requests
         (overtime_id, emp_id, request_date, overtime_date, planned_hours,
          reason, work_description, compensation_type, remarks, status, created_at)
       VALUES ($1, $2, CURRENT_DATE, $3, $4, $5, $6, $7, $8, 'Pending', NOW())
       RETURNING *`,
      [overtimeId, emp_id, overtime_date, planned_hours, reason,
        work_description || null, resolvedCompensationType, remarks || null]
    );

    // Audit logging — wrapped in try/catch so it never fails the main operation
    await audit(
      `INSERT INTO audit_trail
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
      [emp_id, 'OVERTIME_SUBMITTED', 'overtime_request', overtimeId,
        JSON.stringify({ overtime_date, planned_hours, compensation_type: resolvedCompensationType }), user.emp_id]
    );
    return result.rows[0];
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
       ORDER BY o.overtime_date ASC`
    );
    return result.rows;
  }

  async function reviewRequest(id, user, { status, remarks } = {}) {
    // Fetch the overtime request
    const fetchResult = await pool.query('SELECT * FROM overtime_requests WHERE id = $1', [id]);
    if (fetchResult.rows.length === 0) return null;
    const overtimeRequest = fetchResult.rows[0];

    // UPDATE status, approved_by, approved_date
    const updateResult = await pool.query(
      `UPDATE overtime_requests
       SET status = $2,
           approved_by = $3,
           approved_date = CURRENT_DATE,
           remarks = COALESCE($4, remarks)
       WHERE id = $1
       RETURNING *`,
      [id, status, user.emp_id, remarks || null]
    );

    // Audit logging
    await audit(
      `INSERT INTO audit_trail
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
      [overtimeRequest.emp_id, status === 'Approved' ? 'OVERTIME_APPROVED' : 'OVERTIME_REJECTED',
        'overtime_request', overtimeRequest.overtime_id,
        JSON.stringify({ status, remarks, approved_by: user.emp_id }), user.emp_id]
    );
    return updateResult.rows[0];
  }

  async function recordActualHours(id, user, actualHours) {
    // Fetch the overtime request
    const fetchResult = await pool.query('SELECT * FROM overtime_requests WHERE id = $1', [id]);
    if (fetchResult.rows.length === 0) return null;
    const overtimeRequest = fetchResult.rows[0];

    // Access control: only the requester or an approver (HR / Supervisor) may
    // record actual hours — an unrelated employee must not be able to inflate
    // someone else's paid overtime.
    const isOwner = overtimeRequest.emp_id === user.emp_id;
    const isApprover = OVERTIME_APPROVER_ROLES.includes(user.role);
    if (!isOwner && !isApprover) throw createError('Access denied.', 403);

    // Validate status = 'Approved'
    if (overtimeRequest.status !== 'Approved') {
      throw createError('Actual hours can only be recorded on approved overtime requests.', 400);
    }

    // UPDATE actual_hours on the overtime record
    await pool.query(
      `UPDATE overtime_requests
       SET actual_hours = $2
       WHERE id = $1`,
      [id, actualHours]
    );

    // Historical records may still carry compensation_type = 'CTO' from before
    // CTO Filing was removed — only 'Pay' records get the is_paid flag touched.
    if (overtimeRequest.compensation_type === 'Pay') {
      // Explicitly set is_paid = false (already default, but set it explicitly)
      await pool.query('UPDATE overtime_requests SET is_paid = false WHERE id = $1', [id]);
    }

    // Return the updated record (re-fetch to get latest state)
    const result = await pool.query('SELECT * FROM overtime_requests WHERE id = $1', [id]);
    return result.rows[0];
  }

  return { listRequests, createRequest, listPayrollPending, reviewRequest, recordActualHours };
}

function createError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createOvertimeService, OVERTIME_APPROVER_ROLES, OVERTIME_VIEW_ALL_ROLES };
