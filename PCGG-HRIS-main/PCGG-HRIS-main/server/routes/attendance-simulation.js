const express = require('express');
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { HR_ROLES } = require('../middleware/access');
const { createAttendanceSimulationService } = require('../modules/attendance/attendance-simulation-service');

const router = express.Router();
const simulation = createAttendanceSimulationService(pool);

function sendError(res, error) {
  if (error.status >= 400 && error.status < 500) {
    return res.status(error.status).json({ error: error.message });
  }
  if (error.status === 503) {
    res.set('Retry-After', '5');
    return res.status(503).json({ error: error.message });
  }
  console.error('Attendance simulation failed:', error);
  return res.status(500).json({ error: 'Attendance simulation failed.' });
}

router.get('/today', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    res.json(await simulation.getState(req.user.emp_id, req.query.mode || 'regular', req.query.date));
  } catch (error) { sendError(res, error); }
});

router.post('/clock-in', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    res.status(201).json(await simulation.clockIn(
      req.user.emp_id, req.body.mode || 'regular', req.body.effective_timestamp
    ));
  } catch (error) { sendError(res, error); }
});

router.post('/clock-out', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    res.json(await simulation.clockOut(
      req.user.emp_id, req.body.mode || 'regular', req.body.effective_timestamp
    ));
  } catch (error) { sendError(res, error); }
});

router.post('/reset', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    res.json(await simulation.reset(req.user.emp_id, req.body.mode || 'regular', req.body.date));
  } catch (error) { sendError(res, error); }
});

router.put('/sessions/:id', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    res.json(await simulation.editSession(
      req.user.emp_id, req.params.id, req.body.mode || 'regular',
      req.body.effective_time_in, req.body.effective_time_out
    ));
  } catch (error) { sendError(res, error); }
});

module.exports = router;
