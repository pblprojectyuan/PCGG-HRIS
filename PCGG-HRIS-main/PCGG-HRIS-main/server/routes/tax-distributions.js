/**
 * Tax Distribution Routes
 * 
 * Manages 13th/14th month pay tax distributions
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { createTaxDistributionService } = require('../modules/compensation/tax-distribution-service');

const taxDistributionService = createTaxDistributionService(pool);

// GET /api/tax-distributions/settings - Get bonus type settings (moved before /:id to avoid route conflict)
router.get('/settings', authenticate, async (req, res) => {
  try {
    res.json(await taxDistributionService.getSettings());
  } catch (err) {
    console.error('GET /tax-distributions/settings error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/tax-distributions - List all distributions
router.get('/', authenticate, async (req, res) => {
  try {
    res.json(await taxDistributionService.list(req.user, req.query));
  } catch (err) {
    console.error('GET /tax-distributions error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/tax-distributions/:id - Get single distribution
router.get('/:id', authenticate, async (req, res) => {
  try {
    const record = await taxDistributionService.getById(req.user, req.params.id);
    if (!record) return res.status(404).json({ error: 'Tax distribution not found.' });
    res.json(record);
  } catch (err) {
    if (err.status === 403) return res.status(403).json({ error: err.message });
    console.error('GET /tax-distributions/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/tax-distributions - Create new distribution
router.post('/', authenticate, requireRole('Super Administrator', 'HR Administrator', 'Payroll Officer'), async (req, res) => {
  try {
    const distribution = await taxDistributionService.create(req.body, req.user.emp_id);
    res.status(201).json(distribution);
  } catch (err) {
    console.error('POST /tax-distributions error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// PUT /api/tax-distributions/:id - Update distribution
router.put('/:id', authenticate, requireRole('Super Administrator', 'HR Administrator', 'Payroll Officer'), async (req, res) => {
  try {
    const distribution = await taxDistributionService.update(req.params.id, req.body, req.user.emp_id);
    if (!distribution) return res.status(404).json({ error: 'Tax distribution not found.' });
    res.json(distribution);
  } catch (err) {
    console.error('PUT /tax-distributions/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// DELETE /api/tax-distributions/:id - Cancel distribution
router.delete('/:id', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    const result = await taxDistributionService.cancel(req.params.id, req.user.emp_id);
    if (!result) return res.status(404).json({ error: 'Tax distribution not found.' });
    res.json(result);
  } catch (err) {
    console.error('DELETE /tax-distributions/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/tax-distributions/settings/:id - Update setting (using POST for frontend compatibility)
router.post('/settings/:id', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    const setting = await taxDistributionService.updateSetting(req.params.id, req.body);
    if (!setting) return res.status(404).json({ error: 'Setting not found.' });
    res.json(setting);
  } catch (err) {
    console.error('POST /tax-distributions/settings/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// PUT /api/tax-distributions/settings/:id - Update setting (alternative PUT endpoint)
router.put('/settings/:id', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    const setting = await taxDistributionService.updateSetting(req.params.id, req.body);
    if (!setting) return res.status(404).json({ error: 'Setting not found.' });
    res.json(setting);
  } catch (err) {
    console.error('PUT /tax-distributions/settings/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/tax-distributions/calculate - Calculate tax distribution
router.post('/calculate', authenticate, async (req, res) => {
  try {
    const result = await taxDistributionService.calculate(req.body);
    if (!result) return res.status(404).json({ error: 'Employee not found or not assigned to salary grade.' });
    res.json(result);
  } catch (err) {
    console.error('POST /tax-distributions/calculate error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

module.exports = router;
