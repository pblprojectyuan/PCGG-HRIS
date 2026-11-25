/**
 * Positions Routes (read-only)
 *
 * Legacy `positions` lookup kept for the employee pages. Position management
 * lives in the Plantilla module.
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const {
  createPositionService,
  POSITION_LIST_ROLES,
} = require('../modules/core-hr/position-service');

const positionService = createPositionService(pool);

// GET /api/positions - List legacy positions with filters
router.get('/', authenticate, requireRole(...POSITION_LIST_ROLES), async (req, res) => {
  try {
    res.json(await positionService.list(req.query));
  } catch (err) {
    if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
    console.error('GET /positions error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

module.exports = router;
