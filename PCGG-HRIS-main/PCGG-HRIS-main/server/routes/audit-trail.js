/**
 * Audit Trail Routes - Salary Grade System
 *
 * GET  /api/audit-trail                       — Get all audit trail entries
 * GET  /api/audit-trail/salary-grades         — Query audit logs for salary grade changes
 * GET  /api/audit-trail/salary-grades/export  — Export audit logs as CSV
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { HR_ROLES } = require('../middleware/access');
const { createAuditTrailService } = require('../modules/reporting/audit-trail-service');

const auditService = createAuditTrailService(pool);

function handleError(res, err, label) {
  if (err.status === 413 && err.code === 'RESOURCE_LIMIT') {
    return res.status(413).json({ error: err.message, code: 'RESOURCE_LIMIT' });
  }
  if (err.status === 400) return res.status(400).json({ error: err.message });
  console.error(`${label} error:`, err);
  return res.status(500).json({ error: 'An internal server error occurred.' });
}

// GET /api/audit-trail - Get all audit trail entries
router.get('/', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    res.json(await auditService.listTrail(req.query, req.user));
  } catch (err) {
    handleError(res, err, 'GET /audit-trail');
  }
});

// GET /api/audit-trail/salary-grades - Query audit logs with filters
router.get('/salary-grades', authenticate, async (req, res) => {
  try {
    res.json(await auditService.listSalaryGradeTrail(req.query));
  } catch (err) {
    handleError(res, err, 'GET /audit-trail/salary-grades');
  }
});

// GET /api/audit-trail/salary-grades/export - Export audit logs as CSV
router.get('/salary-grades/export', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    const csv = await auditService.exportSalaryGradeTrailCsv(req.query);

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename=salary-grade-audit-trail.csv');
    res.send(csv);
  } catch (err) {
    handleError(res, err, 'GET /audit-trail/salary-grades/export');
  }
});

module.exports = router;
