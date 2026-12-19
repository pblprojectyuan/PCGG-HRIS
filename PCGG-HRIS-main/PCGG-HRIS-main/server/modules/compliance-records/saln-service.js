const HR_ROLES = ['Super Administrator', 'HR Administrator'];
const LOCKED_STATUSES = ['Submitted', 'Under Review', 'Approved', 'Rejected'];
const HR_ONLY_STATUSES = ['Under Review', 'Approved', 'Rejected', 'Returned for Revision'];

function createSalnService(pool) {
  const isHR = (user) => HR_ROLES.includes(user.role);

  async function audit(values) {
    try {
      await pool.query(
        `INSERT INTO audit_trail
           (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        values
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }
  }

  // Row-level security: non-HR users only see their own records
  async function listRecords(user, filters = {}) {
    const { emp_id, year, status } = filters;

    // Archived records are kept for retention but never listed.
    const conditions = ['sr.archived_at IS NULL'];
    const params = [];

    if (emp_id) {
      params.push(emp_id);
      conditions.push(`sr.emp_id = $${params.length}`);
    }

    if (year) {
      params.push(parseInt(year, 10));
      conditions.push(`sr.year = $${params.length}`);
    }

    if (status) {
      params.push(status);
      conditions.push(`sr.status = $${params.length}`);
    }

    if (!isHR(user)) {
      params.push(user.emp_id);
      conditions.push(`sr.emp_id = $${params.length}`);
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const result = await pool.query(
      `SELECT
         sr.*,
         e.first_name,
         e.last_name,
         rv.first_name AS reviewer_first_name,
         rv.last_name  AS reviewer_last_name
       FROM saln_records sr
       JOIN employees e  ON e.emp_id  = sr.emp_id
       LEFT JOIN employees rv ON rv.emp_id = sr.reviewed_by
       ${whereClause}
       ORDER BY sr.year DESC, e.last_name ASC, e.first_name ASC`,
      params
    );

    return result.rows;
  }

  // All active employees with their SALN submission status for the year
  async function getComplianceReport(yearParam) {
    const year = parseInt(yearParam, 10);

    if (isNaN(year)) {
      throw createError('Invalid year parameter.', 400);
    }

    const result = await pool.query(
      `SELECT
         e.emp_id,
         e.first_name,
         e.last_name,
         e.department,
         e.status AS employee_status,
         sr.id AS saln_id,
         sr.year,
         sr.submission_date,
         sr.status AS saln_status,
         sr.reviewed_by,
         sr.reviewed_date,
         sr.net_worth,
         rv.first_name AS reviewer_first_name,
         rv.last_name  AS reviewer_last_name
       FROM employees e
       LEFT JOIN saln_records sr
         ON sr.emp_id = e.emp_id AND sr.year = $1
       LEFT JOIN employees rv ON rv.emp_id = sr.reviewed_by
       WHERE e.status = 'Active'
       ORDER BY e.last_name ASC, e.first_name ASC`,
      [year]
    );

    return result.rows;
  }

  async function getRecord(user, id) {
    const result = await pool.query(
      `SELECT
         sr.*,
         e.first_name,
         e.last_name
       FROM saln_records sr
       JOIN employees e ON e.emp_id = sr.emp_id
       WHERE sr.id = $1 AND sr.archived_at IS NULL`,
      [id]
    );

    if (result.rows.length === 0) {
      throw createError('SALN record not found.', 404);
    }

    const record = result.rows[0];

    if (!isHR(user) && record.emp_id !== user.emp_id) {
      throw createError('Insufficient permissions.', 403);
    }

    return record;
  }

  async function createRecord(user, data = {}) {
    const {
      emp_id,
      year,
      submission_date,
      assets,
      liabilities,
      net_worth,
      business_interests,
      financial_connections,
      relatives_in_government,
      document_path,
      notes,
    } = data;

    if (!emp_id) {
      throw createError('emp_id is required.', 400);
    }
    if (!year) {
      throw createError('year is required.', 400);
    }

    // Non-HR users can only create records for themselves
    if (!isHR(user) && emp_id !== user.emp_id) {
      throw createError('Insufficient permissions.', 403);
    }

    const empCheck = await pool.query(
      'SELECT emp_id FROM employees WHERE emp_id = $1',
      [emp_id]
    );
    if (empCheck.rows.length === 0) {
      throw createError('Employee not found.', 400);
    }

    let result;
    try {
      result = await pool.query(
        `INSERT INTO saln_records
           (emp_id, year, submission_date, assets, liabilities, net_worth,
            business_interests, financial_connections, relatives_in_government,
            document_path, status, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'Pending', $11)
         RETURNING *`,
        [
          emp_id,
          year,
          submission_date || null,
          assets ? JSON.stringify(assets) : '{}',
          liabilities ? JSON.stringify(liabilities) : '{}',
          net_worth || null,
          business_interests ? JSON.stringify(business_interests) : '[]',
          financial_connections ? JSON.stringify(financial_connections) : '[]',
          relatives_in_government
            ? JSON.stringify(relatives_in_government)
            : '[]',
          document_path || null,
          notes || null,
        ]
      );
    } catch (err) {
      if (err.code === '23505') {
        throw createError('A SALN record for this employee and year already exists.', 409);
      }
      throw err;
    }

    const saln = result.rows[0];

    await audit([
      null,
      'SALN_CREATED',
      'saln',
      saln.id.toString(),
      JSON.stringify({ emp_id: saln.emp_id, year: saln.year }),
      user.emp_id,
    ]);

    return saln;
  }

  async function updateRecord(user, id, data = {}) {
    const {
      submission_date,
      assets,
      liabilities,
      net_worth,
      business_interests,
      financial_connections,
      relatives_in_government,
      document_path,
      status,
      notes,
    } = data;

    const oldResult = await pool.query(
      'SELECT * FROM saln_records WHERE id = $1 AND archived_at IS NULL',
      [id]
    );

    if (oldResult.rows.length === 0) {
      throw createError('SALN record not found.', 404);
    }

    const oldRecord = oldResult.rows[0];
    const hr = isHR(user);

    if (!hr && oldRecord.emp_id !== user.emp_id) {
      throw createError('Insufficient permissions.', 403);
    }

    // Non-HR employees cannot edit records past the Pending stage
    if (!hr && LOCKED_STATUSES.includes(oldRecord.status)) {
      throw createError(
        `This SALN record is ${oldRecord.status} and cannot be edited. Only HR can make changes at this stage.`,
        403
      );
    }

    // Non-HR employees cannot set status to HR-only values
    if (!hr && status && HR_ONLY_STATUSES.includes(status)) {
      throw createError('Insufficient permissions to set this status.', 403);
    }

    // Explicit UPDATE avoids COALESCE issues with the review fields
    const result = await pool.query(
      `UPDATE saln_records
       SET submission_date          = COALESCE($2, submission_date),
           assets                   = COALESCE($3, assets),
           liabilities              = COALESCE($4, liabilities),
           net_worth                = COALESCE($5, net_worth),
           business_interests       = COALESCE($6, business_interests),
           financial_connections    = COALESCE($7, financial_connections),
           relatives_in_government  = COALESCE($8, relatives_in_government),
           document_path            = COALESCE($9, document_path),
           status                   = COALESCE($10, status),
           notes                    = COALESCE($11, notes),
           reviewed_by              = CASE WHEN $10 IN ('Approved', 'Rejected') THEN $12 ELSE reviewed_by END,
           reviewed_date            = CASE WHEN $10 IN ('Approved', 'Rejected') THEN CURRENT_DATE ELSE reviewed_date END,
           updated_at               = NOW()
       WHERE id = $1 AND archived_at IS NULL
       RETURNING *`,
      [
        id,
        submission_date !== undefined ? submission_date : null,
        assets !== undefined ? JSON.stringify(assets) : null,
        liabilities !== undefined ? JSON.stringify(liabilities) : null,
        net_worth !== undefined ? net_worth : null,
        business_interests !== undefined ? JSON.stringify(business_interests) : null,
        financial_connections !== undefined ? JSON.stringify(financial_connections) : null,
        relatives_in_government !== undefined ? JSON.stringify(relatives_in_government) : null,
        document_path !== undefined ? document_path : null,
        status !== undefined ? status : null,
        notes !== undefined ? notes : null,
        user.emp_id,
      ]
    );

    const updatedRecord = result.rows[0];

    await audit([
      null,
      'SALN_UPDATED',
      'saln',
      updatedRecord.id.toString(),
      JSON.stringify({
        emp_id: updatedRecord.emp_id,
        year: updatedRecord.year,
        old_status: oldRecord.status,
        new_status: updatedRecord.status,
      }),
      user.emp_id,
    ]);

    return updatedRecord;
  }

  // NOTE: hard delete preserved from the original route (out of scope to convert)
  // "Delete" archives the record (records retention): kept, but no longer read.
  async function deleteRecord(user, id) {
    const result = await pool.query(
      `UPDATE saln_records SET archived_at = NOW(), archived_by = $2
       WHERE id = $1 AND archived_at IS NULL RETURNING *`,
      [id, user?.emp_id || null]
    );

    if (result.rows.length === 0) {
      throw createError('SALN record not found.', 404);
    }

    const deletedRecord = result.rows[0];

    await audit([
      null,
      'SALN_DELETED',
      'saln',
      deletedRecord.id.toString(),
      JSON.stringify({
        emp_id: deletedRecord.emp_id,
        year: deletedRecord.year,
      }),
      user.emp_id,
    ]);
  }

  return { listRecords, getComplianceReport, getRecord, createRecord, updateRecord, deleteRecord };
}

function createError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createSalnService };
