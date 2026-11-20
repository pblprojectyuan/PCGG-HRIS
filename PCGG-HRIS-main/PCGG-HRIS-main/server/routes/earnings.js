/**
 * Earnings Routes
 *
 * Manages dynamic earning types and employee earnings (mirrors deductions module).
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { PAYROLL_ROLES } = require('../middleware/access');
const { createEarningService } = require('../modules/compensation/earning-service');

const earningService = createEarningService(pool);

// ============================================
// EARNING TYPES MANAGEMENT
// ============================================

// GET /api/earnings/types - List all earning types
router.get('/types', authenticate, async (req, res) => {
  try {
    res.json(await earningService.listTypes(req.query));
  } catch (err) {
    console.error('GET /earnings/types error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/earnings/types/:id - Get single earning type
router.get('/types/:id', authenticate, async (req, res) => {
  try {
    const earningType = await earningService.getType(req.params.id);
    if (!earningType) return res.status(404).json({ error: 'Earning type not found.' });
    res.json(earningType);
  } catch (err) {
    console.error('GET /earnings/types/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/earnings/types - Create new earning type
router.post('/types', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    const earningType = await earningService.createType(req.body, req.user.emp_id);
    res.status(201).json(earningType);
  } catch (err) {
    console.error('POST /earnings/types error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// PUT /api/earnings/types/:id - Update earning type
router.put('/types/:id', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    const earningType = await earningService.updateType(req.params.id, req.body, req.user.emp_id);
    if (!earningType) return res.status(404).json({ error: 'Earning type not found.' });
    res.json(earningType);
  } catch (err) {
    console.error('PUT /earnings/types/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// DELETE /api/earnings/types/:id - Deactivate earning type
router.delete('/types/:id', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    const result = await earningService.deactivateType(req.params.id, req.user.emp_id);
    if (!result) return res.status(404).json({ error: 'Earning type not found.' });
    res.json(result);
  } catch (err) {
    console.error('DELETE /earnings/types/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ============================================
// EMPLOYEE EARNINGS MANAGEMENT
// ============================================

// GET /api/earnings/employee/all - Get all employee earnings with type info
// Bulk read for Payroll Generation: payroll roles only (AGENTS.md §5).
router.get('/employee/all', authenticate, requireRole(...PAYROLL_ROLES), async (req, res) => {
  try {
    res.json(await earningService.listAllEmployeeEarnings());
  } catch (err) {
    console.error('GET /earnings/employee/all error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/earnings/employee/:emp_id - Get employee's earnings (owner-or-HR, enforced in the service)
router.get('/employee/:emp_id', authenticate, async (req, res) => {
  try {
    res.json(await earningService.listEmployeeEarnings(req.user, req.params.emp_id));
  } catch (err) {
    if (err.status === 403) return res.status(403).json({ error: err.message, code: 'FORBIDDEN' });
    console.error('GET /earnings/employee/:emp_id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/earnings/employee - Assign earning to employee
router.post('/employee', authenticate, requireRole('Super Administrator', 'HR Administrator', 'Payroll Officer'), async (req, res) => {
  try {
    const earning = await earningService.assignEmployeeEarning(req.body, req.user.emp_id);
    res.status(201).json(earning);
  } catch (err) {
    console.error('POST /earnings/employee error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// PUT /api/earnings/employee/:id - Update employee earning
router.put('/employee/:id', authenticate, requireRole('Super Administrator', 'HR Administrator', 'Payroll Officer'), async (req, res) => {
  try {
    const earning = await earningService.updateEmployeeEarning(req.params.id, req.body, req.user.emp_id);
    if (!earning) return res.status(404).json({ error: 'Employee earning not found.' });
    res.json(earning);
  } catch (err) {
    console.error('PUT /earnings/employee/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// DELETE /api/earnings/employee/:id - Remove employee earning
router.delete('/employee/:id', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    const result = await earningService.removeEmployeeEarning(req.params.id, req.user.emp_id);
    if (!result) return res.status(404).json({ error: 'Employee earning not found.' });
    res.json(result);
  } catch (err) {
    console.error('DELETE /earnings/employee/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

module.exports = router;

