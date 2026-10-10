/**
 * Training & Promotion Routes
 * 
 * GET  /api/training               — Get training records (filters: emp_id, status)
 * POST /api/training               — Add training record
 * PUT  /api/training/:id           — Update training record
 * GET  /api/training/promotions    — Get promotion requirements
 * POST /api/training/promotions    — Add promotion requirement
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { createTrainingService } = require('../modules/learning-development/training-service');

const trainingService = createTrainingService(pool);

// GET /api/training?emp_id=PCGG-2024-001&status=Verified
router.get('/', authenticate, async (req, res) => {
  try {
    res.json(await trainingService.listRecords(req.user, req.query));
  } catch (err) {
    console.error('GET /training error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/training
router.post('/', authenticate, async (req, res) => {
  try {
    const record = await trainingService.createRecord(req.user, req.body);
    res.status(201).json(record);
  } catch (err) {
    if (err.status === 403) return res.status(403).json({ error: err.message });
    console.error('POST /training error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// PUT /api/training/:id
router.put('/:id', authenticate, async (req, res) => {
  try {
    const record = await trainingService.updateRecord(req.user, req.params.id, req.body);
    if (!record) return res.status(404).json({ error: 'Training record not found.' });
    res.json(record);
  } catch (err) {
    if (err.status === 403) return res.status(403).json({ error: err.message });
    console.error('PUT /training/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/training/promotions — read-only promotion rules (all authenticated users for self-assessment)
router.get('/promotions', authenticate, async (req, res) => {
  try {
    res.json(await trainingService.listPromotionRequirements());
  } catch (err) {
    console.error('GET /training/promotions error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/training/promotions
router.post('/promotions', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    const requirement = await trainingService.createPromotionRequirement(req.body);
    res.status(201).json(requirement);
  } catch (err) {
    console.error('POST /training/promotions error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

module.exports = router;
