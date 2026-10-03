/**
 * Organizational Structure, Plantilla Positions & Deployment routes.
 *
 * Mounted at:
 *   /api/divisions   — org hierarchy + division rosters
 *   /api/sub-units   — deployment sub-unit list
 *   /api/plantilla   — plantilla item registry
 *
 * The roster endpoints distinguish two different populations per the
 * spec: OFFICIAL (the division a plantilla item belongs to) vs DEPLOYED
 * (where the employee is actually assigned, possibly a sub unit or a
 * different division entirely — "detached" deployment).
 *
 * Terminology: "sub units" (sub_units table) were formerly "sections".
 * sub_units.name is the generic label ('Sub Unit 1', ...) and
 * sub_units.description carries the real office name
 * ('Commission Secretariat', 'Cash Section', 'Docket Section').
 */
const express = require('express');
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');

const HR_ROLES = ['Super Administrator', 'HR Administrator'];

const divisionsRouter = express.Router();
const plantillaRouter = express.Router();
const subUnitsRouter = express.Router();
const organizationRouter = express.Router();

async function validatePlantilla(item, db = pool) {
  const fail = message => { throw Object.assign(new Error(message), { status: 400 }); };
  if (!item.item_number?.trim() || !item.position_title?.trim()) fail('Item number and position title are required.');
  if (!Number.isInteger(Number(item.salary_grade)) || Number(item.salary_grade) < 1 || Number(item.salary_grade) > 33) fail('Salary grade must be an integer between 1 and 33.');
  if (!['PERMANENT', 'CO-TERMINUS', 'CONTRACTUAL', 'CASUAL'].includes(item.appointment_status)) fail('Invalid appointment status.');
  for (const key of ['plantilla_department_id', 'plantilla_division_id', 'plantilla_sub_unit_id']) {
    if (item[key] != null && (!Number.isSafeInteger(Number(item[key])) || Number(item[key]) <= 0)) fail('Invalid organization id.');
  }
  const dept = await db.query('SELECT id FROM departments WHERE id=$1 AND is_active', [item.plantilla_department_id]);
  if (!dept.rows.length) fail('Select an active department.');
  if (item.plantilla_division_id != null) {
    const div = await db.query('SELECT id FROM divisions WHERE id=$1 AND department_id=$2 AND is_active', [item.plantilla_division_id, item.plantilla_department_id]);
    if (!div.rows.length) fail('Division does not belong to the selected department.');
  }
  if (item.plantilla_sub_unit_id != null) {
    const sub = await db.query('SELECT id FROM sub_units WHERE id=$1 AND department_id=$2 AND division_id IS NOT DISTINCT FROM $3::integer AND is_active', [item.plantilla_sub_unit_id, item.plantilla_department_id, item.plantilla_division_id ?? null]);
    if (!sub.rows.length) fail('Sub unit does not belong to the selected office.');
  }
}

organizationRouter.get('/tree', authenticate, async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT d.id, d.name, d.code, d.is_active,
        (SELECT count(*)::int FROM divisions dv WHERE dv.department_id=d.id AND dv.is_active) AS division_count,
        (SELECT count(*)::int FROM sub_units s WHERE s.department_id=d.id AND s.is_active) AS sub_unit_count,
        (SELECT count(*)::int FROM employees e WHERE e.deployed_department_id=d.id) AS deployed_count,
        COALESCE((SELECT jsonb_agg(jsonb_build_object(
          'id', dv.id, 'name', dv.name, 'code', dv.code, 'department_id', d.id,
          'official_count', (SELECT count(*) FROM employees e JOIN plantilla_positions p ON p.id=e.plantilla_id WHERE p.plantilla_division_id=dv.id),
          'deployed_count', (SELECT count(*) FROM employees e WHERE e.deployed_division_id=dv.id),
          'sub_units', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'description', s.description,
            'display_name', s.name || ' - ' || s.description, 'department_id', s.department_id, 'division_id', s.division_id,
            'deployed_count', (SELECT count(*) FROM employees e WHERE e.deployed_sub_unit_id=s.id)) ORDER BY s.id)
            FROM sub_units s WHERE s.division_id=dv.id AND s.is_active), '[]'::jsonb)
        ) ORDER BY dv.id) FROM divisions dv WHERE dv.department_id=d.id AND dv.is_active), '[]'::jsonb) AS divisions,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'description', s.description,
          'display_name', s.name || ' - ' || s.description, 'department_id', s.department_id, 'division_id', s.division_id,
          'deployed_count', (SELECT count(*) FROM employees e WHERE e.deployed_sub_unit_id=s.id)) ORDER BY s.id)
          FROM sub_units s WHERE s.department_id=d.id AND s.division_id IS NULL AND s.is_active), '[]'::jsonb) AS sub_units
      FROM departments d ORDER BY d.name`);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Unable to load organization tree.' });
  }
});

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
  LEFT JOIN plantilla_positions pp ON pp.id = e.plantilla_id
  LEFT JOIN divisions  od  ON od.id  = pp.plantilla_division_id
  LEFT JOIN departments odp ON odp.id = pp.plantilla_department_id
  LEFT JOIN divisions  dd  ON dd.id  = e.deployed_division_id
  LEFT JOIN departments ddp ON ddp.id = e.deployed_department_id
  LEFT JOIN sub_units  su  ON su.id  = e.deployed_sub_unit_id
  LEFT JOIN sub_units  osu ON osu.id = pp.plantilla_sub_unit_id
`;

// GET /api/divisions — full hierarchy: departments -> divisions -> sub units
divisionsRouter.get('/', authenticate, async (req, res) => {
  try {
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
             (SELECT COUNT(*) FROM employees e JOIN plantilla_positions pp ON pp.id = e.plantilla_id WHERE pp.plantilla_division_id = dv.id)::int AS official_count
      FROM divisions dv
      JOIN departments d ON d.id = dv.department_id
      WHERE dv.is_active
      ORDER BY d.name, dv.id
    `);
    res.json(rows);
  } catch (err) {
    console.error('GET /divisions error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/divisions — create a division/office under a department (HR only)
divisionsRouter.post('/', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    const { name, code, department_id } = req.body;
    if (!name || !department_id) {
      return res.status(400).json({ error: 'name and department_id are required.' });
    }
    const { rows } = await pool.query(`
      INSERT INTO divisions (department_id, name, code)
      VALUES ($1, $2, $3) RETURNING *
    `, [department_id, name, code || null]);
    res.status(201).json(rows[0]);
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A division with that name already exists under this department.' });
    }
    console.error('POST /divisions error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// DELETE /api/divisions/:id — remove a division/office (HR only).
// Blocked while it still owns sub units, plantilla items, or has
// employees officially/actually assigned to it — returns a specific
// message per blocker instead of letting the RESTRICT FK error surface.
divisionsRouter.delete('/:id', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    const divId = parseInt(req.params.id, 10);
    if (isNaN(divId)) return res.status(400).json({ error: 'Invalid division id.' });

    const { rows: divRows } = await pool.query('SELECT id, name FROM divisions WHERE id = $1', [divId]);
    if (!divRows.length) return res.status(404).json({ error: 'Division not found.' });

    const [subs, items, officials, deployed] = await Promise.all([
      pool.query('SELECT COUNT(*)::int n FROM sub_units WHERE division_id = $1', [divId]),
      pool.query('SELECT COUNT(*)::int n FROM plantilla_positions WHERE plantilla_division_id = $1', [divId]),
      pool.query('SELECT COUNT(*)::int n FROM employees WHERE official_division_id = $1', [divId]),
      pool.query('SELECT COUNT(*)::int n FROM employees WHERE deployed_division_id = $1', [divId]),
    ]);
    if (subs.rows[0].n > 0) {
      return res.status(409).json({ error: `Cannot delete: ${subs.rows[0].n} sub unit(s) still belong to this division. Delete or reassign them first.` });
    }
    if (items.rows[0].n > 0) {
      return res.status(409).json({ error: `Cannot delete: ${items.rows[0].n} plantilla item(s) are still assigned to this division. Reassign or delete them first.` });
    }
    if (officials.rows[0].n > 0 || deployed.rows[0].n > 0) {
      const n = Math.max(officials.rows[0].n, deployed.rows[0].n);
      return res.status(409).json({ error: `Cannot delete: ${n} employee(s) are officially assigned or deployed to this division. Reassign them first.` });
    }

    await pool.query('DELETE FROM divisions WHERE id = $1', [divId]);
    res.json({ message: `Division "${divRows[0].name}" deleted.` });
  } catch (err) {
    console.error('DELETE /divisions/:id error:', err);
    if (err.code === '23503') {
      return res.status(409).json({ error: 'Cannot delete: this division still has related records elsewhere in the system.' });
    }
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/divisions/:id/employees?type=official|deployed[&sub_unit_id=]
// type=official — employees whose plantilla item officially belongs to
//   this division (employee.official_division_id or the plantilla item's
//   own plantilla_division_id).
// type=deployed — employees actually deployed to this division; pass
//   sub_unit_id to narrow to one sub unit.
divisionsRouter.get('/:id/employees', authenticate, async (req, res) => {
  try {
    const divisionId = parseInt(req.params.id, 10);
    if (isNaN(divisionId)) return res.status(400).json({ error: 'Invalid division id.' });
    const type = req.query.type === 'official' ? 'official' : 'deployed';

    let where, params;
    if (type === 'official') {
      where = 'pp.plantilla_division_id = $1';
      params = [divisionId];
    } else if (req.query.sub_unit_id) {
      const subUnitId = parseInt(req.query.sub_unit_id, 10);
      if (isNaN(subUnitId)) return res.status(400).json({ error: 'Invalid sub unit id.' });
      where = 'e.deployed_sub_unit_id = $2 AND e.deployed_division_id = $1';
      params = [divisionId, subUnitId];
    } else {
      // Direct deployment to the division OR to one of its sub units
      where = 'e.deployed_division_id = $1';
      params = [divisionId];
    }

    const { rows } = await pool.query(
      `${ROSTER_SELECT} WHERE ${where} ORDER BY e.last_name, e.first_name`, params);
    res.json({ type, division_id: divisionId, employees: rows });
  } catch (err) {
    console.error('GET /divisions/:id/employees error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/sub-units — sub units with their parent division/department
subUnitsRouter.get('/', authenticate, async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT s.id, s.name, s.description, s.name || ' - ' || s.description AS display_name, s.code, s.division_id, s.department_id,
             dv.name AS division_name, d.name AS department_name,
             (SELECT COUNT(*) FROM employees e WHERE e.deployed_sub_unit_id = s.id)::int AS deployed_count
      FROM sub_units s
      JOIN departments d ON d.id = s.department_id
      LEFT JOIN divisions dv ON dv.id = s.division_id
      WHERE s.is_active
      ORDER BY d.name, s.name
    `);
    res.json(rows);
  } catch (err) {
    console.error('GET /sub-units error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/plantilla?status=PERMANENT,CO-TERMINUS — plantilla registry
plantillaRouter.get('/', authenticate, async (req, res) => {
  try {
    const conditions = ['pp.is_active'];
    const params = [];
    if (req.query.status) {
      const statuses = String(req.query.status).split(',')
        .map(s => s.trim().toUpperCase())
        .filter(s => ['PERMANENT', 'CO-TERMINUS', 'CONTRACTUAL', 'CASUAL'].includes(s));
      if (statuses.length) {
        params.push(statuses);
        conditions.push(`pp.appointment_status = ANY($${params.length})`);
      }
    }
    if (req.query.occupancy) {
      const occ = String(req.query.occupancy).toUpperCase();
      if (['FILLED', 'VACANT'].includes(occ)) {
        params.push(occ);
        conditions.push(`pp.occupancy_status = $${params.length}`);
      }
    }
    if (req.query.division_id) {
      params.push(parseInt(req.query.division_id, 10));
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
      JOIN departments d  ON d.id  = pp.plantilla_department_id
      LEFT JOIN divisions dv  ON dv.id  = pp.plantilla_division_id
      LEFT JOIN sub_units osu ON osu.id = pp.plantilla_sub_unit_id
      LEFT JOIN employees e   ON e.plantilla_id = pp.id
      LEFT JOIN departments ddp ON ddp.id = e.deployed_department_id
      LEFT JOIN divisions   ddv ON ddv.id = e.deployed_division_id
      LEFT JOIN sub_units   dsu ON dsu.id = e.deployed_sub_unit_id
      WHERE ${conditions.join(' AND ')}
      ORDER BY pp.item_number
    `, params);
    res.json(rows);
  } catch (err) {
    console.error('GET /plantilla error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/plantilla — create a plantilla item (HR only)
plantillaRouter.post('/', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    const { item_number, item_code, position_title, salary_grade,
            appointment_status, plantilla_department_id, plantilla_division_id,
            plantilla_sub_unit_id } = req.body;
    if (!item_number || !position_title) {
      return res.status(400).json({ error: 'item_number and position_title are required.' });
    }
    await validatePlantilla({ ...req.body, appointment_status: appointment_status || 'PERMANENT' });
    const sg = Number(salary_grade);
    if (isNaN(sg) || sg < 1 || sg > 33) {
      return res.status(400).json({ error: 'salary_grade must be between 1 and 33.' });
    }
    if (!plantilla_department_id) {
      return res.status(400).json({ error: 'plantilla_department_id is required.' });
    }
    const { rows } = await pool.query(`
      INSERT INTO plantilla_positions
        (item_number, item_code, position_title, salary_grade, appointment_status,
         plantilla_department_id, plantilla_division_id, plantilla_sub_unit_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *
    `, [item_number, item_code || null, position_title, sg,
        appointment_status || 'PERMANENT', plantilla_department_id,
        plantilla_division_id || null, plantilla_sub_unit_id || null]);
    res.status(201).json(rows[0]);
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A plantilla item with that item number already exists.' });
    }
    console.error('POST /plantilla error:', err);
    const status = err.status || (['23503', '23514', '22P02'].includes(err.code) ? 400 : 500);
    res.status(status).json({ error: status === 500 ? 'An internal server error occurred.' : err.message });
  }
});

// PUT /api/plantilla/:id — update a plantilla item (HR only)
plantillaRouter.put('/:id', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  if (req.body.occupancy_status !== undefined) return res.status(400).json({ error: 'Occupancy is derived from employee assignments. Use assign or vacate.' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const current = await client.query('SELECT * FROM plantilla_positions WHERE id=$1 FOR UPDATE', [req.params.id]);
    if (!current.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Plantilla item not found.' });
    }
    const fields = ['item_number', 'item_code', 'position_title', 'salary_grade', 'appointment_status', 'plantilla_department_id', 'plantilla_division_id', 'plantilla_sub_unit_id', 'is_active'];
    const item = { ...current.rows[0] };
    for (const field of fields) if (req.body[field] !== undefined) item[field] = req.body[field];
    await validatePlantilla(item, client);
    const { rows } = await client.query(`UPDATE plantilla_positions SET ${fields.map((f, i) => `${f}=$${i + 1}`).join(', ')}, updated_at=NOW() WHERE id=$10 RETURNING *`, [...fields.map(f => item[f]), req.params.id]);
    await client.query('COMMIT');
    res.json(rows[0]);
  } catch (err) {
    await client.query('ROLLBACK');
    const status = err.status || (err.code === '23505' ? 409 : ['23503', '23514', '22P02'].includes(err.code) ? 400 : 500);
    res.status(status).json({ error: status === 500 ? 'An internal server error occurred.' : err.message });
  } finally {
    client.release();
  }
});

// DELETE /api/plantilla/:id — remove a plantilla item (HR only).
// FILLED items must be vacated first so no employee is left pointing
// at a deleted row.
plantillaRouter.delete('/:id', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT id, item_number, occupancy_status FROM plantilla_positions WHERE id = $1',
      [req.params.id]);
    const item = rows[0];
    if (!item) return res.status(404).json({ error: 'Plantilla item not found.' });
    if (item.occupancy_status === 'FILLED') {
      return res.status(409).json({
        error: `Plantilla item ${item.item_number} is FILLED. Vacate it before deleting.` });
    }
    await pool.query('DELETE FROM plantilla_positions WHERE id = $1', [req.params.id]);
    res.json({ message: `Plantilla item ${item.item_number} deleted.` });
  } catch (err) {
    console.error('DELETE /plantilla/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/plantilla/:id/assign — seat an employee on a plantilla item.
// Copies the item's official department/division onto the employee's
// official_* columns and marks the item FILLED. The employee's deployed_*
// columns are untouched — deployment is managed separately via
// POST /api/employees/deploy.
plantillaRouter.post('/:id/assign', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  const client = await pool.connect();
  try {
    const { emp_id } = req.body;
    if (!emp_id) return res.status(400).json({ error: 'emp_id is required.' });
    await client.query('BEGIN');

    const { rows: items } = await client.query(
      'SELECT * FROM plantilla_positions WHERE id = $1 FOR UPDATE', [req.params.id]);
    const item = items[0];
    if (!item || !item.is_active) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Active plantilla item not found.' });
    }
    if (item.occupancy_status === 'FILLED') {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'This plantilla item is already filled.' });
    }

    const { rows: emps } = await client.query(
      'SELECT emp_id, plantilla_id, status FROM employees WHERE emp_id = $1 FOR UPDATE', [emp_id]);
    if (!emps.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Employee not found.' });
    }
    if (String(emps[0].status).toUpperCase() === 'INACTIVE') {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Reactivate the employee before assigning a plantilla item.' });
    }
    if (emps[0].plantilla_id) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Employee already occupies a plantilla item. Vacate it first.' });
    }

    await client.query(`
      UPDATE employees SET
        plantilla_id           = $1,
        official_department_id = $2,
        official_division_id   = $3,
        -- Default deployment to the official office when none is set yet
        deployed_department_id = COALESCE(deployed_department_id, $2),
        deployed_division_id   = CASE WHEN deployed_department_id IS NULL THEN $3 ELSE deployed_division_id END,
        updated_at             = NOW()
      WHERE emp_id = $4
    `, [item.id, item.plantilla_department_id, item.plantilla_division_id, emp_id]);
    await client.query(
      `UPDATE plantilla_positions SET occupancy_status = 'FILLED', updated_at = NOW() WHERE id = $1`,
      [item.id]);

    await client.query('COMMIT');
    res.json({ message: 'Employee assigned to plantilla item.', plantilla_id: item.id, emp_id });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('POST /plantilla/:id/assign error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  } finally {
    client.release();
  }
});

// POST /api/plantilla/:id/vacate — unseat the occupant (HR only)
plantillaRouter.post('/:id/vacate', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      'UPDATE employees SET plantilla_id = NULL, official_department_id = NULL, official_division_id = NULL, updated_at = NOW() WHERE plantilla_id = $1 RETURNING emp_id',
      [req.params.id]);
    await client.query(
      `UPDATE plantilla_positions SET occupancy_status = 'VACANT', updated_at = NOW() WHERE id = $1`,
      [req.params.id]);
    await client.query('COMMIT');
    res.json({ message: 'Plantilla item vacated.', vacated_emp_id: rows[0]?.emp_id || null });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('POST /plantilla/:id/vacate error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  } finally {
    client.release();
  }
});

module.exports = { divisionsRouter, plantillaRouter, subUnitsRouter, organizationRouter };
