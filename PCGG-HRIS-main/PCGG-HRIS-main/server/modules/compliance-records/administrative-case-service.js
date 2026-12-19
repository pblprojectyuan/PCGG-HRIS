const { manilaToday, parseIsoDate } = require('../../utils/manila-date');

const SEVERITIES = ['Minor', 'Moderate', 'Serious', 'Grave'];
const STATUSES = [
  'Under Investigation', 'Hearing Scheduled', 'Hearing Completed',
  'Resolved', 'Closed', 'Dismissed',
];
const MAX_CASE_TYPE_LENGTH = 100;

const isBlank = (value) => typeof value !== 'string' || value.trim() === '';

function normalizeCaseTypeName(value) {
  const name = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  if (!name) {
    throw createError('Case type is required.', 400);
  }
  if (name.length > MAX_CASE_TYPE_LENGTH) {
    throw createError(`Case type must be ${MAX_CASE_TYPE_LENGTH} characters or fewer.`, 400);
  }
  return name;
}

function createAdministrativeCaseService(pool, { strictAudit = false } = {}) {
  async function audit(values) {
    try {
      await pool.query(
        `INSERT INTO audit_trail
           (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        values
      );
    } catch (auditError) {
      if (strictAudit) throw auditError;
      console.error('Error logging audit trail:', auditError);
    }
  }

  // Filters: emp_id, status, severity, date_from, date_to
  async function listCases(filters = {}, user) {
    const { emp_id, status, severity, date_from, date_to } = filters;

    // Archived cases are kept for records retention but never listed.
    const conditions = ['ac.archived_at IS NULL'];
    const params = [];
    if (user) {
      params.push(user.emp_id);
      conditions.push(`NOT EXISTS (SELECT 1 FROM internal_reports ir WHERE ir.case_id = ac.id
        AND (ir.filed_by = $${params.length} OR $${params.length} = ANY(ir.subject_emp_ids)))`);
    }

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

  async function getCase(id, user) {
    const result = await pool.query(
      `SELECT
         ac.*,
         e.first_name,
         e.last_name
       FROM administrative_cases ac
       JOIN employees e ON e.emp_id = ac.emp_id
       WHERE ac.id = $1 AND ac.archived_at IS NULL AND NOT EXISTS (
         SELECT 1 FROM internal_reports ir WHERE ir.case_id = ac.id
         AND (ir.filed_by = $2 OR $2 = ANY(ir.subject_emp_ids)))`,
      [id, user?.emp_id || null]
    );

    if (result.rows.length === 0) {
      throw createError('Administrative case not found.', 404);
    }

    return result.rows[0];
  }

  async function listCaseTypes() {
    const result = await pool.query(
      'SELECT id, name FROM administrative_case_types ORDER BY lower(name)'
    );
    return result.rows;
  }

  // Reuses an existing type (case-insensitive match) or creates it, returning { id, name }
  async function resolveCaseType(user, rawName) {
    const name = normalizeCaseTypeName(rawName);
    const findExisting = () => pool.query(
      'SELECT id, name FROM administrative_case_types WHERE lower(btrim(name)) = lower($1)',
      [name]
    );

    const existing = await findExisting();
    if (existing.rows.length > 0) return existing.rows[0];

    const inserted = await pool.query(
      `INSERT INTO administrative_case_types (name, created_by)
       VALUES ($1, $2)
       ON CONFLICT DO NOTHING
       RETURNING id, name`,
      [name, user.emp_id]
    );
    if (inserted.rows.length > 0) {
      await audit([
        null,
        'CASE_TYPE_CREATED',
        'administrative_case_type',
        inserted.rows[0].id.toString(),
        JSON.stringify({ name }),
        user.emp_id,
      ]);
      return inserted.rows[0];
    }

    // Another request created the same type first
    return (await findExisting()).rows[0];
  }

  async function validateNewCase(data = {}, { allowPastFilingDate = false } = {}) {
    const {
      emp_id,
      case_type,
      severity,
      filed_by,
      description,
      status,
      resolution,
      resolution_date,
      resolved_by,
      penalty,
      documents,
    } = data;

    if (isBlank(emp_id)) {
      throw createError('Employee must be selected.', 400);
    }
    const caseTypeName = normalizeCaseTypeName(case_type);
    if (!SEVERITIES.includes(severity)) {
      throw createError(`Severity must be one of: ${SEVERITIES.join(', ')}.`, 400);
    }
    if (isBlank(description)) {
      throw createError('Description is required.', 400);
    }
    if (!STATUSES.includes(status)) {
      throw createError(`Status must be one of: ${STATUSES.join(', ')}.`, 400);
    }
    const filed_date = parseIsoDate(data.filed_date, 'Filed date');
    if (!filed_date) {
      throw createError('Filed date is required.', 400);
    }
    if (!allowPastFilingDate && filed_date < manilaToday()) {
      throw createError('Filed date cannot be in the past.', 400);
    }

    const employee = await pool.query('SELECT emp_id FROM employees WHERE emp_id = $1', [emp_id]);
    if (employee.rows.length === 0) {
      throw createError('Selected employee was not found.', 400);
    }
    return { caseTypeName, filed_date };
  }

  // Auto-generates case_number; is_confidential is always true on creation
  async function createCase(user, data = {}, { approvedRequest = false } = {}) {
    const { emp_id, severity, filed_by, description, status, resolution, resolution_date,
      resolved_by, penalty, documents } = data;
    const { caseTypeName, filed_date } = await validateNewCase(data, { allowPastFilingDate: approvedRequest });
    const caseType = await resolveCaseType(user, caseTypeName);

    // The next number follows the highest one issued this year, so deleted cases
    // leave gaps instead of causing duplicates. A concurrent create can still win
    // the same number, so a unique-key collision is retried with a fresh number.
    const insertValues = [
      emp_id,
      caseType.name,
      caseType.id,
      severity,
      filed_date,
      filed_by || null,
      description.trim(),
      status,
      resolution || null,
      resolution_date || null,
      resolved_by || null,
      penalty || null,
      documents ? JSON.stringify(documents) : '[]',
    ];
    const year = manilaToday().slice(0, 4);

    let result;
    for (let attempt = 1; !result; attempt += 1) {
      const caseNumberResult = await pool.query(
        `SELECT 'CASE-' || $1::text || '-' || LPAD(
           (COALESCE(MAX(substring(case_number FROM '[0-9]+$')::int), 0) + 1)::text, 4, '0') AS case_number
         FROM administrative_cases
         WHERE case_number ~ ('^CASE-' || $1::text || '-[0-9]+$')`,
        [year]
      );

      try {
        if (strictAudit) await pool.query('SAVEPOINT case_number_attempt');
        result = await pool.query(
          `INSERT INTO administrative_cases
             (case_number, emp_id, case_type, case_type_id, severity, filed_date, filed_by,
              description, status, resolution, resolution_date, resolved_by,
              penalty, documents, is_confidential)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, TRUE)
           RETURNING *`,
          [caseNumberResult.rows[0].case_number, ...insertValues]
        );
      } catch (err) {
        const numberCollision = err.code === '23505' && err.constraint === 'administrative_cases_case_number_key';
        if (!numberCollision || attempt >= 5) throw err;
        if (strictAudit) await pool.query('ROLLBACK TO SAVEPOINT case_number_attempt');
      }
    }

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

    // Fields that are sent must stay valid (an omitted field is left unchanged)
    const provided = (value) => value !== undefined && value !== null;
    if (provided(severity) && !SEVERITIES.includes(severity)) {
      throw createError(`Severity must be one of: ${SEVERITIES.join(', ')}.`, 400);
    }
    if (provided(status) && !STATUSES.includes(status)) {
      throw createError(`Status must be one of: ${STATUSES.join(', ')}.`, 400);
    }
    if (provided(description) && isBlank(description)) {
      throw createError('Description is required.', 400);
    }
    const caseTypeName = provided(case_type) ? normalizeCaseTypeName(case_type) : undefined;

    const oldResult = await pool.query(
      `SELECT * FROM administrative_cases ac WHERE id = $1 AND ac.archived_at IS NULL AND NOT EXISTS (
         SELECT 1 FROM internal_reports ir WHERE ir.case_id = ac.id
         AND (ir.filed_by = $2 OR $2 = ANY(ir.subject_emp_ids)))`,
      [id, user.emp_id]
    );

    if (oldResult.rows.length === 0) {
      throw createError('Administrative case not found.', 404);
    }

    const oldCase = oldResult.rows[0];
    const caseType = caseTypeName ? await resolveCaseType(user, caseTypeName) : null;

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
           case_type_id    = COALESCE($14, case_type_id),
           updated_at      = NOW()
       WHERE id = $1 AND archived_at IS NULL
       RETURNING *`,
      [
        id,
        caseType ? caseType.name : undefined,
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
        caseType ? caseType.id : undefined,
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

  // "Delete" archives the case (records retention, RA 9470 / NAP): the row is
  // kept with archived_at/archived_by and disappears from every read.
  async function deleteCase(user, id) {
    const restricted = await pool.query(
      `SELECT 1 FROM internal_reports ir WHERE ir.case_id = $1
       AND (ir.filed_by = $2 OR $2 = ANY(ir.subject_emp_ids))`, [id, user.emp_id]
    );
    if (restricted.rows.length) throw createError('Administrative case not found.', 404);
    const result = await pool.query(
      `UPDATE administrative_cases SET archived_at = NOW(), archived_by = $2, updated_at = NOW()
       WHERE id = $1 AND archived_at IS NULL RETURNING *`,
      [id, user?.emp_id || null]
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

  return { listCases, listCaseTypes, getCase, validateNewCase, createCase, updateCase, deleteCase };
}

function createError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createAdministrativeCaseService };
