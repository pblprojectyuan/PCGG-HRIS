/**
 * Notification routes. Every route is behind authenticate and scoped to the
 * signed-in account (req.user.emp_id); no route takes a recipient id.
 *
 * GET  /api/notifications                  — My notifications (page, per_page, status, category, priority) + unread_count
 * GET  /api/notifications/unread-count     — Badge count + unread counts per module (sidebar dots)
 * PUT  /api/notifications/read-all         — Mark all (optionally one category) as read
 * PUT  /api/notifications/:id/read         — Mark one as read
 * PUT  /api/notifications/:id/unread       — Mark one as unread
 * PUT  /api/notifications/:id/dismiss      — Remove from my list (kept on record, never deleted)
 * POST /api/notifications/broadcast        — HR Administrator / Super Administrator only
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { HR_ROLES } = require('../middleware/access');
const { createNotificationService } = require('../modules/communications/notification-service');

const notificationService = createNotificationService(pool);

function sendError(res, err, label) {
  if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
  console.error(`${label} error:`, err);
  return res.status(500).json({ error: 'An internal server error occurred.' });
}

router.get('/unread-count', authenticate, async (req, res) => {
  try {
    res.json({
      unread_count: await notificationService.unreadCount(req.user),
      unread_modules: await notificationService.unreadModules(req.user),
    });
  } catch (err) { sendError(res, err, 'GET /notifications/unread-count'); }
});

router.get('/', authenticate, async (req, res) => {
  try {
    res.json(await notificationService.list(req.user, req.query));
  } catch (err) { sendError(res, err, 'GET /notifications'); }
});

router.put('/read-all', authenticate, async (req, res) => {
  try {
    res.json(await notificationService.markAllRead(req.user, req.body));
  } catch (err) { sendError(res, err, 'PUT /notifications/read-all'); }
});

router.post('/broadcast', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    res.status(201).json(await notificationService.broadcast(req.user, req.body));
  } catch (err) { sendError(res, err, 'POST /notifications/broadcast'); }
});

router.put('/:id/read', authenticate, async (req, res) => {
  try {
    res.json(await notificationService.setRead(req.user, req.params.id, true));
  } catch (err) { sendError(res, err, 'PUT /notifications/:id/read'); }
});

router.put('/:id/unread', authenticate, async (req, res) => {
  try {
    res.json(await notificationService.setRead(req.user, req.params.id, false));
  } catch (err) { sendError(res, err, 'PUT /notifications/:id/unread'); }
});

router.put('/:id/dismiss', authenticate, async (req, res) => {
  try {
    res.json(await notificationService.dismiss(req.user, req.params.id));
  } catch (err) { sendError(res, err, 'PUT /notifications/:id/dismiss'); }
});

module.exports = router;
