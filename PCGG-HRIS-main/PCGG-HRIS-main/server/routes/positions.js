/**
 * Positions Routes
 * 
 * Manages organizational positions with salary grades, hierarchy, and employee assignments
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const {
  createPositionService,
  POSITION_MANAGE_ROLES,
  POSITION_LIST_ROLES,
} = require('../modules/core-hr/position-service');

const positionService = createPositionService(pool);

function sendError(res, err, label) {
  if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
  console.error(label, err);
  return res.status(500).json({ error: 'An internal server error occurred.' });
}

// GET /api/positions - List all positions with filters
router.get('/', authenticate, requireRole(...POSITION_LIST_ROLES), async (req, res) => {
  try {
    res.json(await positionService.list(req.query));
  } catch (err) {
    sendError(res, err, 'GET /positions error:');
  }
});

// GET /api/positions/hierarchy - Get position hierarchy tree
router.get('/hierarchy', authenticate, async (req, res) => {
  try {
    res.json(await positionService.getHierarchy());
  } catch (err) {
    sendError(res, err, 'GET /positions/hierarchy error:');
  }
});

// GET /api/positions/:id - Get single position
router.get('/:id', authenticate, async (req, res) => {
  try {
    const position = await positionService.getById(req.params.id);
    if (!position) return res.status(404).json({ error: 'Position not found.' });
    res.json(position);
  } catch (err) {
    sendError(res, err, 'GET /positions/:id error:');
  }
});

// GET /api/positions/:id/employees - Get employees in position
router.get('/:id/employees', authenticate, async (req, res) => {
  try {
    res.json(await positionService.listEmployees(req.params.id));
  } catch (err) {
    sendError(res, err, 'GET /positions/:id/employees error:');
  }
});

// POST /api/positions - Create new position (HR Admin only)
router.post('/', authenticate, requireRole(...POSITION_MANAGE_ROLES), async (req, res) => {
  const { title, salary_grade_id } = req.body;

  // Validate required fields and whitespace
  if (!title || !salary_grade_id) {
    return res.status(400).json({ error: 'Position title and salary grade are required fields. Please provide both to create a position.' });
  }

  if (typeof title === 'string' && title.trim() === '') {
    return res.status(400).json({ error: 'Position title cannot be empty or contain only whitespace. Please enter a valid position title.' });
  }

  try {
    res.status(201).json(await positionService.create(req.user, req.body));
  } catch (err) {
    sendError(res, err, 'POST /positions error:');
  }
});

// PUT /api/positions/:id - Update position (HR Admin only)
router.put('/:id', authenticate, requireRole(...POSITION_MANAGE_ROLES), async (req, res) => {
  try {
    res.json(await positionService.update(req.user, req.params.id, req.body));
  } catch (err) {
    sendError(res, err, 'PUT /positions/:id error:');
  }
});

// DELETE /api/positions/:id - Delete position (HR Admin only)
router.delete('/:id', authenticate, requireRole(...POSITION_MANAGE_ROLES), async (req, res) => {
  try {
    await positionService.remove(req.user, req.params.id);
    res.json({ message: 'Position deleted successfully.' });
  } catch (err) {
    sendError(res, err, 'DELETE /positions/:id error:');
  }
});

module.exports = router;
