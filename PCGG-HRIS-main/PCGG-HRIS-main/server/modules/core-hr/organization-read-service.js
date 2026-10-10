// Shared select shape for a roster row: who, what position (from their
// plantilla item, falling back to the legacy `position` text column),
// and where they officially belong vs are deployed.
const ROSTER_SELECT = `
  SELECT e.emp_id,
         e.first_name || ' ' || e.last_name        AS full_name,
         e.status                                   AS employee_status,
         COALESCE(pp.position_title, e.position)    AS position_title,
         pp.item_number,
         pp.item_code,
         pp.appointment_status,
         pp.salary_grade,
         od.name                                    AS official_division,
         odp.name                                   AS official_department,
         osu.description                            AS official_sub_unit_desc,
         osu.name                                   AS official_sub_unit,
         dd.name                                    AS deployed_division,
         ddp.name                                   AS deployed_department,
         su.name                                    AS deployed_sub_unit,
         su.description                             AS deployed_sub_unit_desc,
         e.is_detached_deployment
  FROM employees e
  LEFT JOIN plantilla_positions pp ON pp.id = e.plantilla_id AND pp.archived_at IS NULL
  LEFT JOIN divisions  od  ON od.id  = pp.plantilla_division_id AND od.archived_at IS NULL
  LEFT JOIN departments odp ON odp.id = pp.plantilla_department_id AND odp.archived_at IS NULL
  LEFT JOIN divisions  dd  ON dd.id  = e.deployed_division_id AND dd.archived_at IS NULL
  LEFT JOIN departments ddp ON ddp.id = e.deployed_department_id AND ddp.archived_at IS NULL
  LEFT JOIN sub_units  su  ON su.id  = e.deployed_sub_unit_id
  LEFT JOIN sub_units  osu ON osu.id = pp.plantilla_sub_unit_id
`;

function createOrganizationReadService(pool) {
  async function tree() {
    const { rows } = await pool.query(`
      SELECT d.id, d.name, d.code, d.is_active,
        (SELECT count(*)::int FROM divisions dv WHERE dv.department_id=d.id AND dv.is_active AND dv.archived_at IS NULL) AS division_count,
        (SELECT count(*)::int FROM sub_units s WHERE s.department_id=d.id AND s.is_active) AS sub_unit_count,
        (SELECT count(*)::int FROM employees e WHERE e.deployed_department_id=d.id) AS deployed_count,
        COALESCE((SELECT jsonb_agg(jsonb_build_object(
          'id', dv.id, 'name', dv.name, 'code', dv.code, 'department_id', d.id,
          'official_count', (SELECT count(*) FROM employees e JOIN plantilla_positions p ON p.id=e.plantilla_id AND p.archived_at IS NULL WHERE p.plantilla_division_id=dv.id),
          'deployed_count', (SELECT count(*) FROM employees e WHERE e.deployed_division_id=dv.id),
          'sub_units', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'description', s.description,
            'display_name', s.name || ' - ' || s.description, 'department_id', s.department_id, 'division_id', s.division_id,
            'deployed_count', (SELECT count(*) FROM employees e WHERE e.deployed_sub_unit_id=s.id)) ORDER BY s.id)
            FROM sub_units s WHERE s.division_id=dv.id AND s.is_active), '[]'::jsonb)
        ) ORDER BY dv.id) FROM divisions dv WHERE dv.department_id=d.id AND dv.is_active AND dv.archived_at IS NULL), '[]'::jsonb) AS divisions,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'description', s.description,
          'display_name', s.name || ' - ' || s.description, 'department_id', s.department_id, 'division_id', s.division_id,
          'deployed_count', (SELECT count(*) FROM employees e WHERE e.deployed_sub_unit_id=s.id)) ORDER BY s.id)
          FROM sub_units s WHERE s.department_id=d.id AND s.division_id IS NULL AND s.is_active), '[]'::jsonb) AS sub_units
      FROM departments d WHERE d.archived_at IS NULL ORDER BY d.name`);
    return rows;
  }

  async function divisions() {
    const { rows } = await pool.query(`
      SELECT dv.id, dv.name, dv.code, dv.is_active,
             d.id AS department_id, d.name AS department_name, d.code AS department_code,
             COALESCE(
               (SELECT jsonb_agg(jsonb_build_object(
                          'id', s.id, 'name', s.name,
                          'description', s.description, 'display_name', s.name || ' - ' || s.description, 'code', s.code)
                        ORDER BY s.name)
                FROM sub_units s WHERE s.division_id = dv.id AND s.is_active),
               '[]'::jsonb
             ) AS sub_units,
             (SELECT COUNT(*) FROM employees e WHERE e.deployed_division_id = dv.id)::int  AS deployed_count,
             (SELECT COUNT(*) FROM employees e JOIN plantilla_positions pp ON pp.id = e.plantilla_id AND pp.archived_at IS NULL WHERE pp.plantilla_division_id = dv.id)::int AS official_count
      FROM divisions dv
      JOIN departments d ON d.id = dv.department_id AND d.archived_at IS NULL
      WHERE dv.is_active AND dv.archived_at IS NULL
      ORDER BY d.name, dv.id
    `);
    return rows;
  }

  async function divisionEmployees(rawDivisionId, query = {}) {
    const divisionId = parseInt(rawDivisionId, 10);
    if (isNaN(divisionId)) throw createError('Invalid division id.');
    const type = query.type === 'official' ? 'official' : 'deployed';

    let where;
    let params;
    if (type === 'official') {
      where = 'pp.plantilla_division_id = $1';
      params = [divisionId];
    } else if (query.sub_unit_id) {
      const subUnitId = parseInt(query.sub_unit_id, 10);
      if (isNaN(subUnitId)) throw createError('Invalid sub unit id.');
      where = 'e.deployed_sub_unit_id = $2 AND e.deployed_division_id = $1';
      params = [divisionId, subUnitId];
    } else {
      // Direct deployment to the division OR to one of its sub units
      where = 'e.deployed_division_id = $1';
      params = [divisionId];
    }

    const { rows } = await pool.query(
      `${ROSTER_SELECT} WHERE ${where} ORDER BY e.last_name, e.first_name`, params);
    return { type, division_id: divisionId, employees: rows };
  }

  async function subUnits() {
    const { rows } = await pool.query(`
      SELECT s.id, s.name, s.description, s.name || ' - ' || s.description AS display_name, s.code, s.division_id, s.department_id,
             dv.name AS division_name, d.name AS department_name,
             (SELECT COUNT(*) FROM employees e WHERE e.deployed_sub_unit_id = s.id)::int AS deployed_count
      FROM sub_units s
      JOIN departments d ON d.id = s.department_id AND d.archived_at IS NULL
      LEFT JOIN divisions dv ON dv.id = s.division_id AND dv.archived_at IS NULL
      WHERE s.is_active
      ORDER BY d.name, s.name
    `);
    return rows;
  }

  async function plantilla(query = {}) {
    const conditions = ['pp.is_active', 'pp.archived_at IS NULL'];
    const params = [];
    if (query.status) {
      const statuses = String(query.status).split(',')
        .map(s => s.trim().toUpperCase())
        .filter(s => ['PERMANENT', 'CO-TERMINUS', 'CONTRACTUAL', 'CASUAL'].includes(s));
      if (statuses.length) {
        params.push(statuses);
        conditions.push(`pp.appointment_status = ANY($${params.length})`);
      }
    }
    if (query.occupancy) {
      const occ = String(query.occupancy).toUpperCase();
      if (['FILLED', 'VACANT'].includes(occ)) {
        params.push(occ);
        conditions.push(`pp.occupancy_status = $${params.length}`);
      }
    }
    if (query.division_id) {
      params.push(parseInt(query.division_id, 10));
      conditions.push(`pp.plantilla_division_id = $${params.length}`);
    }
    const { rows } = await pool.query(`
      SELECT pp.id, pp.item_number, pp.item_code, pp.position_title,
             pp.salary_grade, pp.appointment_status, pp.occupancy_status,
             pp.plantilla_department_id, pp.plantilla_division_id,
             pp.plantilla_sub_unit_id,
             osu.description AS sub_unit_desc, osu.name AS sub_unit_name,
             d.name  AS department_name,
             dv.name AS division_name,
             e.emp_id AS occupant_emp_id,
             CASE WHEN e.emp_id IS NOT NULL
                  THEN e.first_name || ' ' || e.last_name END AS occupant_name,
             ddp.name AS deployed_department_name,
             ddv.name AS deployed_division_name,
             dsu.name AS deployed_sub_unit,
             dsu.description AS deployed_sub_unit_desc,
             e.is_detached_deployment
      FROM plantilla_positions pp
      JOIN departments d  ON d.id  = pp.plantilla_department_id AND d.archived_at IS NULL
      LEFT JOIN divisions dv  ON dv.id  = pp.plantilla_division_id AND dv.archived_at IS NULL
      LEFT JOIN sub_units osu ON osu.id = pp.plantilla_sub_unit_id
      LEFT JOIN employees e   ON e.plantilla_id = pp.id
      LEFT JOIN departments ddp ON ddp.id = e.deployed_department_id AND ddp.archived_at IS NULL
      LEFT JOIN divisions   ddv ON ddv.id = e.deployed_division_id AND ddv.archived_at IS NULL
      LEFT JOIN sub_units   dsu ON dsu.id = e.deployed_sub_unit_id
      WHERE ${conditions.join(' AND ')}
      ORDER BY pp.item_number
    `, params);
    return rows;
  }

  return { tree, divisions, divisionEmployees, subUnits, plantilla };
}

function createError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createOrganizationReadService };
