/**
 * Attendance Status Routes (DTR remarks)
 *
 * GET /api/attendance-statuses            — Active statuses (?include_inactive=true for HR: all)
 * POST /api/attendance-statuses           — Add a status (HR only)
 * PUT /api/attendance-statuses/:id        — Edit name, description, order or active flag (HR only)
 * PUT /api/attendance-statuses/:id/active — Activate / deactivate a custom status (HR only)
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { HR_ROLES } = require('../middleware/access');
const { createAttendanceStatusService } = require('../modules/attendance/attendance-status-service');

const statusService = createAttendanceStatusService(pool);

function handleError(res, err, label) {
  if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
  console.error(`${label} error:`, err);
  return res.status(500).json({ error: 'An internal server error occurred.' });
}

router.get('/', authenticate, async (req, res) => {
  try {
    const wantsAll = req.query.include_inactive === 'true' && HR_ROLES.includes(req.user.role);
    res.json(await statusService.list({ includeInactive: wantsAll }));
  } catch (err) {
    handleError(res, err, 'GET /attendance-statuses');
  }
});

router.post('/', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    res.status(201).json(await statusService.create(req.user, req.body));
  } catch (err) {
    handleError(res, err, 'POST /attendance-statuses');
  }
});

router.put('/:id', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    if (!/^\d+$/.test(req.params.id)) return res.status(404).json({ error: 'Attendance status not found.' });
    const status = await statusService.update(req.user, Number(req.params.id), req.body || {});
    if (!status) return res.status(404).json({ error: 'Attendance status not found.' });
    res.json(status);
  } catch (err) {
    handleError(res, err, 'PUT /attendance-statuses/:id');
  }
});

router.put('/:id/active', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    if (!/^\d+$/.test(req.params.id)) return res.status(404).json({ error: 'Attendance status not found.' });
    const status = await statusService.setActive(req.user, Number(req.params.id), req.body?.is_active);
    if (!status) return res.status(404).json({ error: 'Attendance status not found.' });
    res.json(status);
  } catch (err) {
    handleError(res, err, 'PUT /attendance-statuses/:id/active');
  }
});

module.exports = router;
