/**
 * Administrative Cases Routes
 *
 * Manages employee administrative cases including disciplinary actions and investigations.
 * All endpoints require HR Administrator or Super Administrator role.
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { createAdministrativeCaseService } = require('../modules/compliance-records/administrative-case-service');
const { createComplianceReviewService } = require('../modules/compliance-records/compliance-review-service');

const caseService = createAdministrativeCaseService(pool);
const reviewService = createComplianceReviewService(pool);

// Forwards client-safe service errors (status < 500); everything else is a generic 500.
function sendError(res, err, label) {
  if (err.status && err.status < 500) {
    return res.status(err.status).json({ error: err.message });
  }
  console.error(`${label} error:`, err);
  return res.status(500).json({ error: 'An internal server error occurred.' });
}

// GET /api/administrative-cases — List cases (query: emp_id, status, severity, date_from, date_to)
router.get(
  '/',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    try {
      res.json(await caseService.listCases(req.query, req.user));
    } catch (err) {
      sendError(res, err, 'GET /administrative-cases');
    }
  }
);

// GET /api/administrative-cases/types — Known case types (declared before /:id)
router.get(
  '/types',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    try {
      res.json(await caseService.listCaseTypes());
    } catch (err) {
      sendError(res, err, 'GET /administrative-cases/types');
    }
  }
);

router.get('/review-requests', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    res.json(await reviewService.list('case', req.user));
  } catch (err) {
    sendError(res, err, 'GET /administrative-cases/review-requests');
  }
});

router.put('/review-requests/:id', authenticate, requireRole('HR Administrator'), async (req, res) => {
  try {
    res.json(await reviewService.review('case', req.params.id, req.user, req.body));
  } catch (err) {
    sendError(res, err, 'PUT /administrative-cases/review-requests/:id');
  }
});

// GET /api/administrative-cases/:id — Get single case
router.get(
  '/:id',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    try {
      res.json(await caseService.getCase(req.params.id, req.user));
    } catch (err) {
      sendError(res, err, 'GET /administrative-cases/:id');
    }
  }
);

// POST /api/administrative-cases — Create case (auto case_number, confidential by default)
router.post(
  '/',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    try {
      if (req.user.role === 'Super Administrator') {
        return res.status(202).json(await reviewService.submit('case', req.user, req.body));
      }
      res.status(201).json(await caseService.createCase(req.user, req.body));
    } catch (err) {
      sendError(res, err, 'POST /administrative-cases');
    }
  }
);

// PUT /api/administrative-cases/:id — Update case
// When status = 'Resolved', requires resolution text and resolution_date
router.put(
  '/:id',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    try {
      res.json(await caseService.updateCase(req.user, req.params.id, req.body));
    } catch (err) {
      sendError(res, err, 'PUT /administrative-cases/:id');
    }
  }
);

// DELETE /api/administrative-cases/:id — Delete case
router.delete(
  '/:id',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    try {
      await caseService.deleteCase(req.user, req.params.id);
      res.json({ message: 'Administrative case archived. The record is kept for retention.' });
    } catch (err) {
      sendError(res, err, 'DELETE /administrative-cases/:id');
    }
  }
);

module.exports = router;
