function createAdministrativeCaseService(pool) {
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

  // Filters: emp_id, status, severity, date_from, date_to
  async function listCases(filters = {}) {
    const { emp_id, status, severity, date_from, date_to } = filters;

    const conditions = [];
    const params = [];

    if (emp_id) {
      params.push(emp_id);
      conditions.push(`ac.emp_id = $${params.length}`);
    }

    if (status) {
      params.push(status);
      conditions.push(`ac.status = $${params.length}`);
    }

    if (severity) {
      params.push(severity);
      conditions.push(`ac.severity = $${params.length}`);
    }

    if (date_from) {
      params.push(date_from);
      conditions.push(`ac.filed_date >= $${params.length}`);
    }

    if (date_to) {
      params.push(date_to);
      conditions.push(`ac.filed_date <= $${params.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const result = await pool.query(
      `SELECT
         ac.*,
         e.first_name,
         e.last_name
       FROM administrative_cases ac
       JOIN employees e ON e.emp_id = ac.emp_id
       ${whereClause}
       ORDER BY ac.filed_date DESC, ac.id DESC`,
      params
    );

    return result.rows;
  }

  async function getCase(id) {
    const result = await pool.query(
      `SELECT
         ac.*,
         e.first_name,
         e.last_name
       FROM administrative_cases ac
       JOIN employees e ON e.emp_id = ac.emp_id
       WHERE ac.id = $1`,
      [id]
    );

    if (result.rows.length === 0) {
      throw createError('Administrative case not found.', 404);
    }

    return result.rows[0];
  }

  // Auto-generates case_number; is_confidential is always true on creation
  async function createCase(user, data = {}) {
    const {
      emp_id,
      case_type,
      severity,
      filed_date,
      filed_by,
      description,
      status,
      resolution,
      resolution_date,
      resolved_by,
      penalty,
      documents,
    } = data;

    const caseNumberResult = await pool.query(
      `SELECT 'CASE-' || EXTRACT(YEAR FROM NOW()) || '-' || LPAD(
         (SELECT COUNT(*) + 1 FROM administrative_cases
          WHERE EXTRACT(YEAR FROM filed_date) = EXTRACT(YEAR FROM NOW()))::text, 4, '0') AS case_number`
    );
    const case_number = caseNumberResult.rows[0].case_number;

    const result = await pool.query(
      `INSERT INTO administrative_cases
         (case_number, emp_id, case_type, severity, filed_date, filed_by,
          description, status, resolution, resolution_date, resolved_by,
          penalty, documents, is_confidential)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, TRUE)
       RETURNING *`,
      [
        case_number,
        emp_id,
        case_type,
        severity || 'Minor',
        filed_date,
        filed_by || null,
        description || null,
        status || 'Under Investigation',
        resolution || null,
        resolution_date || null,
        resolved_by || null,
        penalty || null,
        documents ? JSON.stringify(documents) : '[]',
      ]
    );

    const adminCase = result.rows[0];

    await audit([
      null,
      'CASE_CREATED',
      'administrative_case',
      adminCase.id.toString(),
      JSON.stringify({
        case_number: adminCase.case_number,
        emp_id: adminCase.emp_id,
        case_type: adminCase.case_type,
        severity: adminCase.severity,
        status: adminCase.status,
      }),
      user.emp_id,
    ]);

    return adminCase;
  }

  // When status = 'Resolved', resolution text and resolution_date are required
  async function updateCase(user, id, data = {}) {
    const {
      case_type,
      severity,
      filed_date,
      filed_by,
      description,
      status,
      resolution,
      resolution_date,
      resolved_by,
      penalty,
      documents,
      is_confidential,
    } = data;

    if (status === 'Resolved') {
      if (!resolution || !resolution_date) {
        throw createError('Resolution text and date are required when status is Resolved.', 400);
      }
    }

    const oldResult = await pool.query(
      'SELECT * FROM administrative_cases WHERE id = $1',
      [id]
    );

    if (oldResult.rows.length === 0) {
      throw createError('Administrative case not found.', 404);
    }

    const oldCase = oldResult.rows[0];

    const result = await pool.query(
      `UPDATE administrative_cases
       SET case_type       = COALESCE($2, case_type),
           severity        = COALESCE($3, severity),
           filed_date      = COALESCE($4, filed_date),
           filed_by        = COALESCE($5, filed_by),
           description     = COALESCE($6, description),
           status          = COALESCE($7, status),
           resolution      = COALESCE($8, resolution),
           resolution_date = COALESCE($9, resolution_date),
           resolved_by     = COALESCE($10, resolved_by),
           penalty         = COALESCE($11, penalty),
           documents       = COALESCE($12, documents),
           is_confidential = COALESCE($13, is_confidential),
           updated_at      = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        id,
        case_type,
        severity,
        filed_date,
        filed_by,
        description,
        status,
        resolution,
        resolution_date,
        resolved_by,
        penalty,
        documents ? JSON.stringify(documents) : undefined,
        is_confidential,
      ]
    );

    const updatedCase = result.rows[0];

    await audit([
      null,
      'CASE_UPDATED',
      'administrative_case',
      updatedCase.id.toString(),
      JSON.stringify({
        case_number: updatedCase.case_number,
        emp_id: updatedCase.emp_id,
        old_status: oldCase.status,
        new_status: updatedCase.status,
        severity: updatedCase.severity,
      }),
      user.emp_id,
    ]);

    return updatedCase;
  }

  // NOTE: hard delete preserved from the original route (out of scope to convert)
  async function deleteCase(user, id) {
    const result = await pool.query(
      'DELETE FROM administrative_cases WHERE id = $1 RETURNING *',
      [id]
    );

    if (result.rows.length === 0) {
      throw createError('Administrative case not found.', 404);
    }

    const deletedCase = result.rows[0];

    await audit([
      null,
      'CASE_DELETED',
      'administrative_case',
      deletedCase.id.toString(),
      JSON.stringify({
        case_number: deletedCase.case_number,
        emp_id: deletedCase.emp_id,
        case_type: deletedCase.case_type,
        status: deletedCase.status,
      }),
      user.emp_id,
    ]);
  }

  return { listCases, getCase, createCase, updateCase, deleteCase };
}

function createError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createAdministrativeCaseService };
