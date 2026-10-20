/**
 * Audit Trail Routes (legacy audit_logs table)
 *
 * GET  /api/audit    — Get all audit logs (HR only)
 * POST /api/audit    — Add audit log entry (HR / Payroll only, server-trusted actor)
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { HR_ROLES, PAYROLL_ROLES } = require('../middleware/access');
const { createAuditTrailService } = require('../modules/reporting/audit-trail-service');

const auditService = createAuditTrailService(pool);

// GET /api/audit
router.get('/', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    res.json(await auditService.listLegacyLogs());
  } catch (err) {
    if (err.status === 413 && err.code === 'RESOURCE_LIMIT') {
      return res.status(413).json({ error: err.message, code: 'RESOURCE_LIMIT' });
    }
    console.error('GET /audit error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/audit
router.post('/', authenticate, requireRole(...PAYROLL_ROLES), async (req, res) => {
  try {
    const entry = await auditService.createLegacyLog(req.user, req.body, req.ip);
    res.status(201).json(entry);
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message });
    console.error('POST /audit error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

module.exports = router;
