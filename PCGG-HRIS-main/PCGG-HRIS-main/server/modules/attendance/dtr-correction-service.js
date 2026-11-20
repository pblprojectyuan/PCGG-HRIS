const ADMIN_ROLES = ['Super Administrator', 'HR Administrator'];
const DOCUMENT_VIEW_ROLES = ['Super Administrator', 'HR Administrator', 'Department Supervisor'];

// Safe column whitelist for the dynamic attendance UPDATE (prevents SQL injection).
// Only columns that actually exist in the attendance table.
const ALLOWED_ATTENDANCE_FIELDS = ['time_in', 'time_out', 'status'];

function createDtrCorrectionService(pool) {
  async function audit(sql, params) {
    try {
      await pool.query(sql, params);
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }
  }

  async function findActiveCorrection(id) {
    const result = await pool.query(
      'SELECT * FROM dtr_corrections WHERE id = $1 AND archived_at IS NULL',
      [id]
    );
    return result.rows[0] || null;
  }

  async function listCorrections(user, filters = {}) {
    let query = `
      SELECT
        dc.*,
        e.first_name || ' ' || e.last_name AS employee_name,
        e.department,
        a.first_name || ' ' || a.last_name AS approver_name
      FROM dtr_corrections dc
      JOIN employees e ON dc.emp_id = e.emp_id
      LEFT JOIN employees a ON dc.approved_by = a.emp_id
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
      query += ` WHERE dc.emp_id = $${paramCount}`;
      params.push(user.emp_id);
    } else {
      query += ' WHERE 1=1';
    }

    query += ' AND dc.archived_at IS NULL';

    if (filters.status) {
      paramCount++;
      query += ` AND dc.status = $${paramCount}`;
      params.push(filters.status);
    }

    if (filters.correction_date_from) {
      paramCount++;
      query += ` AND dc.correction_date >= $${paramCount}`;
      params.push(filters.correction_date_from);
    }

    if (filters.correction_date_to) {
      paramCount++;
      query += ` AND dc.correction_date <= $${paramCount}`;
      params.push(filters.correction_date_to);
    }

    query += ' ORDER BY dc.created_at DESC';

    const result = await pool.query(query, params);
    return result.rows;
  }

  async function createCorrection(user, data = {}) {
    const {
      emp_id,
      attendance_id,
      correction_date,
      field_to_correct,
      current_value,
      corrected_value,
      reason,
      remarks,
    } = data;

    // Ownership check: non-admin cannot file for another employee
    if (user.emp_id !== emp_id && !ADMIN_ROLES.includes(user.role)) {
      throw createError('Access denied.', 403);
    }

    if (!attendance_id) throw createError('attendance_id is required.', 400);
    if (!correction_date) throw createError('correction_date is required.', 400);
    if (!field_to_correct) throw createError('field_to_correct is required.', 400);
    if (!corrected_value) throw createError('corrected_value is required.', 400);
    if (!reason) throw createError('reason is required.', 400);

    // Verify attendance_id exists AND belongs to the requesting employee
    const attendanceCheck = await pool.query(
      'SELECT id, emp_id FROM attendance WHERE id = $1 AND archived_at IS NULL',
      [attendance_id]
    );

    if (attendanceCheck.rows.length === 0) {
      throw createError('Attendance record not found.', 404);
    }

    // HR/Super Admin can file for any employee, but the attendance must still belong to emp_id in body
    if (attendanceCheck.rows[0].emp_id !== emp_id) {
      throw createError('Access denied. Attendance record does not belong to this employee.', 403);
    }

    // Generate correction_id: DTRC{empNum}{timestamp}
    const timestamp = Date.now().toString().slice(-8);
    const empNum = emp_id.split('-').pop();
    const correction_id = `DTRC${empNum}${timestamp}`;

    const result = await pool.query(
      `INSERT INTO dtr_corrections
         (correction_id, emp_id, attendance_id, correction_date, field_to_correct,
          current_value, corrected_value, reason, remarks, status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'Pending', NOW())
       RETURNING *`,
      [
        correction_id,
        emp_id,
        attendance_id,
        correction_date,
        field_to_correct,
        current_value || null,
        corrected_value,
        reason,
        remarks || null,
      ]
    );

    await audit(
      `INSERT INTO audit_trail
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
      [
        emp_id,
        'DTR_CORRECTION_SUBMITTED',
        'dtr_correction',
        correction_id,
        JSON.stringify({ correction_date, field_to_correct, corrected_value }),
        user.emp_id,
      ]
    );

    return result.rows[0];
  }

  async function attachSupportingDocument(user, id, filename) {
    const correction = await findActiveCorrection(id);
    if (!correction) throw createError('DTR correction not found.', 404);

    if (correction.emp_id !== user.emp_id && !ADMIN_ROLES.includes(user.role)) {
      throw createError('Access denied.', 403);
    }

    const updateResult = await pool.query(
      `UPDATE dtr_corrections
       SET supporting_document = $2
       WHERE id = $1
       RETURNING *`,
      [id, filename]
    );

    return {
      message: 'Supporting document uploaded successfully.',
      filename,
      correction: updateResult.rows[0],
    };
  }

  async function reviewCorrection(user, id, data = {}) {
    const { status, remarks } = data;

    const correction = await findActiveCorrection(id);
    if (!correction) throw createError('DTR correction not found.', 404);

    const updateResult = await pool.query(
      `UPDATE dtr_corrections
       SET status = $2,
           approved_by = $3,
           approved_date = CURRENT_DATE,
           remarks = COALESCE($4, remarks)
       WHERE id = $1
       RETURNING *`,
      [id, status, user.emp_id, remarks || null]
    );

    // On Approved: apply the corrected value to the attendance record
    if (status === 'Approved') {
      const fieldName = correction.field_to_correct;

      if (!ALLOWED_ATTENDANCE_FIELDS.includes(fieldName)) {
        throw createError(
          `Invalid field_to_correct: "${fieldName}". Allowed fields: ${ALLOWED_ATTENDANCE_FIELDS.join(', ')}`,
          400
        );
      }

      // Safe dynamic UPDATE using whitelisted column name
      await pool.query(
        `UPDATE attendance SET ${fieldName} = $2 WHERE id = $1`,
        [correction.attendance_id, correction.corrected_value]
      );
    }

    await audit(
      `INSERT INTO audit_trail
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
      [
        correction.emp_id,
        status === 'Approved' ? 'DTR_CORRECTION_APPROVED' : 'DTR_CORRECTION_REJECTED',
        'dtr_correction',
        correction.correction_id,
        JSON.stringify({
          status,
          remarks,
          field_to_correct: correction.field_to_correct,
          current_value: correction.current_value,
          corrected_value: correction.corrected_value,
          approved_by: user.emp_id,
        }),
        user.emp_id,
      ]
    );

    return updateResult.rows[0];
  }

  // Returns the correction (with a non-empty supporting_document) after access checks.
  async function getDocumentCorrection(user, id) {
    const correction = await findActiveCorrection(id);
    if (!correction) throw createError('DTR correction not found.', 404);

    if (correction.emp_id !== user.emp_id && !DOCUMENT_VIEW_ROLES.includes(user.role)) {
      throw createError('Access denied.', 403);
    }

    if (!correction.supporting_document) {
      throw createError('No supporting document attached.', 404);
    }

    return correction;
  }

  return {
    listCorrections,
    createCorrection,
    attachSupportingDocument,
    reviewCorrection,
    getDocumentCorrection,
  };
}

function createError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createDtrCorrectionService, ALLOWED_ATTENDANCE_FIELDS };
