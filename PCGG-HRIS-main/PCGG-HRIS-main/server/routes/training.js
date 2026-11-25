/**
 * Training (Learning & Development) Routes — read-only
 *
 * GET  /api/training    — L&D entries from employee PDS (filter: emp_id)
 *
 * Entries are added and edited in the employee's PDS (CS Form 212, Section VI).
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate } = require('../middleware/auth');
const { createTrainingService } = require('../modules/learning-development/training-service');

const trainingService = createTrainingService(pool);

// GET /api/training?emp_id=PCGG-2024-001
router.get('/', authenticate, async (req, res) => {
  try {
    res.json(await trainingService.listRecords(req.user, req.query));
  } catch (err) {
    if (err.status === 413 && err.code === 'RESOURCE_LIMIT') {
      return res.status(413).json({ error: err.message, code: 'RESOURCE_LIMIT' });
    }
    console.error('GET /training error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

module.exports = router;
