/**
 * Reports Routes - Salary Grade Analytics
 *
 * GET /api/reports/salary-distribution          — Employee count & stats by salary grade
 * GET /api/reports/position-assignments         — Employee count by position (incl. vacant)
 * GET /api/reports/payroll-cost                 — Payroll cost by dept and salary grade
 * GET /api/reports/step-increment-eligibility   — Employees eligible for step increment
 *
 * Access: REPORT_ROLES (HR, Payroll Officer, Finance / Auditor, Department
 * Supervisor) — the same set as the Sidebar "Reports" entry. Supervisors are
 * limited to their own department (reportingService.scopeFilters).
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { REPORT_ROLES } = require('../middleware/access');
const { createReportingService } = require('../modules/reporting/reporting-service');

const reportingService = createReportingService(pool);

// Shared handler: department scoping + AGENTS.md §4 error shapes.
function runReport(report, label) {
  return async (req, res) => {
    try {
      const filters = await reportingService.scopeFilters(req.user, req.query);
      res.json(await reportingService[report](filters));
    } catch (err) {
      if (err.status === 403) return res.status(403).json({ error: err.message, code: 'FORBIDDEN' });
      console.error(`GET ${label} error:`, err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  };
}

router.get('/salary-distribution', authenticate, requireRole(...REPORT_ROLES),
  runReport('salaryDistribution', '/reports/salary-distribution'));

router.get('/position-assignments', authenticate, requireRole(...REPORT_ROLES),
  runReport('positionAssignments', '/reports/position-assignments'));

router.get('/payroll-cost', authenticate, requireRole(...REPORT_ROLES),
  runReport('payrollCost', '/reports/payroll-cost'));

router.get('/step-increment-eligibility', authenticate, requireRole(...REPORT_ROLES),
  runReport('stepIncrementEligibility', '/reports/step-increment-eligibility'));

module.exports = router;
