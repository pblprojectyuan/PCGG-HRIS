const express = require('express');
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { createInternalReportService } = require('../modules/compliance-records/internal-report-service');

const router = express.Router();
const service = createInternalReportService(pool);
const reviewers = requireRole('HR Administrator', 'Super Administrator');
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

function handleError(res, error) {
  if (error.status && error.status < 500) {
    return res.status(error.status).json({ error: error.message, ...(error.code ? { code: error.code } : {}) });
  }
  console.error('Internal reports error:', error);
  return res.status(500).json({ error: 'An internal server error occurred.' });
}

router.get('/subjects', authenticate, async (req, res) => {
  try { res.json(await service.searchSubjects(req.query.search)); } catch (error) { handleError(res, error); }
});
router.get('/review', authenticate, reviewers, async (req, res) => {
  try { res.json(await service.listReview(req.user)); } catch (error) { handleError(res, error); }
});
router.get('/', authenticate, async (req, res) => {
  try { res.json(await service.listOwn(req.user)); } catch (error) { handleError(res, error); }
});
router.post('/', authenticate, async (req, res) => {
  try { res.status(201).json(await service.submit(req.user, req.body)); } catch (error) { handleError(res, error); }
});
router.put('/:id/review', authenticate, reviewers, async (req, res) => {
  try { res.json(await service.review(req.user, req.params.id, req.body)); } catch (error) { handleError(res, error); }
});
module.exports = router;
