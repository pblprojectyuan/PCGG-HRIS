/**
 * Payroll Routes
 *
 * GET    /api/payroll                      — List active (non-archived) payroll records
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
 * POST   /api/payroll/batch-by-cost-center
 * POST   /api/payroll/batch-by-type
 */
const express = require('express');
const router  = express.Router();
const pool    = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');

const PAYROLL_ROLES = ['Super Administrator', 'HR Administrator', 'Payroll Officer'];
const PAYROLL_VIEW_ALL_ROLES = [...PAYROLL_ROLES, 'Finance / Auditor'];

async function canViewPayrollRecord(req, record) {
  if (PAYROLL_VIEW_ALL_ROLES.includes(req.user.role)) return true;
  if (record.emp_id === req.user.emp_id) return true;
  if (req.user.role === 'Department Supervisor') {
    const dept = await pool.query(
      `SELECT e.department AS target_dept, s.department AS supervisor_dept
       FROM employees e
       JOIN employees s ON s.emp_id = $2
       WHERE e.emp_id = $1`,
      [record.emp_id, req.user.emp_id]
    );
    if (dept.rows.length === 0) return false;
    return dept.rows[0].target_dept === dept.rows[0].supervisor_dept;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Helper: audit trail insert (fire-and-forget)
// ---------------------------------------------------------------------------
async function audit(client, { emp_id, action, entity_id, old_value, new_value, details, performed_by }) {
  try {
    await client.query(
      `INSERT INTO audit_trail
         (emp_id, action, entity_type, entity_id, old_value, new_value, details, performed_by, created_at)
       VALUES ($1,$2,'payroll_record',$3,$4,$5,$6,$7,NOW())`,
      [emp_id, action, entity_id,
       old_value ? JSON.stringify(old_value) : null,
       new_value ? JSON.stringify(new_value) : null,
       details   ? JSON.stringify(details)   : null,
       performed_by]
    );
  } catch (err) {
    console.error('Audit trail error:', err.message);
  }
}

// ---------------------------------------------------------------------------
// GET /api/payroll — active (non-archived) records
// ---------------------------------------------------------------------------
router.get('/', authenticate, async (req, res) => {
  try {
    let query = 'SELECT * FROM payroll_records WHERE is_archived = FALSE';
    const params = [];
    let n = 0;

    if (req.user.role === 'Department Supervisor') {
      query = `
        SELECT pr.* FROM payroll_records pr
        JOIN employees e ON e.emp_id = pr.emp_id
        WHERE pr.is_archived = FALSE
          AND e.department = (SELECT department FROM employees WHERE emp_id = $1)
      `;
      params.push(req.user.emp_id);
      n = 1;
    } else if (!PAYROLL_VIEW_ALL_ROLES.includes(req.user.role)) {
      params.push(req.user.emp_id);
      query += ` AND emp_id = $${++n}`;
    } else if (req.query.emp_id) {
      params.push(req.query.emp_id);
      query += ` AND emp_id = $${++n}`;
    }

    if (req.query.status) {
      params.push(req.query.status);
      const statusCol = req.user.role === 'Department Supervisor' ? 'pr.status' : 'status';
      query += ` AND ${statusCol} = $${++n}`;
    }

    const orderCol = req.user.role === 'Department Supervisor' ? 'pr.payroll_id' : 'payroll_id';
    query += ` ORDER BY ${orderCol} DESC`;
    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error('GET /payroll error:', err);
    res.status(500).json({ error: err.message });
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
      let query = `
        SELECT pr.*,
               e.first_name, e.last_name,
               ab.first_name AS archived_by_first, ab.last_name AS archived_by_last
        FROM payroll_records pr
        JOIN employees e  ON e.emp_id  = pr.emp_id
        LEFT JOIN employees ab ON ab.emp_id = pr.archived_by
        WHERE pr.is_archived = TRUE
      `;
      const params = [];
      let n = 0;

      if (req.query.emp_id) {
        params.push(req.query.emp_id);
        query += ` AND pr.emp_id = $${++n}`;
      }
      if (req.query.year) {
        params.push(req.query.year);
        query += ` AND EXTRACT(YEAR FROM pr.period_start) = $${++n}`;
      }

      query += ' ORDER BY pr.archived_at DESC, pr.payroll_id DESC';
      const result = await pool.query(query, params);
      res.json(result.rows);
    } catch (err) {
      console.error('GET /payroll/archived error:', err);
      res.status(500).json({ error: err.message });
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
    const result = await pool.query(
      'SELECT * FROM payroll_records WHERE payroll_id = $1',
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Payroll record not found.' });
    }

    const record = result.rows[0];

    if (!(await canViewPayrollRecord(req, record))) {
      return res.status(403).json({ error: 'Insufficient permissions.' });
    }

    res.json(record);
  } catch (err) {
    console.error('GET /payroll/:id error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// POST /api/payroll — create / upsert
// ---------------------------------------------------------------------------
router.post('/', authenticate, async (req, res) => {
  const {
    payroll_id, emp_id, period_start, period_end,
    basic_pay, allowances, holiday_pay, deductions,
    net_pay, status, computation_details
  } = req.body;

  try {
    const result = await pool.query(
      `INSERT INTO payroll_records
         (payroll_id, emp_id, period_start, period_end,
          basic_pay, allowances, holiday_pay, deductions, net_pay, status, computation_details)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (payroll_id) DO UPDATE SET
         basic_pay          = EXCLUDED.basic_pay,
         allowances         = EXCLUDED.allowances,
         holiday_pay        = EXCLUDED.holiday_pay,
         deductions         = EXCLUDED.deductions,
         net_pay            = EXCLUDED.net_pay,
         status             = EXCLUDED.status,
         computation_details= EXCLUDED.computation_details,
         updated_at         = NOW()
       RETURNING *`,
      [
        payroll_id, emp_id, period_start, period_end,
        basic_pay,
        JSON.stringify(allowances),
        holiday_pay || 0,
        JSON.stringify(deductions),
        net_pay,
        status || 'Draft',
        computation_details ? JSON.stringify(computation_details) : null
      ]
    );

    await audit(pool, {
      emp_id, action: 'PAYROLL_CREATED', entity_id: payroll_id,
      details: { period_start, period_end, status: status || 'Draft' },
      performed_by: req.user.emp_id
    });

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('POST /payroll error:', err);
    res.status(500).json({ error: err.message });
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

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // Only archive Released records in this period
      const result = await client.query(
        `UPDATE payroll_records
         SET is_archived = TRUE,
             archived_at = NOW(),
             archived_by = $3,
             updated_at  = NOW()
         WHERE period_start = $1
           AND period_end   = $2
           AND status       = 'Released'
           AND is_archived  = FALSE
         RETURNING payroll_id, emp_id`,
        [period_start, period_end, req.user.emp_id]
      );

      if (result.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({
          error: 'No Released payroll records found for this period. Only Released records can be archived.'
        });
      }

      await audit(client, {
        emp_id: null,
        action: 'PAYROLL_PERIOD_ARCHIVED',
        entity_id: `${period_start}/${period_end}`,
        details: { period_start, period_end, archived_count: result.rows.length },
        performed_by: req.user.emp_id
      });

      await client.query('COMMIT');
      res.json({
        message: `Successfully archived ${result.rows.length} payroll record(s) for ${period_start} – ${period_end}.`,
        archived_count: result.rows.length,
        archived_ids: result.rows.map(r => r.payroll_id)
      });
    } catch (err) {
      await client.query('ROLLBACK');
      console.error('POST /payroll/archive-period error:', err);
      res.status(500).json({ error: err.message });
    } finally {
      client.release();
    }
  }
);

// ---------------------------------------------------------------------------
// POST /api/payroll/batch-by-cost-center
// ---------------------------------------------------------------------------
router.post(
  '/batch-by-cost-center',
  authenticate,
  requireRole(...PAYROLL_ROLES),
  async (req, res) => {
    const { cost_center_id, period_start, period_end } = req.body;
    if (!cost_center_id || !period_start || !period_end) {
      return res.status(400).json({ error: 'cost_center_id, period_start, and period_end are required.' });
    }
    try {
      const empResult = await pool.query(
        `SELECT e.emp_id, e.first_name, e.last_name, e.employee_type,
                sg.monthly_salary as salary
         FROM employees e
         LEFT JOIN salary_grades sg ON e.salary_grade_id = sg.id AND sg.step = e.step
         WHERE e.cost_center_id = $1 AND e.status = 'Active'
         ORDER BY e.last_name, e.first_name`,
        [cost_center_id]
      );
      if (empResult.rows.length === 0) {
        return res.status(404).json({ error: 'No active employees found in this cost center.' });
      }
      const ccResult = await pool.query('SELECT code, name FROM cost_centers WHERE id = $1', [cost_center_id]);
      const costCenter = ccResult.rows[0];
      res.json({
        success: true, cost_center: costCenter, employees: empResult.rows,
        period: { start: period_start, end: period_end },
        message: `Found ${empResult.rows.length} employees in ${costCenter.name}`
      });
    } catch (err) {
      console.error('POST /payroll/batch-by-cost-center error:', err);
      res.status(500).json({ error: err.message });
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
      const empResult = await pool.query(
        `SELECT e.emp_id, e.first_name, e.last_name, e.employee_type,
                cc.code as cost_center_code, cc.name as cost_center_name,
                sg.monthly_salary as salary
         FROM employees e
         LEFT JOIN cost_centers cc ON e.cost_center_id = cc.id
         LEFT JOIN salary_grades sg ON e.salary_grade_id = sg.id AND sg.step = e.step
         WHERE e.employee_type = $1 AND e.status = 'Active'
         ORDER BY e.last_name, e.first_name`,
        [employee_type]
      );
      if (empResult.rows.length === 0) {
        return res.status(404).json({ error: `No active ${employee_type} employees found.` });
      }
      res.json({
        success: true, employee_type, employees: empResult.rows,
        period: { start: period_start, end: period_end },
        message: `Found ${empResult.rows.length} ${employee_type} employees`
      });
    } catch (err) {
      console.error('POST /payroll/batch-by-type error:', err);
      res.status(500).json({ error: err.message });
    }
  }
);

// ---------------------------------------------------------------------------
// PUT /api/payroll/:id — update
// ---------------------------------------------------------------------------
router.put('/:id', authenticate, async (req, res) => {
  const data = req.body;
  try {
    const oldResult = await pool.query(
      'SELECT * FROM payroll_records WHERE payroll_id = $1',
      [req.params.id]
    );
    if (oldResult.rows.length === 0) {
      return res.status(404).json({ error: 'Payroll record not found.' });
    }
    const old = oldResult.rows[0];

    if (old.is_archived) {
      return res.status(409).json({ error: 'Cannot update an archived payroll record.' });
    }

    const result = await pool.query(
      `UPDATE payroll_records SET
         basic_pay   = COALESCE($2, basic_pay),
         allowances  = COALESCE($3, allowances),
         deductions  = COALESCE($4, deductions),
         net_pay     = COALESCE($5, net_pay),
         status      = COALESCE($6, status),
         updated_at  = NOW()
       WHERE payroll_id = $1
       RETURNING *`,
      [req.params.id, data.basic_pay,
       data.allowances ? JSON.stringify(data.allowances) : null,
       data.deductions ? JSON.stringify(data.deductions) : null,
       data.net_pay, data.status]
    );

    const updated = result.rows[0];
    await audit(pool, {
      emp_id: updated.emp_id, action: 'PAYROLL_UPDATED', entity_id: req.params.id,
      old_value: { status: old.status, net_pay: old.net_pay },
      new_value: { status: updated.status, net_pay: updated.net_pay },
      details: { updated_fields: Object.keys(data) },
      performed_by: req.user.emp_id
    });

    res.json(updated);
  } catch (err) {
    console.error('PUT /payroll/:id error:', err);
    res.status(500).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// DELETE /api/payroll/:id — hard-delete DRAFT records only
// ---------------------------------------------------------------------------
router.delete(
  '/:id',
  authenticate,
  requireRole(...PAYROLL_ROLES),
  async (req, res) => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const existing = await client.query(
        'SELECT * FROM payroll_records WHERE payroll_id = $1',
        [req.params.id]
      );

      if (existing.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Payroll record not found.' });
      }

      const record = existing.rows[0];

      if (record.status !== 'Draft') {
        await client.query('ROLLBACK');
        return res.status(409).json({
          error: `Cannot delete a ${record.status} payroll record. Only Draft records can be deleted. Use archive for Released records.`
        });
      }

      if (record.is_archived) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'Cannot delete an archived record.' });
      }

      // Also delete any adjustments linked to this record
      await client.query(
        'DELETE FROM payroll_adjustments WHERE payroll_id = $1',
        [req.params.id]
      );

      await client.query(
        'DELETE FROM payroll_records WHERE payroll_id = $1',
        [req.params.id]
      );

      await audit(client, {
        emp_id: record.emp_id, action: 'PAYROLL_DELETED', entity_id: req.params.id,
        details: { period_start: record.period_start, period_end: record.period_end, status: record.status },
        performed_by: req.user.emp_id
      });

      await client.query('COMMIT');
      res.json({ message: `Draft payroll record ${req.params.id} deleted successfully.` });
    } catch (err) {
      await client.query('ROLLBACK');
      console.error('DELETE /payroll/:id error:', err);
      res.status(500).json({ error: err.message });
    } finally {
      client.release();
    }
  }
);

// ---------------------------------------------------------------------------
// POST /api/payroll/:id/archive — archive a single RELEASED record
// ---------------------------------------------------------------------------
router.post(
  '/:id/archive',
  authenticate,
  requireRole(...PAYROLL_ROLES),
  async (req, res) => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const existing = await client.query(
        'SELECT * FROM payroll_records WHERE payroll_id = $1',
        [req.params.id]
      );

      if (existing.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Payroll record not found.' });
      }

      const record = existing.rows[0];

      if (record.is_archived) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'This record is already archived.' });
      }

      if (record.status !== 'Released') {
        await client.query('ROLLBACK');
        return res.status(409).json({
          error: `Only Released records can be archived. This record is ${record.status}. Delete Draft records instead.`
        });
      }

      const result = await client.query(
        `UPDATE payroll_records
         SET is_archived = TRUE,
             archived_at = NOW(),
             archived_by = $2,
             updated_at  = NOW()
         WHERE payroll_id = $1
         RETURNING *`,
        [req.params.id, req.user.emp_id]
      );

      await audit(client, {
        emp_id: record.emp_id, action: 'PAYROLL_ARCHIVED', entity_id: req.params.id,
        details: { period_start: record.period_start, period_end: record.period_end },
        performed_by: req.user.emp_id
      });

      await client.query('COMMIT');
      res.json({
        message: `Payroll record ${req.params.id} archived successfully.`,
        record: result.rows[0]
      });
    } catch (err) {
      await client.query('ROLLBACK');
      console.error('POST /payroll/:id/archive error:', err);
      res.status(500).json({ error: err.message });
    } finally {
      client.release();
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
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const existing = await client.query(
        'SELECT * FROM payroll_records WHERE payroll_id = $1',
        [req.params.id]
      );

      if (existing.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Payroll record not found.' });
      }

      const record = existing.rows[0];

      if (!record.is_archived) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'This record is not archived.' });
      }

      const result = await client.query(
        `UPDATE payroll_records
         SET is_archived = FALSE,
             archived_at = NULL,
             archived_by = NULL,
             updated_at  = NOW()
         WHERE payroll_id = $1
         RETURNING *`,
        [req.params.id]
      );

      await audit(client, {
        emp_id: record.emp_id, action: 'PAYROLL_UNARCHIVED', entity_id: req.params.id,
        details: { period_start: record.period_start, period_end: record.period_end },
        performed_by: req.user.emp_id
      });

      await client.query('COMMIT');
      res.json({
        message: `Payroll record ${req.params.id} restored from archive.`,
        record: result.rows[0]
      });
    } catch (err) {
      await client.query('ROLLBACK');
      console.error('POST /payroll/:id/unarchive error:', err);
      res.status(500).json({ error: err.message });
    } finally {
      client.release();
    }
  }
);

module.exports = router;
