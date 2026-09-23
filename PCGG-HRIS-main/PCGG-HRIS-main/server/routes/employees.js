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
  canListEmployees,
  canManageEmployees,
  canAccessEmployee,
  isSelf,
  stripPrivilegedEmployeeFields,
  stripPrivilegedPDSFields,
} = require('../middleware/access');
const { validateEmployee } = require('../middleware/validate');
const { sanitizePDS } = require('../utils/pdsValidation');

// GET /api/employees
router.get('/', authenticate, async (req, res) => {
  try {
    let query = `SELECT e.*, u.role, lb.vacation_leave, lb.sick_leave,
              p.title as position_title, p.salary_grade_id as pos_salary_grade_id,
              sg_base.grade as base_grade,
              sg_current.grade, sg_current.monthly_salary
       FROM employees e
       LEFT JOIN users u ON e.emp_id = u.emp_id
       LEFT JOIN leave_balances lb ON e.emp_id = lb.emp_id
       LEFT JOIN positions p ON e.position_id = p.id
       LEFT JOIN salary_grades sg_base ON sg_base.id = e.salary_grade_id
       LEFT JOIN salary_grades sg_current ON sg_current.grade = sg_base.grade AND sg_current.step = e.step
       WHERE 1=1`;
    
    const params = [];
    
    // SECURITY: Department Supervisors can only see their own department
    if (req.user.role === 'Department Supervisor') {
      params.push(req.user.department);
      query += ` AND e.department = $${params.length}`;
    } else if (!canListEmployees(req.user)) {
      params.push(req.user.emp_id);
      query += ` AND e.emp_id = $${params.length}`;
    }

    if (req.query.emp_id && canListEmployees(req.user)) {
      params.push(req.query.emp_id);
      query += ` AND e.emp_id = $${params.length}`;
    }
    
    query += ' ORDER BY e.emp_id DESC';
    
    const result = await pool.query(query, params);

    // Format to match the old db.json structure with new salary grade fields
    const employees = result.rows.map(row => ({
      emp_id: row.emp_id,
      biometric_id: row.biometric_id,
      first_name: row.first_name,
      last_name: row.last_name,
      email: row.email,
      role: row.role,
      department: row.department,
      position: row.position,
      status: row.status,
      date_hired: row.date_hired,
      // Legacy salary field - only include if employee has no salary grade
      salary: (row.position_id && row.salary_grade_id) ? null : parseFloat(row.salary || 0),
      leave_balances: {
        vacation_leave: parseFloat(row.vacation_leave || 0),
        sick_leave: parseFloat(row.sick_leave || 0)
      },
      pds: row.pds || null,
      // New salary grade fields
      position_id: row.position_id || null,
      step: row.step || null,
      salary_grade_id: row.salary_grade_id || null,
      position_title: row.position_title || null,
      grade: row.grade || null,
      monthly_salary: row.monthly_salary ? parseFloat(row.monthly_salary) : null,
      employee_type: row.employee_type || 'Permanent',
      cost_center_id: row.cost_center_id || null
    }));

    res.json(employees);
  } catch (err) {
    console.error('GET /employees error:', err);
    res.status(500).json({ error: err.message });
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
    res.status(500).json({ error: err.message });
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
    res.status(500).json({ error: err.message });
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
    res.status(500).json({ error: err.message });
  }
});

// GET /api/employees/:id
router.get('/:id', authenticate, async (req, res) => {
  try {
    if (!(await canAccessEmployee(pool, req.user, req.params.id))) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    const result = await pool.query(
      `SELECT e.*, u.role, lb.vacation_leave, lb.sick_leave,
              p.title as position_title, p.salary_grade_id as pos_salary_grade_id,
              sg_base.grade as base_grade,
              sg_current.grade, sg_current.monthly_salary
       FROM employees e
       LEFT JOIN users u ON e.emp_id = u.emp_id
       LEFT JOIN leave_balances lb ON e.emp_id = lb.emp_id
       LEFT JOIN positions p ON e.position_id = p.id
       LEFT JOIN salary_grades sg_base ON sg_base.id = e.salary_grade_id
       LEFT JOIN salary_grades sg_current ON sg_current.grade = sg_base.grade AND sg_current.step = e.step
       WHERE e.emp_id = $1`,
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Employee not found.' });
    }

    const row = result.rows[0];
    res.json({
      emp_id: row.emp_id,
      biometric_id: row.biometric_id,
      first_name: row.first_name,
      last_name: row.last_name,
      email: row.email,
      role: row.role,
      department: row.department,
      position: row.position,
      status: row.status,
      date_hired: row.date_hired,
      // Legacy salary field - only include if employee has no salary grade
      salary: (row.position_id && row.salary_grade_id) ? null : parseFloat(row.salary || 0),
      leave_balances: {
        vacation_leave: parseFloat(row.vacation_leave || 0),
        sick_leave: parseFloat(row.sick_leave || 0)
      },
      pds: row.pds || null,
      // New salary grade fields
      position_id: row.position_id || null,
      step: row.step || null,
      salary_grade_id: row.salary_grade_id || null,
      position_title: row.position_title || null,
      grade: row.grade || null,
      monthly_salary: row.monthly_salary ? parseFloat(row.monthly_salary) : null,
      employee_type: row.employee_type || 'Permanent',
      cost_center_id: row.cost_center_id || null
    });
  } catch (err) {
    console.error('GET /employees/:id error:', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/employees
router.post('/', authenticate, requireRole(...HR_ROLES), validateEmployee, async (req, res) => {
  const { emp_id, biometric_id, first_name, last_name, email, department, position, status, date_hired, salary, role, password, leave_balances, pds, position_id, step } = req.body;

  try {
    // Begin transaction (like MySQL START TRANSACTION)
    await pool.query('BEGIN');

    // Check for duplicate email
    const emailCheck = await pool.query(
      'SELECT emp_id FROM employees WHERE LOWER(email) = LOWER($1)',
      [email]
    );
    
    if (emailCheck.rows.length > 0) {
      await pool.query('ROLLBACK');
      return res.status(400).json({ error: 'Email already exists. Please use a different email address.' });
    }

    // Validate position_id exists if provided
    if (position_id) {
      const positionCheck = await pool.query(
        `SELECT p.id, p.salary_grade_id, et.name AS employment_type
         FROM positions p
         LEFT JOIN employment_types et ON p.employment_type_id = et.id
         WHERE p.id = $1`,
        [position_id]
      );
      
      if (positionCheck.rows.length === 0) {
        await pool.query('ROLLBACK');
        return res.status(400).json({ error: 'Invalid position_id: Position does not exist.' });
      }

      const positionData = positionCheck.rows[0];
      const salary_grade_id = positionData.salary_grade_id;
      // Employment type is inherited from the plantilla position.
      const employee_type = positionData.employment_type || 'Permanent';

      // Validate step is valid for the position's salary grade
      if (step) {
        const stepCheck = await pool.query(
          'SELECT grade FROM salary_grades WHERE id = $1',
          [salary_grade_id]
        );
        
        if (stepCheck.rows.length > 0) {
          const grade = stepCheck.rows[0].grade;
          
          // SG 33 only has steps 1-2, all others have steps 1-8
          if (grade === 33 && step > 2) {
            await pool.query('ROLLBACK');
            return res.status(400).json({ error: `Invalid step for Salary Grade 33: Step must be 1 or 2 (provided: ${step}).` });
          }
          
          if (step < 1 || step > 8) {
            await pool.query('ROLLBACK');
            return res.status(400).json({ error: `Invalid step: Step must be between 1 and 8 (provided: ${step}).` });
          }
        }
      }

      // Insert employee with position_id, step, and salary_grade_id
      await pool.query(
        `INSERT INTO employees (emp_id, biometric_id, first_name, last_name, email, department, position, status, date_hired, salary, pds, position_id, step, salary_grade_id, employee_type)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
        [emp_id, biometric_id, first_name, last_name, email, department, position, status || 'Active', date_hired, salary || 0, pds ? JSON.stringify(pds) : null, position_id, step || 1, salary_grade_id, employee_type]
      );
    } else {
      // Insert employee without position (legacy mode)
      await pool.query(
        `INSERT INTO employees (emp_id, biometric_id, first_name, last_name, email, department, position, status, date_hired, salary, pds)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [emp_id, biometric_id, first_name, last_name, email, department, position, status || 'Active', date_hired, salary || 0, pds ? JSON.stringify(pds) : null]
      );
    }

    // Create user credentials
    const passwordHash = await bcrypt.hash(password || 'pcgg1234', 10);
    await pool.query(
      'INSERT INTO users (emp_id, password_hash, role) VALUES ($1, $2, $3)',
      [emp_id, passwordHash, role || 'Regular Employee']
    );

    // Create leave balances - ensure they're set correctly
    const vlBalance = leave_balances?.vacation_leave !== undefined ? leave_balances.vacation_leave : 15;
    const slBalance = leave_balances?.sick_leave !== undefined ? leave_balances.sick_leave : 15;
    
    await pool.query(
      'INSERT INTO leave_balances (emp_id, vacation_leave, sick_leave) VALUES ($1, $2, $3)',
      [emp_id, vlBalance, slBalance]
    );

    await pool.query(
      'UPDATE users SET email_verified = FALSE WHERE emp_id = $1',
      [emp_id]
    );

    await pool.query('COMMIT');

    try {
      const { issueEmailVerification } = require('../utils/auth-helpers');
      await issueEmailVerification(emp_id, email, first_name);
    } catch (mailErr) {
      console.error('Employee verification email error:', mailErr.message);
    }

    res.status(201).json({
      message: 'Employee created successfully.',
      emp_id,
      ...(req.pdsChanges?.length ? { pds_warnings: req.pdsChanges } : {}),
    });
  } catch (err) {
    await pool.query('ROLLBACK');
    console.error('POST /employees error:', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/employees/deploy — change an employee's ACTUAL deployment
// location (department / division / optional sub unit) WITHOUT touching
// their official plantilla assignment (plantilla_id, official_* columns).
// `is_detached_deployment` is a generated column so it updates itself.
router.post('/deploy', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    const { emp_id, deployed_sub_unit_id } = req.body;
    let { deployed_department_id, deployed_division_id } = req.body;
    if (!emp_id) return res.status(400).json({ error: 'emp_id is required.' });
    if (!deployed_division_id && !deployed_department_id) {
      return res.status(400).json({ error: 'A deployed division or department is required.' });
    }

    // Resolve/validate the division -> department relationship
    if (deployed_division_id) {
      const { rows: dv } = await pool.query(
        'SELECT id, department_id FROM divisions WHERE id = $1', [deployed_division_id]);
      if (!dv.length) return res.status(400).json({ error: 'Deployed division does not exist.' });
      if (deployed_department_id && Number(deployed_department_id) !== dv[0].department_id) {
        return res.status(400).json({ error: 'Deployed division does not belong to the given department.' });
      }
      deployed_department_id = dv[0].department_id;
    }

    // Validate the sub unit belongs to the chosen division (or, for
    // department-level sub units like Docket Section, the department)
    if (deployed_sub_unit_id) {
      const { rows: sc } = await pool.query(
        'SELECT id, department_id, division_id FROM sub_units WHERE id = $1', [deployed_sub_unit_id]);
      if (!sc.length) return res.status(400).json({ error: 'Deployed sub unit does not exist.' });
      const s = sc[0];
      const parentOk = s.division_id
        ? Number(deployed_division_id) === s.division_id
        : Number(deployed_department_id) === s.department_id;
      if (!parentOk) {
        return res.status(400).json({ error: 'Sub unit does not belong to the chosen division/department.' });
      }
      if (s.division_id) deployed_division_id = s.division_id;
      deployed_department_id = s.department_id;
    }

    const { rows } = await pool.query(`
      UPDATE employees SET
        deployed_department_id = $2,
        deployed_division_id   = $3,
        deployed_sub_unit_id   = $4,
        updated_at             = NOW()
      WHERE emp_id = $1
      RETURNING emp_id, first_name, last_name, deployed_department_id,
                deployed_division_id, deployed_sub_unit_id, is_detached_deployment
    `, [emp_id, deployed_department_id, deployed_division_id, deployed_sub_unit_id || null]);

    if (!rows.length) return res.status(404).json({ error: 'Employee not found.' });
    res.json({ message: 'Deployment updated.', employee: rows[0] });
  } catch (err) {
    console.error('POST /employees/deploy error:', err);
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/employees/:id
router.put('/:id', authenticate, validateEmployee, async (req, res) => {
  const targetId = req.params.id;
  const isOwnProfile = isSelf(req.user, targetId);

  if (!canManageEmployees(req.user)) {
    if (!isOwnProfile) {
      return res.status(403).json({ error: 'Access denied.' });
    }
    Object.assign(req.body, stripPrivilegedEmployeeFields(req.body));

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

  const { biometric_id, first_name, last_name, email, department, position, status, date_hired, salary, role, leave_balances, pds, position_id, step } = req.body;

  try {
    await pool.query('BEGIN');

    // If position_id is being updated, validate it and get salary_grade_id
    let salary_grade_id = null;
    let oldEmployeeData = null;
    let derivedEmployeeType = null;

    // Fetch current employee data for history logging whenever a tracked field changes
    if (position_id !== undefined || step !== undefined || status !== undefined || department !== undefined) {
      const currentEmp = await pool.query(
        'SELECT position_id, step, salary_grade_id, status, employee_type, department FROM employees WHERE emp_id = $1',
        [req.params.id]
      );
      if (currentEmp.rows.length > 0) {
        oldEmployeeData = currentEmp.rows[0];
      }
    }

    // Handle position_id changes
    if (position_id !== undefined) {
      if (position_id === null) {
        // Clearing position assignment
        salary_grade_id = null;
      } else {
        // Validate position_id exists
        const positionCheck = await pool.query(
          `SELECT p.id, p.salary_grade_id, et.name AS employment_type
           FROM positions p
           LEFT JOIN employment_types et ON p.employment_type_id = et.id
           WHERE p.id = $1`,
          [position_id]
        );
        
        if (positionCheck.rows.length === 0) {
          await pool.query('ROLLBACK');
          return res.status(400).json({ error: 'Invalid position_id: Position does not exist.' });
        }

        const positionData = positionCheck.rows[0];

        // Employment type is a property of the plantilla position, so the
        // employee always inherits it rather than it being set by the client.
        derivedEmployeeType = positionData.employment_type || null;
        const baseSalaryGradeId = positionData.salary_grade_id;
        
        // Get the grade from the base salary_grade_id
        const gradeResult = await pool.query(
          'SELECT grade FROM salary_grades WHERE id = $1',
          [baseSalaryGradeId]
        );
        
        if (gradeResult.rows.length === 0) {
          await pool.query('ROLLBACK');
          return res.status(400).json({ error: 'Salary grade not found for position.' });
        }
        
        const grade = gradeResult.rows[0].grade;
        const stepToUse = step !== undefined ? step : (oldEmployeeData?.step || 1);
        
        // Get the salary_grade_id for the specific step
        const stepSalaryGradeResult = await pool.query(
          'SELECT id FROM salary_grades WHERE grade = $1 AND step = $2',
          [grade, stepToUse]
        );
        
        if (stepSalaryGradeResult.rows.length === 0) {
          await pool.query('ROLLBACK');
          return res.status(400).json({ error: `Salary grade not found for SG ${grade} Step ${stepToUse}.` });
        }
        
        salary_grade_id = stepSalaryGradeResult.rows[0].id;

        // Validate step is valid for the salary grade
        if (stepToUse) {
          // SG 33 only has steps 1-2, all others have steps 1-8
          if (grade === 33 && stepToUse > 2) {
            await pool.query('ROLLBACK');
            return res.status(400).json({ error: `Invalid step for Salary Grade 33: Step must be 1 or 2 (provided: ${stepToUse}).` });
          }
          
          if (stepToUse < 1 || stepToUse > 8) {
            await pool.query('ROLLBACK');
            return res.status(400).json({ error: `Invalid step: Step must be between 1 and 8 (provided: ${stepToUse}).` });
          }
        }
      }
    } else if (step !== undefined && oldEmployeeData) {
      // Step is being updated but position is not changing
      // Need to update salary_grade_id to match the new step
      if (oldEmployeeData.salary_grade_id) {
        // Get the current grade
        const gradeResult = await pool.query(
          'SELECT grade FROM salary_grades WHERE id = $1',
          [oldEmployeeData.salary_grade_id]
        );
        
        if (gradeResult.rows.length > 0) {
          const grade = gradeResult.rows[0].grade;
          
          // Validate step
          if (grade === 33 && step > 2) {
            await pool.query('ROLLBACK');
            return res.status(400).json({ error: `Invalid step for Salary Grade 33: Step must be 1 or 2 (provided: ${step}).` });
          }
          
          if (step < 1 || step > 8) {
            await pool.query('ROLLBACK');
            return res.status(400).json({ error: `Invalid step: Step must be between 1 and 8 (provided: ${step}).` });
          }
          
          // Get the new salary_grade_id for the new step
          const newSalaryGradeResult = await pool.query(
            'SELECT id FROM salary_grades WHERE grade = $1 AND step = $2',
            [grade, step]
          );
          
          if (newSalaryGradeResult.rows.length === 0) {
            await pool.query('ROLLBACK');
            return res.status(400).json({ error: `Salary grade not found for SG ${grade} Step ${step}.` });
          }
          
          salary_grade_id = newSalaryGradeResult.rows[0].id;
        }
      }
    }

    // Build dynamic update query
    const updates = [];
    const values = [req.params.id];
    let paramCount = 2;

    if (biometric_id !== undefined) {
      updates.push(`biometric_id = $${paramCount}`);
      values.push(biometric_id);
      paramCount++;
    }
    if (first_name !== undefined) {
      updates.push(`first_name = $${paramCount}`);
      values.push(first_name);
      paramCount++;
    }
    if (last_name !== undefined) {
      updates.push(`last_name = $${paramCount}`);
      values.push(last_name);
      paramCount++;
    }
    if (email !== undefined) {
      updates.push(`email = $${paramCount}`);
      values.push(email);
      paramCount++;
    }
    if (department !== undefined) {
      updates.push(`department = $${paramCount}`);
      values.push(department);
      paramCount++;
    }
    if (position !== undefined) {
      updates.push(`position = $${paramCount}`);
      values.push(position);
      paramCount++;
    }
    if (status !== undefined) {
      updates.push(`status = $${paramCount}`);
      values.push(status);
      paramCount++;
    }
    if (date_hired !== undefined) {
      updates.push(`date_hired = $${paramCount}`);
      values.push(date_hired);
      paramCount++;
    }
    if (salary !== undefined) {
      updates.push(`salary = $${paramCount}`);
      values.push(salary);
      paramCount++;
    }
    if (pds !== undefined) {
      updates.push(`pds = $${paramCount}`);
      values.push(pds ? JSON.stringify(pds) : null);
      paramCount++;
    }
    if (position_id !== undefined) {
      updates.push(`position_id = $${paramCount}`);
      values.push(position_id);
      paramCount++;
    }
    if (step !== undefined) {
      updates.push(`step = $${paramCount}`);
      values.push(step);
      paramCount++;
    }
    if (salary_grade_id !== undefined) {
      updates.push(`salary_grade_id = $${paramCount}`);
      values.push(salary_grade_id);
      paramCount++;
    }

    // Employment type is never taken from the request body — it is derived
    // from the employment type of the plantilla position being assigned.
    if (derivedEmployeeType !== null) {
      updates.push(`employee_type = $${paramCount}`);
      values.push(derivedEmployeeType);
      paramCount++;
    }

    // Always update updated_at
    updates.push('updated_at = NOW()');

    // Update employee if there are changes
    if (updates.length > 1) { // More than just updated_at
      const updateQuery = `UPDATE employees SET ${updates.join(', ')} WHERE emp_id = $1`;
      await pool.query(updateQuery, values);
    }

    // Update role if provided (HR only)
    if (role !== undefined && canManageEmployees(req.user)) {
      await pool.query('UPDATE users SET role = $2 WHERE emp_id = $1', [req.params.id, role]);
    }

    // Update leave balances if provided (HR only)
    if (leave_balances && canManageEmployees(req.user)) {
      await pool.query(
        `UPDATE leave_balances SET 
          vacation_leave = COALESCE($2, vacation_leave), 
          sick_leave = COALESCE($3, sick_leave),
          updated_at = NOW()
         WHERE emp_id = $1`,
        [req.params.id, leave_balances.vacation_leave, leave_balances.sick_leave]
      );
    }

    await pool.query('COMMIT');

    // Log position/step changes to audit trail
    if (oldEmployeeData && (position_id !== undefined || step !== undefined)) {
      const positionChanged = position_id !== undefined && position_id !== oldEmployeeData.position_id;
      const stepChanged = step !== undefined && step !== oldEmployeeData.step;

      if (positionChanged || stepChanged) {
        try {
          await pool.query(
            `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
            [
              req.params.id,
              'UPDATE_EMPLOYEE_POSITION',
              'employee',
              req.params.id,
              JSON.stringify({
                position_id: oldEmployeeData.position_id,
                step: oldEmployeeData.step,
                salary_grade_id: oldEmployeeData.salary_grade_id
              }),
              JSON.stringify({
                position_id: position_id !== undefined ? position_id : oldEmployeeData.position_id,
                step: step !== undefined ? step : oldEmployeeData.step,
                salary_grade_id: salary_grade_id !== null ? salary_grade_id : oldEmployeeData.salary_grade_id
              }),
              req.user.emp_id || req.user.id
            ]
          );
        } catch (auditErr) {
          console.error('Audit trail error (employee position update):', auditErr);
        }
      }
    }


    // ── Employment History Logging ──────────────────────────────────────────
    // Auto-log significant changes to the employment_history table
    // so HR can view a complete Service Record for each employee.
    try {
      const currentEmpFull = await pool.query(
        'SELECT position_id, step, salary_grade_id, status, employee_type, department FROM employees WHERE emp_id = $1',
        [req.params.id]
      );
      if (currentEmpFull.rows.length > 0) {
        const cur = currentEmpFull.rows[0];

        // Fetch position title for readable history entries
        let positionTitle = null;
        if (cur.position_id) {
          const posRes = await pool.query('SELECT title FROM positions WHERE id = $1', [cur.position_id]);
          if (posRes.rows.length > 0) positionTitle = posRes.rows[0].title;
        }

        // Fetch salary grade info
        let gradeInfo = null;
        if (cur.salary_grade_id) {
          const sgRes = await pool.query('SELECT grade, step, monthly_salary FROM salary_grades WHERE id = $1', [cur.salary_grade_id]);
          if (sgRes.rows.length > 0) gradeInfo = sgRes.rows[0];
        }

        const historyEntries = [];

        // Position or step changed
        if (oldEmployeeData && (position_id !== undefined || step !== undefined)) {
          const posChanged  = position_id !== undefined && position_id !== oldEmployeeData.position_id;
          const stepChanged = step !== undefined && parseInt(step) !== parseInt(oldEmployeeData.step);
          if (posChanged || stepChanged) {
            historyEntries.push({
              change_type: stepChanged && !posChanged ? 'STEP_INCREMENT' : 'POSITION_CHANGE',
              old_value: {
                position_id: oldEmployeeData.position_id,
                step: oldEmployeeData.step,
                salary_grade_id: oldEmployeeData.salary_grade_id
              },
              new_value: {
                position_id: cur.position_id,
                position_title: positionTitle,
                step: cur.step,
                salary_grade_id: cur.salary_grade_id,
                grade: gradeInfo?.grade,
                monthly_salary: gradeInfo?.monthly_salary
              }
            });
          }
        }

        // Status changed
        if (status !== undefined) {
          const prevStatus = oldEmployeeData?.status;
          if (prevStatus && prevStatus !== cur.status) {
            historyEntries.push({
              change_type: 'STATUS_CHANGE',
              old_value: { status: prevStatus },
              new_value: { status: cur.status }
            });
          }
        }

        // Employment type changed (inherited from the new position)
        if (derivedEmployeeType !== null) {
          const prevType = oldEmployeeData?.employee_type;
          if (prevType && prevType !== cur.employee_type) {
            historyEntries.push({
              change_type: 'EMPLOYMENT_TYPE_CHANGE',
              old_value: { employee_type: prevType },
              new_value: { employee_type: cur.employee_type }
            });
          }
        }

        // Department changed
        if (department !== undefined) {
          const prevDept = oldEmployeeData?.department;
          if (prevDept && prevDept !== cur.department) {
            historyEntries.push({
              change_type: 'DEPARTMENT_CHANGE',
              old_value: { department: prevDept },
              new_value: { department: cur.department }
            });
          }
        }

        for (const entry of historyEntries) {
          await pool.query(
            `INSERT INTO employment_history
               (emp_id, change_type, old_value, new_value, effective_date, recorded_by)
             VALUES ($1, $2, $3, $4, CURRENT_DATE, $5)`,
            [
              req.params.id,
              entry.change_type,
              entry.old_value ? JSON.stringify(entry.old_value) : null,
              JSON.stringify(entry.new_value),
              req.user.emp_id
            ]
          );
        }
      }
    } catch (histErr) {
      // Non-fatal — don't fail the update if history logging fails
      console.error('Employment history logging error:', histErr.message);
    }
    // ── End Employment History Logging ──────────────────────────────────────

    res.json({
      message: 'Employee updated successfully.',
      ...(req.pdsChanges?.length ? { pds_warnings: req.pdsChanges } : {}),
    });
  } catch (err) {
    await pool.query('ROLLBACK');
    console.error('PUT /employees/:id error:', err);
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/employees/:id (Toggle status — Inactive ↔ Active)
router.delete('/:id', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    // Get current status
    const current = await pool.query(
      'SELECT status FROM employees WHERE emp_id = $1',
      [req.params.id]
    );
    
    if (current.rows.length === 0) {
      return res.status(404).json({ error: 'Employee not found.' });
    }
    
    const newStatus = current.rows[0].status === 'Active' ? 'Inactive' : 'Active';
    const isActive = newStatus === 'Active';
    
    await pool.query(
      "UPDATE employees SET status = $2, updated_at = NOW() WHERE emp_id = $1",
      [req.params.id, newStatus]
    );
    await pool.query(
      'UPDATE users SET is_active = $2 WHERE emp_id = $1',
      [req.params.id, isActive]
    );
    res.json({ message: `Employee ${newStatus === 'Active' ? 'reactivated' : 'deactivated'}.` });
  } catch (err) {
    console.error('DELETE /employees/:id error:', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/employees/batch-increment-step
router.post('/batch-increment-step', authenticate, async (req, res) => {
  try {
    // Restrict to HR Administrator role
    if (!['HR Administrator', 'Super Administrator'].includes(req.user.role)) {
      return res.status(403).json({ error: 'Access denied. HR Administrator role required.' });
    }

    const { empIds } = req.body;
    if (!Array.isArray(empIds) || empIds.length === 0) {
      return res.status(400).json({ error: 'empIds must be a non-empty array of employee IDs.' });
    }

    let processed = 0;
    let skipped = 0;
    const errors = [];

    for (const empId of empIds) {
      try {
        // Fetch employee with salary grade info
        const empResult = await pool.query(
          `SELECT e.emp_id, e.first_name, e.last_name, e.step, e.salary_grade_id, e.position_id,
                  sg.grade
           FROM employees e
           LEFT JOIN salary_grades sg ON sg.id = e.salary_grade_id AND sg.step = e.step
           WHERE e.emp_id = $1`,
          [empId]
        );

        if (empResult.rows.length === 0) {
          errors.push({ empId, error: 'Employee not found.' });
          continue;
        }

        const emp = empResult.rows[0];

        if (!emp.position_id || !emp.salary_grade_id) {
          errors.push({ empId, error: 'Employee does not have a position or salary grade assigned.' });
          continue;
        }

        const maxStep = emp.grade === 33 ? 2 : 8;
        const currentStep = emp.step || 1;

        if (currentStep >= maxStep) {
          // Skip employees at max step
          skipped++;
          continue;
        }

        // Increment step and update salary_grade_id
        const newStep = currentStep + 1;
        
        // Get the new salary_grade_id for the incremented step
        const newSalaryGradeResult = await pool.query(
          'SELECT id FROM salary_grades WHERE grade = $1 AND step = $2',
          [emp.grade, newStep]
        );
        
        if (newSalaryGradeResult.rows.length === 0) {
          errors.push({ empId, error: `Salary grade record not found for SG ${emp.grade} Step ${newStep}.` });
          continue;
        }
        
        const newSalaryGradeId = newSalaryGradeResult.rows[0].id;
        
        // Update both step and salary_grade_id
        await pool.query(
          'UPDATE employees SET step = $2, salary_grade_id = $3, updated_at = NOW() WHERE emp_id = $1',
          [empId, newStep, newSalaryGradeId]
        );

        // Log to audit trail
        try {
          await pool.query(
            `INSERT INTO audit_trail (emp_id, action, details, performed_by, created_at)
             VALUES ($1, 'STEP_INCREMENT', $2, $3, NOW())`,
            [empId, `Step incremented from ${currentStep} to ${currentStep + 1} (batch)`, req.user.emp_id || req.user.id]
          );
        } catch (auditErr) {
          console.log(`Audit trail: Batch step increment for ${empId} from ${currentStep} to ${currentStep + 1}`);
        }

        processed++;
      } catch (empErr) {
        errors.push({ empId, error: empErr.message });
      }
    }

    res.json({ processed, skipped, errors });
  } catch (err) {
    console.error('POST /employees/batch-increment-step error:', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/employees/:empId/increment-step
router.post('/:empId/increment-step', authenticate, async (req, res) => {
  try {
    const { empId } = req.params;

    // Restrict to HR Administrator role
    if (!['HR Administrator', 'Super Administrator'].includes(req.user.role)) {
      return res.status(403).json({ error: 'Access denied. HR Administrator role required.' });
    }

    // Fetch employee with salary grade info
    const empResult = await pool.query(
      `SELECT e.emp_id, e.step, e.salary_grade_id, e.position_id,
              sg.grade
       FROM employees e
       LEFT JOIN salary_grades sg ON sg.id = e.salary_grade_id AND sg.step = e.step
       WHERE e.emp_id = $1`,
      [empId]
    );

    if (empResult.rows.length === 0) {
      return res.status(404).json({ error: 'Employee not found.' });
    }

    const emp = empResult.rows[0];

    if (!emp.position_id || !emp.salary_grade_id) {
      return res.status(400).json({ error: 'Employee does not have a position or salary grade assigned.' });
    }

    const maxStep = emp.grade === 33 ? 2 : 8;
    const currentStep = emp.step || 1;

    if (currentStep >= maxStep) {
      return res.status(400).json({
        error: `Employee is already at maximum step (Step ${currentStep}) for SG ${emp.grade}.`
      });
    }

    // Increment step and update salary_grade_id
    const newStep = currentStep + 1;
    
    // Get the new salary_grade_id for the incremented step
    const newSalaryGradeResult = await pool.query(
      'SELECT id FROM salary_grades WHERE grade = $1 AND step = $2',
      [emp.grade, newStep]
    );
    
    if (newSalaryGradeResult.rows.length === 0) {
      return res.status(500).json({ 
        error: `Salary grade record not found for SG ${emp.grade} Step ${newStep}.` 
      });
    }
    
    const newSalaryGradeId = newSalaryGradeResult.rows[0].id;
    
    // Update both step and salary_grade_id
    await pool.query(
      'UPDATE employees SET step = $2, salary_grade_id = $3, updated_at = NOW() WHERE emp_id = $1',
      [empId, newStep, newSalaryGradeId]
    );

    // Log to audit trail if table exists, otherwise console log
    try {
      await pool.query(
        `INSERT INTO audit_trail (emp_id, action, details, performed_by, created_at)
         VALUES ($1, 'STEP_INCREMENT', $2, $3, NOW())`,
        [empId, `Step incremented from ${currentStep} to ${currentStep + 1}`, req.user.emp_id || req.user.id]
      );
    } catch (auditErr) {
      console.log(`Audit trail: Step increment for employee ${empId} from step ${currentStep} to ${currentStep + 1} by ${req.user.emp_id || req.user.id}`);
    }

    // Fetch updated employee
    const updated = await pool.query(
      `SELECT e.*, u.role, lb.vacation_leave, lb.sick_leave,
              p.title as position_title,
              sg_base.grade as base_grade,
              sg_current.grade, sg_current.monthly_salary
       FROM employees e
       LEFT JOIN users u ON e.emp_id = u.emp_id
       LEFT JOIN leave_balances lb ON e.emp_id = lb.emp_id
       LEFT JOIN positions p ON e.position_id = p.id
       LEFT JOIN salary_grades sg_base ON sg_base.id = e.salary_grade_id
       LEFT JOIN salary_grades sg_current ON sg_current.grade = sg_base.grade AND sg_current.step = e.step
       WHERE e.emp_id = $1`,
      [empId]
    );

    const row = updated.rows[0];
    res.json({
      message: `Step incremented to Step ${row.step} for ${row.first_name} ${row.last_name}.`,
      employee: {
        emp_id: row.emp_id,
        first_name: row.first_name,
        last_name: row.last_name,
        position_id: row.position_id,
        step: row.step,
        salary_grade_id: row.salary_grade_id,
        position_title: row.position_title,
        grade: row.grade,
        monthly_salary: row.monthly_salary ? parseFloat(row.monthly_salary) : null
      }
    });
  } catch (err) {
    console.error('POST /employees/:empId/increment-step error:', err);
    res.status(500).json({ error: err.message });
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
      // Verify employee exists
      const empCheck = await pool.query('SELECT emp_id, first_name, last_name FROM employees WHERE emp_id = $1', [req.params.id]);
      if (empCheck.rows.length === 0) {
        return res.status(404).json({ error: 'Employee not found.' });
      }

      const hashed = await bcrypt.hash(new_password, 10);
      await pool.query('UPDATE users SET password_hash = $1 WHERE emp_id = $2', [hashed, req.params.id]);

      // Audit log
      try {
        await pool.query(
          `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
           VALUES ($1, 'PASSWORD_RESET_BY_HR', 'user', $1, $2, $3, NOW())`,
          [
            req.params.id,
            JSON.stringify({ reset_by: req.user.emp_id, method: 'hr_admin' }),
            req.user.emp_id
          ]
        );
      } catch { /* non-fatal */ }

      res.json({
        success: true,
        message: `Password for ${empCheck.rows[0].first_name} ${empCheck.rows[0].last_name} has been reset.`
      });
    } catch (err) {
      console.error('HR set-password error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

module.exports = router;
