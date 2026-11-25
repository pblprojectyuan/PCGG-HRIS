const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { HR_ROLES } = require('../middleware/access');
const { createEmploymentActionsService } = require('../modules/core-hr/employment-actions-service');

const service = createEmploymentActionsService(pool);

router.get('/', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    res.json(await service.list());
  } catch (err) {
    console.error('GET /employment-actions error:', err);
    res.status(500).json({ error: 'Unable to load employment actions.' });
  }
});

router.post('/', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    res.status(201).json(await service.create(req.user, req.body));
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('POST /employment-actions error:', err);
    res.status(500).json({ error: 'Unable to create employment action.' });
  }
});

router.put('/:id/checklist', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    const action = await service.updateChecklist(req.params.id, req.body?.checklist);
    if (!action) return res.status(404).json({ error: 'Offboarding action not found.' });
    res.json(action);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('PUT /employment-actions/:id/checklist error:', err);
    res.status(500).json({ error: 'Unable to update offboarding checklist.' });
  }
});

router.post('/:id/cancel', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    const action = await service.cancel(req.params.id, req.user);
    if (!action) return res.status(404).json({ error: 'Employment action not found.' });
    res.json(action);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('POST /employment-actions/:id/cancel error:', err);
    res.status(500).json({ error: 'Unable to cancel employment action.' });
  }
});

module.exports = router;
