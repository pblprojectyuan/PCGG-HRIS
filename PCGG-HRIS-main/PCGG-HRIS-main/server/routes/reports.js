/**
 * Reports Routes - Salary Grade Analytics
 *
 * GET /api/reports/salary-distribution          — Employee count & stats by salary grade
 * GET /api/reports/position-assignments         — Employee count by position (incl. vacant)
 * GET /api/reports/payroll-cost                 — Payroll cost by dept and salary grade
 * GET /api/reports/step-increment-eligibility   — Employees eligible for step increment
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate } = require('../middleware/auth');
const { createReportingService } = require('../modules/reporting/reporting-service');

const reportingService = createReportingService(pool);

// GET /api/reports/salary-distribution
router.get('/salary-distribution', authenticate, async (req, res) => {
  try {
    res.json(await reportingService.salaryDistribution(req.query));
  } catch (err) {
    console.error('GET /reports/salary-distribution error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/reports/position-assignments
router.get('/position-assignments', authenticate, async (req, res) => {
  try {
    res.json(await reportingService.positionAssignments(req.query));
  } catch (err) {
    console.error('GET /reports/position-assignments error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/reports/payroll-cost
router.get('/payroll-cost', authenticate, async (req, res) => {
  try {
    res.json(await reportingService.payrollCost(req.query));
  } catch (err) {
    console.error('GET /reports/payroll-cost error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/reports/step-increment-eligibility
router.get('/step-increment-eligibility', authenticate, async (req, res) => {
  try {
    res.json(await reportingService.stepIncrementEligibility(req.query));
  } catch (err) {
    console.error('GET /reports/step-increment-eligibility error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

module.exports = router;
