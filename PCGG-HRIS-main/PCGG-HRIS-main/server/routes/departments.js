/**
 * Departments Routes
 * 
 * Manages organizational departments
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { createDepartmentService } = require('../modules/core-hr/department-service');

const departmentService = createDepartmentService(pool);

// GET /api/departments - List all departments with org-structure counts
router.get('/', authenticate, async (req, res) => {
  try {
    res.json(await departmentService.list());
  } catch (err) {
    console.error('GET /departments error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/departments/:id/employees?type=official|deployed
// Department-level roster mirroring the division roster:
//   official — plantilla items officially belonging to this department
//   deployed — employees actually deployed anywhere under it
//   (division or sub unit, including cross-deployed personnel)
router.get('/:id/employees', authenticate, async (req, res) => {
  try {
    res.json(await departmentService.listEmployees(req.params.id, req.query));
  } catch (err) {
    console.error('GET /departments/:id/employees error:', err);
    const status = err.status || 500;
    res.status(status).json({ error: status === 500 ? 'An internal server error occurred.' : err.message });
  }
});

// GET /api/departments/:id - Get single department
router.get('/:id', authenticate, async (req, res) => {
  try {
    const department = await departmentService.getById(req.params.id);
    if (!department) return res.status(404).json({ error: 'Department not found.' });
    res.json(department);
  } catch (err) {
    console.error('GET /departments/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/departments - Create new department
router.post('/', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    const department = await departmentService.create(req.body, req.user.emp_id);
    res.status(201).json(department);
  } catch (err) {
    console.error('POST /departments error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// PUT /api/departments/:id - Update department
router.put('/:id', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    const department = await departmentService.update(req.params.id, req.body, req.user.emp_id);
    if (!department) return res.status(404).json({ error: 'Department not found.' });
    res.json(department);
  } catch (err) {
    console.error('PUT /departments/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// PUT /api/departments/:id/archive - Archive department (never hard-delete, §5)
router.put('/:id/archive', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    const result = await departmentService.archive(req.params.id, req.user.emp_id);
    if (!result) return res.status(404).json({ error: 'Department not found.' });
    res.json(result);
  } catch (err) {
    console.error('PUT /departments/:id/archive error:', err);
    if (err.status) return res.status(err.status).json({ error: err.message });
    if (err.code === '23503') {
      return res.status(409).json({ error: 'Cannot archive: this department still has related records elsewhere in the system.' });
    }
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

module.exports = router;
