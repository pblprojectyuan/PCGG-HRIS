/**
 * Payroll Routes
 *
 * GET    /api/payroll                      — List active (non-archived) payroll records
 * GET    /api/payroll/summary              — Dashboard aggregates (draft/released counts, net total, 5 recent)
 * POST   /api/payroll                      — Create / upsert payroll record
 * PUT    /api/payroll/:id                  — Update payroll record
 * DELETE /api/payroll/:id                  — Hard-delete a DRAFT record (Payroll Officer only)
 *
 * Archive endpoints (Payroll Officer / HR Admin / Super Admin):
 * GET    /api/payroll/archived             — List archived payroll records
 * POST   /api/payroll/:id/archive          — Archive a RELEASED record
 * POST   /api/payroll/archive-period       — Archive all RELEASED records for a period
 * POST   /api/payroll/:id/unarchive        — Restore an archived record (Super Admin only)
 *
 * Batch helpers:

 * POST   /api/payroll/batch-by-type
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { createPayrollRecordService, PAYROLL_ROLES } = require('../modules/compensation/payroll-record-service');

const payrollRecordService = createPayrollRecordService(pool);

router.get('/mine', authenticate, async (req, res) => {
  try {
    res.json(await payrollRecordService.listOwnPayslips(req.user));
  } catch (err) {
    if (err.status === 413 && err.code === 'RESOURCE_LIMIT') {
      return res.status(413).json({ error: err.message, code: 'RESOURCE_LIMIT' });
    }
    console.error('GET /payroll/mine error:', err);
    res.status(500).json({ error: 'Unable to load your payslips.' });
  }
});

// ---------------------------------------------------------------------------
// GET /api/payroll — active (non-archived) records
// ---------------------------------------------------------------------------
router.get('/', authenticate, async (req, res) => {
  try {
    res.json(await payrollRecordService.listActive(req.user, req.query));
  } catch (err) {
    if (err.status === 413 && err.code === 'RESOURCE_LIMIT') {
      return res.status(413).json({ error: err.message, code: 'RESOURCE_LIMIT' });
    }
    console.error('GET /payroll error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// GET /api/payroll/summary — dashboard aggregates (role-scoped like GET /)
// MUST be registered before /:id
// ---------------------------------------------------------------------------
router.get('/summary', authenticate, async (req, res) => {
  try {
    res.json(await payrollRecordService.summary(req.user));
  } catch (err) {
    if (err.status === 503) {
      res.set('Retry-After', '5');
      return res.status(503).json({ error: err.message, code: 'UNAVAILABLE' });
    }
    console.error('GET /payroll/summary error:', err);
    res.status(500).json({ error: 'An internal server error occurred.', code: 'INTERNAL' });
  }
});

// ---------------------------------------------------------------------------
// GET /api/payroll/archived — archived records (HR/Payroll only)
// MUST be registered before /:id to avoid Express matching "archived" as an id
// ---------------------------------------------------------------------------
router.get(
  '/archived',
  authenticate,
  requireRole(...PAYROLL_ROLES),
  async (req, res) => {
    try {
      res.json(await payrollRecordService.listArchived(req.query));
    } catch (err) {
      if (err.status === 413 && err.code === 'RESOURCE_LIMIT') {
        return res.status(413).json({ error: err.message, code: 'RESOURCE_LIMIT' });
      }
      console.error('GET /payroll/archived error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// ---------------------------------------------------------------------------
// GET /api/payroll/:id — get a single payroll record by payroll_id
// Works for both active AND archived records.
// Regular employees can only access their own records.
// ---------------------------------------------------------------------------
router.get('/:id', authenticate, async (req, res) => {
  try {
    const record = await payrollRecordService.getByPayrollId(req.user, req.params.id);
    if (!record) return res.status(404).json({ error: 'Payroll record not found.' });
    res.json(record);
  } catch (err) {
    if (err.status === 403) return res.status(403).json({ error: err.message });
    console.error('GET /payroll/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// POST /api/payroll — create / upsert (Payroll roles only)
// ---------------------------------------------------------------------------
router.post('/', authenticate, requireRole(...PAYROLL_ROLES), async (req, res) => {
  try {
    const result = await payrollRecordService.createOrUpsert(req.body, req.user.emp_id);
    res.status(201).json(result);
  } catch (err) {
    console.error('POST /payroll error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// POST /api/payroll/archive-period — archive all Released records for a period
// MUST be before /:id
// ---------------------------------------------------------------------------
router.post(
  '/archive-period',
  authenticate,
  requireRole(...PAYROLL_ROLES),
  async (req, res) => {
    const { period_start, period_end } = req.body;
    if (!period_start || !period_end) {
      return res.status(400).json({ error: 'period_start and period_end are required.' });
    }

    try {
      const result = await payrollRecordService.archivePeriod(period_start, period_end, req.user.emp_id);
      if (!result) {
        return res.status(404).json({
          error: 'No Released payroll records found for this period. Only Released records can be archived.'
        });
      }
      res.json(result);
    } catch (err) {
      console.error('POST /payroll/archive-period error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// ---------------------------------------------------------------------------
// POST /api/payroll/batch-by-type
// ---------------------------------------------------------------------------
router.post(
  '/batch-by-type',
  authenticate,
  requireRole(...PAYROLL_ROLES),
  async (req, res) => {
    const { employee_type, period_start, period_end } = req.body;
    if (!employee_type || !period_start || !period_end) {
      return res.status(400).json({ error: 'employee_type, period_start, and period_end are required.' });
    }
    try {
      const result = await payrollRecordService.employeesByType(employee_type, period_start, period_end);
      if (!result) return res.status(404).json({ error: `No active ${employee_type} employees found.` });
      res.json(result);
    } catch (err) {
      console.error('POST /payroll/batch-by-type error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// ---------------------------------------------------------------------------
// PUT /api/payroll/:id — update (Payroll roles only)
// ---------------------------------------------------------------------------
router.put('/:id/tax-distribution', authenticate, requireRole(...PAYROLL_ROLES), async (req, res) => {
  try {
    res.json(await payrollRecordService.updateTaxDistribution(req.params.id, req.body, req.user.emp_id));
  } catch (err) {
    if (err.status && err.status < 500) {
      const code = { 400: 'VALIDATION_FAILED', 404: 'NOT_FOUND', 409: 'CONFLICT' }[err.status];
      return res.status(err.status).json({ error: err.message, code });
    }
    console.error('PUT /payroll/:id/tax-distribution error:', err);
    res.status(500).json({ error: 'An internal server error occurred.', code: 'INTERNAL' });
  }
});

router.put('/:id', authenticate, requireRole(...PAYROLL_ROLES), async (req, res) => {
  try {
    const updated = await payrollRecordService.update(req.params.id, req.body, req.user.emp_id);
    if (!updated) return res.status(404).json({ error: 'Payroll record not found.' });
    res.json(updated);
  } catch (err) {
    if (err.status === 409) return res.status(409).json({ error: err.message });
    console.error('PUT /payroll/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// POST /api/payroll/:id/archive — archive a single record
// Released records archive; Draft records are archived through the discard
// path — records are never hard-deleted (AGENTS.md §5).
// ---------------------------------------------------------------------------
router.post(
  '/:id/archive',
  authenticate,
  requireRole(...PAYROLL_ROLES),
  async (req, res) => {
    try {
      const result = await payrollRecordService.archive(req.params.id, req.user.emp_id);
      if (!result) return res.status(404).json({ error: 'Payroll record not found.' });
      res.json(result);
    } catch (err) {
      if (err.status === 409) return res.status(409).json({ error: err.message });
      console.error('POST /payroll/:id/archive error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// ---------------------------------------------------------------------------
// POST /api/payroll/:id/unarchive — restore from archive (Super Admin only)
// ---------------------------------------------------------------------------
router.post(
  '/:id/unarchive',
  authenticate,
  requireRole('Super Administrator'),
  async (req, res) => {
    try {
      const result = await payrollRecordService.unarchive(req.params.id, req.user.emp_id);
      if (!result) return res.status(404).json({ error: 'Payroll record not found.' });
      res.json(result);
    } catch (err) {
      if (err.status === 409) return res.status(409).json({ error: err.message });
      console.error('POST /payroll/:id/unarchive error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

module.exports = router;
