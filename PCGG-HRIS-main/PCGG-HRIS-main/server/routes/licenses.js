/**
 * License Renewals Routes
 *
 * Manages employee professional licenses and certifications.
 * Expiry classification lives in the license service and is re-exported here.
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { HR_ROLES } = require('../middleware/access');
const { createLicenseService, classifyExpiry } = require('../modules/compliance-records/license-service');
const { createComplianceReviewService } = require('../modules/compliance-records/compliance-review-service');

const licenseService = createLicenseService(pool);
const reviewService = createComplianceReviewService(pool);

// Forwards client-safe service errors (status < 500); everything else is a generic 500.
function sendError(res, err, label) {
  if (err.status && err.status < 500) {
    return res.status(err.status).json({ error: err.message });
  }
  console.error(`${label} error:`, err);
  return res.status(500).json({ error: 'An internal server error occurred.' });
}

// GET /api/licenses — List licenses (query: emp_id, status, expiring_soon (days))
// HR only: rows carry other employees' license numbers (AGENTS.md §5; the
// License Renewals page is an HROnlyRoute).
router.get('/', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    res.json(await licenseService.listLicenses(req.query));
  } catch (err) {
    sendError(res, err, 'GET /licenses');
  }
});

// GET /api/licenses/pds-eligibility/:empId — PDS eligibility entries for linking
router.get(
  '/pds-eligibility/:empId',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    try {
      res.json(await licenseService.getPdsEligibility(req.params.empId));
    } catch (err) {
      sendError(res, err, 'GET /licenses/pds-eligibility/:empId');
    }
  }
);

router.get('/review-requests', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    res.json(await reviewService.list('license', req.user));
  } catch (err) {
    sendError(res, err, 'GET /licenses/review-requests');
  }
});

router.put('/review-requests/:id', authenticate, requireRole('HR Administrator'), async (req, res) => {
  try {
    res.json(await reviewService.review('license', req.params.id, req.user, req.body));
  } catch (err) {
    sendError(res, err, 'PUT /licenses/review-requests/:id');
  }
});

// GET /api/licenses/:id — Get single license (HR only, same reason as the list)
router.get('/:id', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    res.json(await licenseService.getLicense(req.params.id));
  } catch (err) {
    sendError(res, err, 'GET /licenses/:id');
  }
});

// POST /api/licenses — Create license record
router.post(
  '/',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    try {
      if (req.user.role === 'Super Administrator') {
        return res.status(202).json(await reviewService.submit('license', req.user, req.body));
      }
      res.status(201).json(await licenseService.createLicense(req.user, req.body));
    } catch (err) {
      sendError(res, err, 'POST /licenses');
    }
  }
);

// PUT /api/licenses/:id — Update license record
router.put(
  '/:id',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    try {
      res.json(await licenseService.updateLicense(req.user, req.params.id, req.body));
    } catch (err) {
      sendError(res, err, 'PUT /licenses/:id');
    }
  }
);

// DELETE /api/licenses/:id — Delete license record
router.delete(
  '/:id',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    try {
      await licenseService.deleteLicense(req.user, req.params.id);
      res.json({ message: 'License record archived. The record is kept for retention.' });
    } catch (err) {
      sendError(res, err, 'DELETE /licenses/:id');
    }
  }
);

module.exports = router;
module.exports.classifyExpiry = classifyExpiry;
