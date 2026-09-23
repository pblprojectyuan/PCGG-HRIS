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
         dd.name                                    AS deployed_division,
         ddp.name                                   AS deployed_department,
         su.name                                    AS deployed_sub_unit,
         su.description                             AS deployed_sub_unit_desc,
         e.is_detached_deployment
  FROM employees e
  LEFT JOIN plantilla_positions pp ON pp.id = e.plantilla_id
  LEFT JOIN divisions  od  ON od.id  = e.official_division_id
  LEFT JOIN departments odp ON odp.id = e.official_department_id
  LEFT JOIN divisions  dd  ON dd.id  = e.deployed_division_id
  LEFT JOIN departments ddp ON ddp.id = e.deployed_department_id
  LEFT JOIN sub_units  su  ON su.id  = e.deployed_sub_unit_id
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
                          'description', s.description, 'code', s.code)
                        ORDER BY s.name)
                FROM sub_units s WHERE s.division_id = dv.id AND s.is_active),
               '[]'::jsonb
             ) AS sub_units,
             (SELECT COUNT(*) FROM employees e WHERE e.deployed_division_id = dv.id)::int  AS deployed_count,
             (SELECT COUNT(*) FROM employees e WHERE e.official_division_id  = dv.id)::int  AS official_count
      FROM divisions dv
      JOIN departments d ON d.id = dv.department_id
      WHERE dv.is_active
      ORDER BY d.name, dv.id
    `);
    res.json(rows);
  } catch (err) {
    console.error('GET /divisions error:', err);
    res.status(500).json({ error: err.message });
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
    res.status(500).json({ error: err.message });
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
      where = `(e.official_division_id = $1
                OR EXISTS (SELECT 1 FROM plantilla_positions p
                           WHERE p.id = e.plantilla_id AND p.plantilla_division_id = $1))`;
      params = [divisionId];
    } else if (req.query.sub_unit_id) {
      const subUnitId = parseInt(req.query.sub_unit_id, 10);
      if (isNaN(subUnitId)) return res.status(400).json({ error: 'Invalid sub unit id.' });
      where = 'e.deployed_sub_unit_id = $2 AND e.deployed_division_id = $1';
      params = [divisionId, subUnitId];
    } else {
      // Direct deployment to the division OR to one of its sub units
      where = `(e.deployed_division_id = $1
                OR e.deployed_sub_unit_id IN (SELECT id FROM sub_units WHERE division_id = $1))`;
      params = [divisionId];
    }

    const { rows } = await pool.query(
      `${ROSTER_SELECT} WHERE ${where} ORDER BY e.last_name, e.first_name`, params);
    res.json({ type, division_id: divisionId, employees: rows });
  } catch (err) {
    console.error('GET /divisions/:id/employees error:', err);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/sub-units — sub units with their parent division/department
subUnitsRouter.get('/', authenticate, async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT s.id, s.name, s.description, s.code, s.division_id, s.department_id,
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
    res.status(500).json({ error: err.message });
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
    res.status(500).json({ error: err.message });
  }
});

// POST /api/plantilla — create a plantilla item (HR only)
plantillaRouter.post('/', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    const { item_number, item_code, position_title, salary_grade,
            appointment_status, plantilla_department_id, plantilla_division_id } = req.body;
    if (!item_number || !position_title) {
      return res.status(400).json({ error: 'item_number and position_title are required.' });
    }
    const sg = parseInt(salary_grade, 10);
    if (isNaN(sg) || sg < 1 || sg > 33) {
      return res.status(400).json({ error: 'salary_grade must be between 1 and 33.' });
    }
    if (!plantilla_department_id) {
      return res.status(400).json({ error: 'plantilla_department_id is required.' });
    }
    const { rows } = await pool.query(`
      INSERT INTO plantilla_positions
        (item_number, item_code, position_title, salary_grade, appointment_status,
         plantilla_department_id, plantilla_division_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *
    `, [item_number, item_code || null, position_title, sg,
        appointment_status || 'PERMANENT', plantilla_department_id,
        plantilla_division_id || null]);
    res.status(201).json(rows[0]);
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A plantilla item with that item number already exists.' });
    }
    console.error('POST /plantilla error:', err);
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/plantilla/:id — update a plantilla item (HR only)
plantillaRouter.put('/:id', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    const { item_number, item_code, position_title, salary_grade,
            appointment_status, plantilla_department_id, plantilla_division_id,
            occupancy_status, is_active } = req.body;
    const { rows } = await pool.query(`
      UPDATE plantilla_positions SET
        item_number             = COALESCE($1, item_number),
        item_code               = COALESCE($2, item_code),
        position_title          = COALESCE($3, position_title),
        salary_grade            = COALESCE($4, salary_grade),
        appointment_status      = COALESCE($5, appointment_status),
        plantilla_department_id = COALESCE($6, plantilla_department_id),
        plantilla_division_id   = $7,
        occupancy_status        = COALESCE($8, occupancy_status),
        is_active               = COALESCE($9, is_active),
        updated_at              = NOW()
      WHERE id = $10 RETURNING *
    `, [item_number, item_code, position_title, salary_grade,
        appointment_status, plantilla_department_id,
        plantilla_division_id === undefined ? null : plantilla_division_id,
        occupancy_status, is_active, req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'Plantilla item not found.' });
    res.json(rows[0]);
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A plantilla item with that item number already exists.' });
    }
    console.error('PUT /plantilla/:id error:', err);
    res.status(500).json({ error: err.message });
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
    if (!item) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Plantilla item not found.' });
    }
    if (item.occupancy_status === 'FILLED') {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'This plantilla item is already filled.' });
    }

    const { rows: emps } = await client.query(
      'SELECT emp_id, plantilla_id FROM employees WHERE emp_id = $1 FOR UPDATE', [emp_id]);
    if (!emps.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Employee not found.' });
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
        deployed_division_id   = COALESCE(deployed_division_id,   $3),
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
    res.status(500).json({ error: err.message });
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
      'UPDATE employees SET plantilla_id = NULL, updated_at = NOW() WHERE plantilla_id = $1 RETURNING emp_id',
      [req.params.id]);
    await client.query(
      `UPDATE plantilla_positions SET occupancy_status = 'VACANT', updated_at = NOW() WHERE id = $1`,
      [req.params.id]);
    await client.query('COMMIT');
    res.json({ message: 'Plantilla item vacated.', vacated_emp_id: rows[0]?.emp_id || null });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('POST /plantilla/:id/vacate error:', err);
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
});

module.exports = { divisionsRouter, plantillaRouter, subUnitsRouter };
