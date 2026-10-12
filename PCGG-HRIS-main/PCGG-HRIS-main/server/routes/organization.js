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
const { createOrganizationReadService } = require('../modules/core-hr/organization-read-service');
const { createOrganizationWriteService } = require('../modules/core-hr/organization-write-service');
const { createPlantillaService } = require('../modules/core-hr/plantilla-service');
const organizationReadService = createOrganizationReadService(pool);
const organizationWriteService = createOrganizationWriteService(pool);
const plantillaService = createPlantillaService(pool);

organizationRouter.get('/tree', authenticate, async (req, res) => {
  try {
    res.json(await organizationReadService.tree());
  } catch (err) {
    res.status(500).json({ error: 'Unable to load organization tree.' });
  }
});

// GET /api/divisions — full hierarchy: departments -> divisions -> sub units
divisionsRouter.get('/', authenticate, async (req, res) => {
  try {
    res.json(await organizationReadService.divisions());
  } catch (err) {
    console.error('GET /divisions error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/divisions — create a division/office under a department (HR only)
divisionsRouter.post('/', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    const division = await organizationWriteService.createDivision(req.body);
    res.status(201).json(division);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A division with that name already exists under this department.' });
    }
    console.error('POST /divisions error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// PUT /api/divisions/:id/archive — archive a division/office (HR only).
// Blocked while it still owns sub units, plantilla items, or has
// employees officially/actually assigned to it — returns a specific
// message per blocker instead of letting the RESTRICT FK error surface.
divisionsRouter.put('/:id/archive', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    const result = await organizationWriteService.archiveDivision(req.params.id, req.user.emp_id);
    if (!result) return res.status(404).json({ error: 'Division not found.' });
    res.json(result);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('PUT /divisions/:id/archive error:', err);
    if (err.code === '23503') {
      return res.status(409).json({ error: 'Cannot archive: this division still has related records elsewhere in the system.' });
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
    res.json(await organizationReadService.divisionEmployees(req.params.id, req.query));
  } catch (err) {
    console.error('GET /divisions/:id/employees error:', err);
    const status = err.status || 500;
    res.status(status).json({ error: status === 500 ? 'An internal server error occurred.' : err.message });
  }
});

// GET /api/sub-units — sub units with their parent division/department
subUnitsRouter.get('/', authenticate, async (req, res) => {
  try {
    res.json(await organizationReadService.subUnits());
  } catch (err) {
    console.error('GET /sub-units error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/plantilla?status=PERMANENT,CO-TERMINUS — plantilla registry
plantillaRouter.get('/', authenticate, async (req, res) => {
  try {
    res.json(await organizationReadService.plantilla(req.query));
  } catch (err) {
    console.error('GET /plantilla error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/plantilla — create a plantilla item (HR only)
plantillaRouter.post('/', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    const item = await plantillaService.create(req.body);
    res.status(201).json(item);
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
  try {
    const item = await plantillaService.update(req.params.id, req.body);
    if (!item) return res.status(404).json({ error: 'Plantilla item not found.' });
    res.json(item);
  } catch (err) {
    const status = err.status || (err.code === '23505' ? 409 : ['23503', '23514', '22P02'].includes(err.code) ? 400 : 500);
    res.status(status).json({ error: status === 500 ? 'An internal server error occurred.' : err.message });
  }
});

// PUT /api/plantilla/:id/archive — archive a plantilla item (HR only).
// FILLED items must be vacated first so no employee is left pointing
// at an archived row. Items are archived, never hard-deleted (§5).
plantillaRouter.put('/:id/archive', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    const result = await plantillaService.archive(req.params.id, req.user.emp_id);
    if (!result) return res.status(404).json({ error: 'Plantilla item not found.' });
    res.json(result);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('PUT /plantilla/:id/archive error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/plantilla/:id/assign — seat an employee on a plantilla item.
// Copies the item's official department/division onto the employee's
// official_* columns and marks the item FILLED. The employee's deployed_*
// columns are untouched — deployment is managed separately via
// POST /api/employees/deploy.
plantillaRouter.post('/:id/assign', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    const result = await plantillaService.assign(req.params.id, req.body.emp_id);
    res.json(result);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('POST /plantilla/:id/assign error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/plantilla/:id/vacate — unseat the occupant (HR only)
plantillaRouter.post('/:id/vacate', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    res.json(await plantillaService.vacate(req.params.id));
  } catch (err) {
    console.error('POST /plantilla/:id/vacate error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

module.exports = { divisionsRouter, plantillaRouter, subUnitsRouter, organizationRouter };
