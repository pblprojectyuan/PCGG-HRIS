/**
 * Deductions Routes
 * 
 * Manages dynamic deduction types and employee deductions
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { PAYROLL_ROLES } = require('../middleware/access');
const { createDeductionService } = require('../modules/compensation/deduction-service');

const deductionService = createDeductionService(pool);

// Validation errors from the service (status < 500) reach the user as-is.
function sendError(res, err, label) {
  if (Number.isInteger(err.status) && err.status < 500) {
    return res.status(err.status).json({ error: err.message });
  }
  console.error(`${label} error:`, err);
  return res.status(500).json({ error: 'An internal server error occurred.' });
}

// ============================================
// DEDUCTION TYPES MANAGEMENT
// ============================================

// GET /api/deductions/types - List all deduction types
router.get('/types', authenticate, async (req, res) => {
  try {
    res.json(await deductionService.listTypes(req.query));
  } catch (err) {
    console.error('GET /deductions/types error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/deductions/types/:id - Get single deduction type
router.get('/types/:id', authenticate, async (req, res) => {
  try {
    const deductionType = await deductionService.getType(req.params.id);
    if (!deductionType) return res.status(404).json({ error: 'Deduction type not found.' });
    res.json(deductionType);
  } catch (err) {
    console.error('GET /deductions/types/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/deductions/types - Create new deduction type
router.post('/types', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    const deductionType = await deductionService.createType(req.body, req.user.emp_id);
    res.status(201).json(deductionType);
  } catch (err) {
    sendError(res, err, 'POST /deductions/types');
  }
});

// PUT /api/deductions/types/:id - Update deduction type
router.put('/types/:id', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    const deductionType = await deductionService.updateType(req.params.id, req.body, req.user.emp_id);
    if (!deductionType) return res.status(404).json({ error: 'Deduction type not found.' });
    res.json(deductionType);
  } catch (err) {
    sendError(res, err, 'PUT /deductions/types/:id');
  }
});

// DELETE /api/deductions/types/:id - Deactivate deduction type
router.delete('/types/:id', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    const result = await deductionService.deactivateType(req.params.id, req.user.emp_id);
    if (!result) return res.status(404).json({ error: 'Deduction type not found.' });
    res.json(result);
  } catch (err) {
    console.error('DELETE /deductions/types/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ============================================
// EMPLOYEE DEDUCTIONS MANAGEMENT
// ============================================

// GET /api/deductions/employee/all - Get all employee deductions with type info
// Bulk read for Payroll Generation: payroll roles only (AGENTS.md §5).
router.get('/employee/all', authenticate, requireRole(...PAYROLL_ROLES), async (req, res) => {
  try {
    res.json(await deductionService.listAllEmployeeDeductions());
  } catch (err) {
    console.error('GET /deductions/employee/all error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/deductions/employee/:emp_id - Get employee's deductions (owner-or-HR, enforced in the service)
router.get('/employee/:emp_id', authenticate, async (req, res) => {
  try {
    res.json(await deductionService.listEmployeeDeductions(req.user, req.params.emp_id));
  } catch (err) {
    if (err.status === 403) return res.status(403).json({ error: err.message, code: 'FORBIDDEN' });
    console.error('GET /deductions/employee/:emp_id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/deductions/employee - Assign deduction to employee
router.post('/employee', authenticate, requireRole('Super Administrator', 'HR Administrator', 'Payroll Officer'), async (req, res) => {
  try {
    const deduction = await deductionService.assignEmployeeDeduction(req.body, req.user.emp_id);
    res.status(201).json(deduction);
  } catch (err) {
    sendError(res, err, 'POST /deductions/employee');
  }
});

// PUT /api/deductions/employee/:id - Update employee deduction
router.put('/employee/:id', authenticate, requireRole('Super Administrator', 'HR Administrator', 'Payroll Officer'), async (req, res) => {
  try {
    const deduction = await deductionService.updateEmployeeDeduction(req.params.id, req.body, req.user.emp_id);
    if (!deduction) return res.status(404).json({ error: 'Employee deduction not found.' });
    res.json(deduction);
  } catch (err) {
    sendError(res, err, 'PUT /deductions/employee/:id');
  }
});

// DELETE /api/deductions/employee/:id - Remove employee deduction
router.delete('/employee/:id', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    const result = await deductionService.removeEmployeeDeduction(req.params.id, req.user.emp_id);
    if (!result) return res.status(404).json({ error: 'Employee deduction not found.' });
    res.json(result);
  } catch (err) {
    console.error('DELETE /deductions/employee/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/deductions/calculate - Calculate deduction amount
router.post('/calculate', authenticate, async (req, res) => {
  try {
    const result = await deductionService.calculate(req.body);
    if (!result) return res.status(404).json({ error: 'Deduction type not found.' });
    res.json(result);
  } catch (err) {
    console.error('POST /deductions/calculate error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

module.exports = router;
