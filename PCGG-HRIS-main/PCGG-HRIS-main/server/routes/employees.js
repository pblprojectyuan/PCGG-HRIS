/**
 * Employee Routes
 * 
 * GET    /api/employees         — List all employees
 * GET    /api/employees/:id     — Get single employee by emp_id
 * POST   /api/employees         — Create new employee
 * PUT    /api/employees/:id     — Update employee
 * DELETE /api/employees/:id     — Soft delete (set status to Inactive)
 */
const express = require('express');
const router = express.Router();
const bcrypt = require('bcrypt');
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const {
  HR_ROLES,
  canManageEmployees,
  canAccessEmployee,
  isSelf,
  stripPrivilegedEmployeeFields,
  stripPrivilegedPDSFields,
} = require('../middleware/access');
const { validateEmployee } = require('../middleware/validate');
const { sanitizePDS } = require('../utils/pdsValidation');
const { createEmployeeProfileService } = require('../modules/core-hr/employee-profile-service');
const { createEmployeeProvisioningService } = require('../modules/core-hr/employee-provisioning-service');
const { createEmployeeDirectoryService } = require('../modules/core-hr/employee-directory-service');
const { createEmployeeDeploymentService } = require('../modules/core-hr/employee-deployment-service');
const { createEmployeeUpdateService } = require('../modules/core-hr/employee-update-service');
const { createEmployeeLifecycleService } = require('../modules/core-hr/employee-lifecycle-service');
const { createStepIncrementService } = require('../modules/compensation/step-increment-service');
const { resolveDeployment } = require('../modules/core-hr/deployment-service');
const { createIdentityService } = require('../modules/identity/identity-service');
const { createLeaveBalanceService } = require('../modules/leave/leave-balance-service');
const { createOutboxService } = require('../modules/outbox/outbox-service');
const { createEmployeeCreatedEvent } = require('../modules/core-hr/employee-events');

const employeeProfileService = createEmployeeProfileService(pool);
const employeeDirectoryService = createEmployeeDirectoryService(pool);
const employeeDeploymentService = createEmployeeDeploymentService(pool, resolveDeployment);
const employeeIdentityService = createIdentityService({
  hashPassword: (password, rounds) => bcrypt.hash(password, rounds),
});
const employeeLeaveBalanceService = createLeaveBalanceService();
const employeeOutboxService = createOutboxService();
const employeeProvisioningService = createEmployeeProvisioningService({
  pool,
  resolveDeployment,
  identityService: employeeIdentityService,
  leaveBalanceService: employeeLeaveBalanceService,
  outboxService: employeeOutboxService,
  createEmployeeCreatedEvent,
  issueEmailVerification: (...args) => {
    const { issueEmailVerification } = require('../utils/auth-helpers');
    return issueEmailVerification(...args);
  },
});
const employeeUpdateService = createEmployeeUpdateService({
  pool,
  resolveDeployment,
  identityService: employeeIdentityService,
  leaveBalanceService: employeeLeaveBalanceService,
});
const employeeLifecycleService = createEmployeeLifecycleService(pool, employeeIdentityService);
const stepIncrementService = createStepIncrementService(pool);

// GET /api/employees
router.get('/', authenticate, async (req, res) => {
  try {
    res.json(await employeeDirectoryService.list(req.user, req.query));
  } catch (err) {
    console.error('GET /employees error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/employees/step-increment-report
router.get('/step-increment-report', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    const { from, to } = req.query;

    // Try to query audit_trail for step increment records
    try {
      let query = `
        SELECT at.id, at.emp_id, at.details, at.performed_by, at.created_at,
               e.first_name, e.last_name, e.department,
               p.title as position_title,
               sg.grade, e.step as current_step
        FROM audit_trail at
        JOIN employees e ON e.emp_id = at.emp_id
        LEFT JOIN positions p ON e.position_id = p.id
        LEFT JOIN salary_grades sg ON sg.id = e.salary_grade_id AND sg.step = e.step
        WHERE at.action = 'STEP_INCREMENT'
      `;
      const params = [];
      if (from) {
        params.push(from);
        query += ` AND at.created_at >= $${params.length}`;
      }
      if (to) {
        params.push(to);
        query += ` AND at.created_at <= $${params.length}::date + interval '1 day'`;
      }
      query += ' ORDER BY at.created_at DESC';

      const result = await pool.query(query, params);
      return res.json(result.rows);
    } catch (auditErr) {
      // Fallback: return current employee step data as snapshot
      const result = await pool.query(
        `SELECT e.emp_id, e.first_name, e.last_name, e.department, e.step,
                p.title as position_title,
                sg.grade, sg.monthly_salary
         FROM employees e
         LEFT JOIN positions p ON e.position_id = p.id
         LEFT JOIN salary_grades sg ON sg.id = e.salary_grade_id AND sg.step = e.step
         WHERE e.position_id IS NOT NULL AND e.step IS NOT NULL
         ORDER BY e.last_name ASC, e.first_name ASC`
      );
      return res.json(result.rows.map(row => ({
        emp_id: row.emp_id,
        first_name: row.first_name,
        last_name: row.last_name,
        department: row.department,
        position_title: row.position_title,
        grade: row.grade,
        current_step: row.step,
        monthly_salary: row.monthly_salary ? parseFloat(row.monthly_salary) : null,
        note: 'Audit trail not available - showing current step snapshot'
      })));
    }
  } catch (err) {
    console.error('GET /employees/step-increment-report error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/employees/next-id — Returns the next unused sequential employee ID
router.get('/next-id', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    // Fetch all existing emp_ids that match the PCGG-YYYY-NNN pattern
    const result = await pool.query(
      `SELECT emp_id FROM employees WHERE emp_id ~ '^PCGG-\\d{4}-\\d+$' ORDER BY emp_id`
    );

    const usedNumbers = new Set(
      result.rows.map(r => {
        const parts = r.emp_id.split('-');
        return parseInt(parts[2], 10);
      }).filter(n => !isNaN(n))
    );

    // Find the lowest unused sequential number starting from 1
    let next = 1;
    while (usedNumbers.has(next)) {
      next++;
    }

    // Use the year from the highest existing ID, or current year if none exist
    let year = new Date().getFullYear();
    if (result.rows.length > 0) {
      const lastId = result.rows[result.rows.length - 1].emp_id;
      const yearPart = parseInt(lastId.split('-')[1], 10);
      if (!isNaN(yearPart)) year = yearPart;
    }

    // Also get the next biometric_id (max + 1)
    const bioResult = await pool.query(
      `SELECT COALESCE(MAX(biometric_id), 100) + 1 AS next_bio FROM employees`
    );
    const nextBiometric = parseInt(bioResult.rows[0].next_bio, 10);

    res.json({
      emp_id: `PCGG-${year}-${String(next).padStart(3, '0')}`,
      biometric_id: nextBiometric
    });
  } catch (err) {
    console.error('GET /employees/next-id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/employees/pds-suggestions
// Returns the distinct values already in use across all employees for the
// free-text PDS §VIII lists (skills, non-academic distinctions, memberships).
// The form uses these for autocomplete and to reuse the canonical stored
// value ("Java Walkers") instead of creating near-duplicates
// ("java walkers"). Values are deduplicated case-insensitively, keeping the
// first-seen casing as canonical.
// NOTE: must be registered BEFORE '/:id' so Express doesn't treat
// 'pds-suggestions' as an employee id.
router.get('/pds-suggestions', authenticate, async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT 'skills' AS field, v.value AS value
        FROM employees e, jsonb_array_elements_text(e.pds->'skills') v
        WHERE jsonb_typeof(e.pds->'skills') = 'array'
      UNION ALL
      SELECT 'non_academic_distinctions', v.value
        FROM employees e, jsonb_array_elements_text(e.pds->'non_academic_distinctions') v
        WHERE jsonb_typeof(e.pds->'non_academic_distinctions') = 'array'
      UNION ALL
      SELECT 'memberships', v.value
        FROM employees e, jsonb_array_elements_text(e.pds->'memberships') v
        WHERE jsonb_typeof(e.pds->'memberships') = 'array'
    `);
    const suggestions = { skills: [], non_academic_distinctions: [], memberships: [] };
    const seen = { skills: new Set(), non_academic_distinctions: new Set(), memberships: new Set() };
    for (const { field, value } of rows) {
      const trimmed = String(value || '').trim();
      const key = trimmed.toLowerCase();
      if (!trimmed || seen[field].has(key)) continue;
      seen[field].add(key);
      suggestions[field].push(trimmed);
    }
    Object.values(suggestions).forEach(list => list.sort((a, b) => a.localeCompare(b)));
    res.json(suggestions);
  } catch (err) {
    console.error('GET /employees/pds-suggestions error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/employees/:id
router.get('/:id', authenticate, async (req, res) => {
  try {
    if (!(await canAccessEmployee(pool, req.user, req.params.id))) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    const employee = await employeeProfileService.getByEmployeeId(req.params.id);
    if (!employee) {
      return res.status(404).json({ error: 'Employee not found.' });
    }

    res.json(employee);
  } catch (err) {
    console.error('GET /employees/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/employees
router.post('/', authenticate, requireRole(...HR_ROLES), validateEmployee, async (req, res) => {
  try {
    const result = await employeeProvisioningService.create(req.body, req.pdsChanges);
    res.status(201).json(result);
  } catch (err) {
    if (err.log) console.error('POST /employees error:', err);
    const status = err.status || 500;
    res.status(status).json({ error: status === 500 ? 'An internal server error occurred.' : err.message });
  }
});

// POST /api/employees/deploy — change an employee's ACTUAL deployment
// location (department / division / optional sub unit) WITHOUT touching
// their official plantilla assignment (plantilla_id, official_* columns).
// `is_detached_deployment` is a generated column so it updates itself.
router.post('/deploy', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    const result = await employeeDeploymentService.update(req.body);
    if (!result) return res.status(404).json({ error: 'Employee not found.' });
    res.json(result);
  } catch (err) {
    console.error('POST /employees/deploy error:', err);
    const status = err.status || 500;
    res.status(status).json({ error: status === 500 ? 'An internal server error occurred.' : err.message });
  }
});

// PUT /api/employees/:id
router.put('/:id', authenticate, validateEmployee, async (req, res) => {
  const targetId = req.params.id;
  const isOwnProfile = isSelf(req.user, targetId);
  const canManage = canManageEmployees(req.user);

  if (!canManage) {
    if (!isOwnProfile) {
      return res.status(403).json({ error: 'Access denied.' });
    }
    req.body = stripPrivilegedEmployeeFields(req.body);
    if (req.body.pds === null) return res.status(403).json({ error: 'Only HR may clear the complete PDS record.' });

    // PDS Item 1 — a self-service edit may update contact info, education,
    // work experience, etc., but not the official identity fields (name,
    // DOB, place of birth, sex). Revert those to whatever is on file, then
    // re-sanitize cross-field chronology against the restored date_of_birth
    // (reverting date_of_birth can itself invalidate dates the user just
    // entered elsewhere in the form, e.g. a child's date of birth).
    if (req.body.pds !== undefined && req.body.pds !== null) {
      const current = await pool.query('SELECT pds FROM employees WHERE emp_id = $1', [targetId]);
      const restored = stripPrivilegedPDSFields(req.body.pds, current.rows[0]?.pds);
      const { pds: sanitized, changes } = sanitizePDS(restored);
      req.body.pds = sanitized;
      req.pdsChanges = [...(req.pdsChanges || []), ...changes];
    }
  }

  try {
    const result = await employeeUpdateService.update(
      targetId,
      req.body,
      req.user.emp_id || req.user.id,
      canManage,
      req.pdsChanges
    );
    if (!result) return res.status(404).json({ error: 'Employee not found.' });
    res.json(result);
  } catch (err) {
    if (err.log) console.error('PUT /employees/:id error:', err);
    const status = err.status || 500;
    res.status(status).json({ error: status === 500 ? 'An internal server error occurred.' : err.message });
  }
});

// DELETE /api/employees/:id (Toggle status — Inactive ↔ Active)
router.delete('/:id', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    const result = await employeeLifecycleService.toggleActiveStatus(req.params.id);
    if (!result) return res.status(404).json({ error: 'Employee not found.' });
    res.json(result);
  } catch (err) {
    console.error('DELETE /employees/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/employees/batch-increment-step
router.post('/batch-increment-step', authenticate, async (req, res) => {
  try {
    // Restrict to HR Administrator role
    if (!['HR Administrator', 'Super Administrator'].includes(req.user.role)) {
      return res.status(403).json({ error: 'Access denied. HR Administrator role required.' });
    }

    res.json(await stepIncrementService.incrementBatch(
      req.body?.empIds,
      req.user.emp_id || req.user.id
    ));
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('POST /employees/batch-increment-step error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/employees/:empId/increment-step
router.post('/:empId/increment-step', authenticate, async (req, res) => {
  try {
    // Restrict to HR Administrator role
    if (!['HR Administrator', 'Super Administrator'].includes(req.user.role)) {
      return res.status(403).json({ error: 'Access denied. HR Administrator role required.' });
    }

    const result = await stepIncrementService.increment(
      req.params.empId,
      req.user.emp_id || req.user.id
    );
    res.json(result);
  } catch (err) {
    console.error('POST /employees/:empId/increment-step error:', err);
    if (err.status && (err.status === 400 || err.status === 404)) {
      return res.status(err.status).json({ error: err.message });
    }
    if (err.expose) {
      return res.status(err.status).json({ error: err.message });
    }
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/employees/:id/set-password — HR Admin sets a new password for an employee
router.post(
  '/:id/set-password',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    const { new_password } = req.body;

    if (!new_password) {
      return res.status(400).json({ error: 'new_password is required.' });
    }
    if (new_password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    }
    if (new_password.length > 128) {
      return res.status(400).json({ error: 'Password must not exceed 128 characters.' });
    }

    try {
      const employee = await employeeIdentityService.setEmployeePassword(
        pool,
        req.params.id,
        new_password,
        req.user.emp_id
      );
      if (!employee) {
        return res.status(404).json({ error: 'Employee not found.' });
      }

      res.json({
        success: true,
        message: `Password for ${employee.first_name} ${employee.last_name} has been reset.`
      });
    } catch (err) {
      console.error('HR set-password error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

module.exports = router;
