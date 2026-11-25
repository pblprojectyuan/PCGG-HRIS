const { stringify } = require('csv-stringify/sync');
const { boundedRows } = require('../../utils/resource-limits');

function paginationInteger(value, name, minimum, maximum) {
  const validType = typeof value === 'number' ||
    (typeof value === 'string' && /^\d+$/.test(value));
  const number = validType ? Number(value) : NaN;
  if (!Number.isSafeInteger(number) || number < minimum || number > maximum) {
    const error = new Error(`${name} must be an integer between ${minimum} and ${maximum}.`);
    error.status = 400;
    throw error;
  }
  return number;
}

// Salary grade related action types
const SALARY_GRADE_ACTIONS = [
  'UPDATE_SALARY_GRADE',
  'IMPORT_SALARY_GRADES',
  'CREATE_POSITION',
  'UPDATE_POSITION',
  'DELETE_POSITION',
  'UPDATE_EMPLOYEE_POSITION',
  'STEP_INCREMENT'
];

const CSV_COLUMNS = [
  'id', 'timestamp', 'action', 'entity_type', 'entity_id',
  'subject_emp_id', 'subject_name', 'performed_by', 'performer_name',
  'old_value', 'new_value'
];

function createAuditTrailService(pool) {
  // Legacy audit_logs table
  async function listLegacyLogs() {
    const result = await pool.query(
      'SELECT * FROM audit_logs ORDER BY timestamp DESC LIMIT 10001'
    );
    return boundedRows(result.rows, 10000, 'Audit list');
  }

  async function createLegacyLog(user, body = {}, defaultIp) {
    const { action, target, timestamp, ip } = body;
    const emp_id = user.emp_id;

    if (!action || typeof action !== 'string' || action.length > 200) {
      const err = new Error('A valid action is required.');
      err.status = 400;
      throw err;
    }

    const countResult = await pool.query('SELECT COUNT(*) FROM audit_logs');
    const nextNum = parseInt(countResult.rows[0].count, 10) + 1;
    const resolvedLogId = `LOG-${String(nextNum).padStart(6, '0')}`;

    const result = await pool.query(
      `INSERT INTO audit_logs (log_id, emp_id, action, target, timestamp, ip)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [
        resolvedLogId,
        emp_id,
        action.slice(0, 200),
        target ? String(target).slice(0, 500) : null,
        timestamp || new Date().toISOString(),
        ip || defaultIp || null,
      ]
    );
    return result.rows[0];
  }

  // audit_trail table
  async function listTrail({ limit = 100, offset = 0 } = {}, user) {
    const pageSize = paginationInteger(limit, 'limit', 1, 500);
    const pageOffset = paginationInteger(offset, 'offset', 0, Number.MAX_SAFE_INTEGER);
    const query = `
      SELECT 
        at.id,
        at.emp_id,
        at.action,
        at.entity_type,
        at.entity_id,
        at.old_value,
        at.new_value,
        at.details,
        at.performed_by,
        at.created_at,
        e.first_name as performer_first_name,
        e.last_name as performer_last_name,
        subject.first_name as subject_first_name,
        subject.last_name as subject_last_name
      FROM audit_trail at
      LEFT JOIN employees e ON at.performed_by = e.emp_id
      LEFT JOIN employees subject ON at.emp_id = subject.emp_id
      WHERE NOT EXISTS (
        SELECT 1 FROM internal_reports ir
        WHERE (ir.filed_by = $3 OR $3 = ANY(ir.subject_emp_ids))
          AND ((at.entity_type = 'internal_report' AND at.entity_id = ir.id::text)
            OR (at.entity_type = 'administrative_case' AND at.entity_id = ir.case_id::text))
      )
      ORDER BY at.created_at DESC
      LIMIT $1 OFFSET $2
    `;

    // Keep the requested page intact inside a fixed SQL safety ceiling.
    const result = await pool.query(
      `SELECT * FROM (${query}) AS page ORDER BY page.created_at DESC LIMIT 501`,
      [pageSize, pageOffset, user?.emp_id || null]
    );

    return boundedRows(result.rows, 500, 'Audit page').map(row => ({
      id: row.id,
      emp_id: row.emp_id,
      subject_name: row.subject_first_name
        ? `${row.subject_first_name} ${row.subject_last_name}`
        : row.emp_id,
      action: row.action,
      entity_type: row.entity_type,
      entity_id: row.entity_id,
      old_value: row.old_value,
      new_value: row.new_value,
      details: row.details,
      performed_by: row.performed_by,
      performer_name: row.performer_first_name
        ? `${row.performer_first_name} ${row.performer_last_name}`
        : row.performed_by,
      created_at: row.created_at
    }));
  }

  // Shared WHERE-clause builder for the salary grade queries (all values bound).
  function applySalaryGradeFilters(baseQuery, { emp_id, entity_type, action, date_from, date_to }) {
    let query = baseQuery;
    const params = [SALARY_GRADE_ACTIONS];
    let paramIndex = 2;

    if (emp_id) {
      query += ` AND (at.emp_id = $${paramIndex} OR at.performed_by = $${paramIndex})`;
      params.push(emp_id);
      paramIndex++;
    }

    if (entity_type) {
      query += ` AND at.entity_type = $${paramIndex}`;
      params.push(entity_type);
      paramIndex++;
    }

    if (action) {
      query += ` AND at.action = $${paramIndex}`;
      params.push(action);
      paramIndex++;
    }

    if (date_from) {
      query += ` AND at.created_at >= $${paramIndex}`;
      params.push(date_from);
      paramIndex++;
    }

    if (date_to) {
      query += ` AND at.created_at <= $${paramIndex}::date + interval '1 day'`;
      params.push(date_to);
      paramIndex++;
    }

    return { query, params, paramIndex };
  }

  const SALARY_GRADE_SELECT = `
      SELECT 
        at.id,
        at.emp_id,
        at.action,
        at.entity_type,
        at.entity_id,
        at.old_value,
        at.new_value,
        at.performed_by,
        at.created_at,
        e.first_name as performer_first_name,
        e.last_name as performer_last_name,
        subject.first_name as subject_first_name,
        subject.last_name as subject_last_name
      FROM audit_trail at
      LEFT JOIN employees e ON at.performed_by = e.emp_id
      LEFT JOIN employees subject ON at.emp_id = subject.emp_id
      WHERE at.action = ANY($1)
    `;

  async function listSalaryGradeTrail(filters = {}) {
    const { limit = 100, offset = 0 } = filters;
    const pageSize = paginationInteger(limit, 'limit', 1, 500);
    const pageOffset = paginationInteger(offset, 'offset', 0, Number.MAX_SAFE_INTEGER);
    const built = applySalaryGradeFilters(SALARY_GRADE_SELECT, filters);
    const params = built.params;
    const query = `${built.query} ORDER BY at.created_at DESC LIMIT $${built.paramIndex} OFFSET $${built.paramIndex + 1}`;
    params.push(pageSize, pageOffset);

    const result = await pool.query(
      `SELECT * FROM (${query}) AS page ORDER BY page.created_at DESC LIMIT 501`,
      params
    );

    return boundedRows(result.rows, 500, 'Audit page').map(row => ({
      id: row.id,
      emp_id: row.emp_id,
      subject_name: row.subject_first_name
        ? `${row.subject_first_name} ${row.subject_last_name}`
        : row.emp_id,
      action: row.action,
      entity_type: row.entity_type,
      entity_id: row.entity_id,
      old_value: row.old_value || (row.details ? row.details.old_value : null),
      new_value: row.new_value || (row.details ? row.details.new_value : null),
      details: row.details,
      performed_by: row.performed_by,
      performer_name: row.performer_first_name
        ? `${row.performer_first_name} ${row.performer_last_name}`
        : row.performed_by,
      created_at: row.created_at
    }));
  }

  async function exportSalaryGradeTrailCsv(filters = {}) {
    const built = applySalaryGradeFilters(SALARY_GRADE_SELECT, filters);
    const result = await pool.query(`${built.query} ORDER BY at.created_at DESC LIMIT 10001`, built.params);

    const csvRows = boundedRows(result.rows, 10000, 'Audit export').map(row => ({
      id: row.id,
      timestamp: row.created_at,
      action: row.action,
      entity_type: row.entity_type || '',
      entity_id: row.entity_id || '',
      subject_emp_id: row.emp_id || '',
      subject_name: row.subject_first_name
        ? `${row.subject_first_name} ${row.subject_last_name}`
        : (row.emp_id || ''),
      performed_by: row.performed_by || '',
      performer_name: row.performer_first_name
        ? `${row.performer_first_name} ${row.performer_last_name}`
        : (row.performed_by || ''),
      old_value: row.old_value
        ? JSON.stringify(row.old_value)
        : (row.details ? JSON.stringify(row.details) : ''),
      new_value: row.new_value ? JSON.stringify(row.new_value) : ''
    }));

    return stringify(csvRows, { header: true, columns: CSV_COLUMNS });
  }

  return {
    listLegacyLogs,
    createLegacyLog,
    listTrail,
    listSalaryGradeTrail,
    exportSalaryGradeTrailCsv,
  };
}

module.exports = { createAuditTrailService, SALARY_GRADE_ACTIONS };
