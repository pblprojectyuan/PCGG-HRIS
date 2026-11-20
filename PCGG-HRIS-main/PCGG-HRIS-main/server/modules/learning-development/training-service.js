const { boundedRows } = require('../../utils/resource-limits');

const TRAINING_VIEW_ALL_ROLES = ['Super Administrator', 'HR Administrator', 'Payroll Officer'];
const MAX_ROWS = 5000;

/**
 * Learning & Development overview. The source of truth is each employee's PDS
 * (CS Form 212, Section VI), so this service is read-only: entries are added
 * and edited in the employee's PDS.
 */
function createTrainingService(pool) {
  async function listRecords(user, filters = {}) {
    const params = [];
    let scope = '';

    if (!TRAINING_VIEW_ALL_ROLES.includes(user.role)) {
      params.push(user.emp_id);
      scope = ` AND e.emp_id = $${params.length}`;
    } else if (filters.emp_id) {
      params.push(filters.emp_id);
      scope = ` AND e.emp_id = $${params.length}`;
    }

    const result = await pool.query(
      `SELECT e.emp_id, e.first_name, e.last_name, e.department, e.status,
              COALESCE((SELECT pp.position_title FROM plantilla_positions pp
                        WHERE pp.id = e.plantilla_id AND pp.archived_at IS NULL), e.position) AS position,
              l.ord::int AS entry_index,
              l.value->>'title' AS title,
              l.value->>'conducted_by' AS provider,
              l.value->>'ld_type' AS ld_type,
              NULLIF(l.value->>'from_date', '') AS from_date,
              NULLIF(l.value->>'to_date', '') AS to_date,
              CASE WHEN l.value->>'num_hours' ~ '^\\d+(\\.\\d+)?$'
                   THEN (l.value->>'num_hours')::float8 END AS hours,
              NULLIF(l.value->>'certificate_no', '') AS certificate_no
       FROM employees e
       CROSS JOIN LATERAL jsonb_array_elements(
         CASE WHEN jsonb_typeof(e.pds->'learning_development') = 'array'
              THEN e.pds->'learning_development' ELSE '[]'::jsonb END
       ) WITH ORDINALITY AS l(value, ord)
       WHERE jsonb_typeof(l.value) = 'object'${scope}
       ORDER BY NULLIF(l.value->>'to_date', '') DESC NULLS LAST, e.emp_id, l.ord
       LIMIT ${MAX_ROWS + 1}`,
      params
    );

    return boundedRows(result.rows, MAX_ROWS, 'Training list');
  }

  return { listRecords };
}

module.exports = { createTrainingService, TRAINING_VIEW_ALL_ROLES };
