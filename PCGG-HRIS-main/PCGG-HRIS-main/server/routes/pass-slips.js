/**
 * Pass Slip Routes
 *
 * GET  /api/pass-slips           — List pass slips (scoped by role)
 * POST /api/pass-slips           — File a new pass slip
 * PUT  /api/pass-slips/:id/approve — Approve or reject a pass slip
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { createRequestEventPublisher } = require('../utils/request-events');
const events = createRequestEventPublisher(require('../db'));
const { createPassSlipService } = require('../modules/attendance/pass-slip-service');

const passSlipService = createPassSlipService(pool);

// Maps service errors (with a .status) to { error }; unexpected failures are a generic 500.
function handleError(res, err, label) {
  if (err.status && err.status < 500) {
    return res.status(err.status).json({ error: err.message });
  }
  if (err.code === 'PASS_SLIP_DATE_CHECK_FAILED') {
    return res.status(500).json({ error: 'Failed to validate pass slip.' });
  }
  console.error(`${label} error:`, err);
  return res.status(500).json({ error: 'An internal server error occurred.' });
}

// GET /api/pass-slips?date_from=...&date_to=...&status=...
router.get('/', authenticate, async (req, res) => {
  try {
    res.json(await passSlipService.listPassSlips(req.user, req.query));
  } catch (err) {
    handleError(res, err, 'GET /pass-slips');
  }
});

// POST /api/pass-slips
router.post('/', authenticate, async (req, res) => {
  try {
    const passSlip = await passSlipService.createPassSlip(req.user, req.body);
    await events.request('pass_slip', 'filed', passSlip, req.user);
    res.status(201).json(passSlip);
  } catch (err) {
    handleError(res, err, 'POST /pass-slips');
  }
});

// PUT /api/pass-slips/:id/approve
router.put(
  '/:id/approve',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator', 'Department Supervisor'),
  async (req, res) => {
    try {
      const reviewed = await passSlipService.reviewPassSlip(req.user, req.params.id, req.body);
      await events.request('pass_slip', 'reviewed', reviewed, req.user, req.body?.remarks);
      res.json(reviewed);
    } catch (err) {
      handleError(res, err, 'PUT /pass-slips/:id/approve');
    }
  }
);

module.exports = router;
