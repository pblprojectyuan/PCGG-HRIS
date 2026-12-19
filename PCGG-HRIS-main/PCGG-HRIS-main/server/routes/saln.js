/**
 * SALN (Statement of Assets, Liabilities, and Net Worth) Routes
 *
 * Retired: authenticated requests receive 410. Records are preserved.
 * The retained implementation formerly applied row-level security:
 * - HR Administrators and Super Administrators can view/manage all records
 * - Regular employees can only view and manage their own records
 *
 * IMPORTANT: GET /compliance/:year is registered BEFORE GET /:id to prevent
 * Express from matching "compliance" as an id parameter.
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { createSalnService } = require('../modules/compliance-records/saln-service');

const salnService = createSalnService(pool);

router.use(authenticate, (req, res) => {
  res.status(410).json({ error: 'SALN records are retired.' });
});

// Forwards client-safe service errors (status < 500); everything else is a generic 500.
function sendError(res, err, label) {
  if (err.status && err.status < 500) {
    return res.status(err.status).json({ error: err.message });
  }
  console.error(`${label} error:`, err);
  return res.status(500).json({ error: 'An internal server error occurred.' });
}

// GET /api/saln — List SALN records (query: emp_id, year, status)
router.get('/', authenticate, async (req, res) => {
  try {
    res.json(await salnService.listRecords(req.user, req.query));
  } catch (err) {
    sendError(res, err, 'GET /saln');
  }
});

// GET /api/saln/compliance/:year — Compliance report for a given year (HR only)
// MUST be registered BEFORE /:id to avoid "compliance" being matched as an id
router.get(
  '/compliance/:year',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    try {
      res.json(await salnService.getComplianceReport(req.params.year));
    } catch (err) {
      sendError(res, err, 'GET /saln/compliance/:year');
    }
  }
);

// GET /api/saln/:id — Get single SALN record (non-HR: own records only)
router.get('/:id', authenticate, async (req, res) => {
  try {
    res.json(await salnService.getRecord(req.user, req.params.id));
  } catch (err) {
    sendError(res, err, 'GET /saln/:id');
  }
});

// POST /api/saln — Create SALN record (employees: own; HR: any). Status defaults to 'Pending'
router.post('/', authenticate, async (req, res) => {
  try {
    res.status(201).json(await salnService.createRecord(req.user, req.body));
  } catch (err) {
    sendError(res, err, 'POST /saln');
  }
});

// PUT /api/saln/:id — Update SALN record (employees: own; HR: any)
router.put('/:id', authenticate, async (req, res) => {
  try {
    res.json(await salnService.updateRecord(req.user, req.params.id, req.body));
  } catch (err) {
    sendError(res, err, 'PUT /saln/:id');
  }
});

// DELETE /api/saln/:id — Delete SALN record (HR only)
router.delete(
  '/:id',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    try {
      await salnService.deleteRecord(req.user, req.params.id);
      res.json({ message: 'SALN record archived. The record is kept for retention.' });
    } catch (err) {
      sendError(res, err, 'DELETE /saln/:id');
    }
  }
);

module.exports = router;
