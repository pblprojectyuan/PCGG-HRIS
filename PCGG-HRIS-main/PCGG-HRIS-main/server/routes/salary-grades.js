/**
 * Salary Grades Routes
 * 
 * Manages salary grade schedules, positions, and CSV import/export
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const multer = require('multer');
const { parse } = require('csv-parse/sync');
const { stringify } = require('csv-stringify/sync');

// Configure multer for CSV file uploads
const upload = multer({ 
  storage: multer.memoryStorage(),
  fileFilter: (req, file, cb) => {
    if (file.mimetype === 'text/csv' || file.originalname.endsWith('.csv')) {
      cb(null, true);
    } else {
      cb(new Error('Only CSV files are allowed'));
    }
  }
});

/**
 * In-memory cache for salary grade data
 * Salary grades rarely change (only when government schedules update)
 */
let salaryGradesCache = null;
let cacheTimestamp = null;

/**
 * Load salary grades into cache
 */
async function loadSalaryGradesCache() {
  try {
    const result = await pool.query(
      `SELECT id, grade, step, monthly_salary, effective_date, created_at, updated_at
       FROM salary_grades
       ORDER BY grade ASC, step ASC`
    );
    salaryGradesCache = result.rows;
    cacheTimestamp = new Date();
    console.log(`Salary grades cache loaded: ${salaryGradesCache.length} records at ${cacheTimestamp.toISOString()}`);
    return salaryGradesCache;
  } catch (err) {
    console.error('Error loading salary grades cache:', err);
    throw err;
  }
}

/**
 * Invalidate salary grades cache
 */
function invalidateSalaryGradesCache() {
  salaryGradesCache = null;
  cacheTimestamp = null;
  console.log('Salary grades cache invalidated');
}

/**
 * Get salary grades from cache or load if not cached
 */
async function getSalaryGrades() {
  if (!salaryGradesCache) {
    return await loadSalaryGradesCache();
  }
  return salaryGradesCache;
}

/**
 * Validation helper functions
 */
function validateGrade(grade) {
  const gradeNum = parseInt(grade);
  if (isNaN(gradeNum)) {
    return { valid: false, error: 'Salary grade must be a valid number. Please enter a number between 1 and 33.' };
  }
  if (gradeNum < 1 || gradeNum > 33) {
    return { valid: false, error: `Salary grade must be between 1 and 33. You entered: ${gradeNum}` };
  }
  return { valid: true, value: gradeNum };
}

function validateStep(step, grade) {
  const stepNum = parseInt(step);
  if (isNaN(stepNum)) {
    return { valid: false, error: 'Step must be a valid number. Please enter a number between 1 and 8.' };
  }
  if (stepNum < 1 || stepNum > 8) {
    return { valid: false, error: `Step must be between 1 and 8. You entered: ${stepNum}` };
  }
  // Special validation for SG 33
  if (grade === 33 && stepNum > 2) {
    return { valid: false, error: `Salary Grade 33 only has steps 1 and 2. You entered step ${stepNum}, which is not valid for this grade.` };
  }
  return { valid: true, value: stepNum };
}

function validateMonthlySalary(salary) {
  if (salary === undefined || salary === null) {
    return { valid: false, error: 'Monthly salary is required. Please enter a salary amount.' };
  }
  const salaryNum = parseFloat(salary);
  if (isNaN(salaryNum)) {
    return { valid: false, error: 'Monthly salary must be a valid number. Please enter a numeric value (e.g., 25000.00).' };
  }
  if (salaryNum <= 0) {
    return { valid: false, error: `Monthly salary must be greater than zero. You entered: ₱${salaryNum.toLocaleString('en-PH', { minimumFractionDigits: 2 })}` };
  }
  return { valid: true, value: salaryNum };
}

// GET /api/salary-grades - List all salary grades
router.get('/', authenticate, requireRole('Super Administrator', 'HR Administrator', 'Payroll Officer'), async (req, res) => {
  try {
    const salaryGrades = await getSalaryGrades();
    res.json(salaryGrades);
  } catch (err) {
    console.error('GET /salary-grades error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/salary-grades/export - Export CSV (HR Admin only) - MUST BE BEFORE /:id
router.get('/export', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT grade, step, monthly_salary
       FROM salary_grades
       ORDER BY grade ASC, step ASC`
    );

    // Convert to CSV
    const csv = stringify(result.rows, {
      header: true,
      columns: ['grade', 'step', 'monthly_salary']
    });

    // Set headers for file download
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename=salary-schedule.csv');
    res.send(csv);
  } catch (err) {
    console.error('GET /salary-grades/export error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/salary-grades/by-grade/:grade - Get all steps for a grade - MUST BE BEFORE /:id
router.get('/by-grade/:grade', authenticate, async (req, res) => {
  const gradeValidation = validateGrade(req.params.grade);
  if (!gradeValidation.valid) {
    return res.status(400).json({ error: gradeValidation.error });
  }

  try {
    const salaryGrades = await getSalaryGrades();
    const gradeRecords = salaryGrades.filter(sg => sg.grade === gradeValidation.value);
    res.json(gradeRecords);
  } catch (err) {
    console.error('GET /salary-grades/by-grade/:grade error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/salary-grades/positions/:gradeId - Get positions for a grade - MUST BE BEFORE /:id
router.get('/positions/:gradeId', authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT p.*, 
              sg.grade, sg.step, sg.monthly_salary,
              COUNT(e.emp_id) as employee_count
       FROM positions p
       JOIN salary_grades sg ON p.salary_grade_id = sg.id
       LEFT JOIN employees e ON e.position_id = p.id AND e.status = 'Active'
       WHERE p.salary_grade_id = $1
       GROUP BY p.id, sg.grade, sg.step, sg.monthly_salary
       ORDER BY p.title`,
      [req.params.gradeId]
    );

    res.json(result.rows);
  } catch (err) {
    console.error('GET /salary-grades/positions/:gradeId error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/salary-grades/:id - Get single salary grade
router.get('/:id', authenticate, async (req, res) => {
  try {
    const salaryGrades = await getSalaryGrades();
    const salaryGrade = salaryGrades.find(sg => sg.id === parseInt(req.params.id));
    
    if (!salaryGrade) {
      return res.status(404).json({ error: 'Salary grade not found.' });
    }

    res.json(salaryGrade);
  } catch (err) {
    console.error('GET /salary-grades/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// PUT /api/salary-grades/:id - Update salary amount (HR Admin only)
router.put('/:id', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  const { monthly_salary } = req.body;

  // Validate monthly_salary
  const salaryValidation = validateMonthlySalary(monthly_salary);
  if (!salaryValidation.valid) {
    return res.status(400).json({ error: salaryValidation.error });
  }

  try {
    // Get old value for audit trail
    const oldResult = await pool.query(
      'SELECT * FROM salary_grades WHERE id = $1',
      [req.params.id]
    );

    if (oldResult.rows.length === 0) {
      return res.status(404).json({ error: 'Salary grade not found.' });
    }

    const oldValue = oldResult.rows[0].monthly_salary;

    // Update salary grade
    const result = await pool.query(
      `UPDATE salary_grades 
       SET monthly_salary = $2,
           updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [req.params.id, salaryValidation.value]
    );

    // Invalidate cache after update
    invalidateSalaryGradesCache();

    // Log to audit trail with old/new values
    try {
      await pool.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
        [
          req.user.emp_id,
          'UPDATE_SALARY_GRADE',
          'salary_grade',
          req.params.id,
          JSON.stringify({ monthly_salary: parseFloat(oldValue) }),
          JSON.stringify({ monthly_salary: salaryValidation.value }),
          req.user.emp_id
        ]
      );
    } catch (auditErr) {
      console.error('Audit trail error:', auditErr);
      // Don't fail the request if audit logging fails
    }

    res.json(result.rows[0]);
  } catch (err) {
    console.error('PUT /salary-grades/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// DELETE /api/salary-grades/:id - Delete salary grade (HR Admin only)
router.delete('/:id', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    // Check if salary grade is referenced by positions
    const posCheck = await pool.query(
      'SELECT COUNT(*) as count, array_agg(title) as position_titles FROM positions WHERE salary_grade_id = $1',
      [req.params.id]
    );

    if (parseInt(posCheck.rows[0].count) > 0) {
      const positionTitles = posCheck.rows[0].position_titles.slice(0, 3).join(', ');
      const remaining = parseInt(posCheck.rows[0].count) - 3;
      const titlesList = remaining > 0 ? `${positionTitles}, and ${remaining} more` : positionTitles;
      
      return res.status(400).json({ 
        error: `Cannot delete this salary grade because ${posCheck.rows[0].count} position(s) are currently assigned to it: ${titlesList}. To delete this salary grade, please first reassign these positions to a different salary grade or delete the positions.` 
      });
    }

    // Get salary grade details for audit log
    const gradeResult = await pool.query(
      'SELECT grade, step, monthly_salary FROM salary_grades WHERE id = $1',
      [req.params.id]
    );

    if (gradeResult.rows.length === 0) {
      return res.status(404).json({ error: 'Salary grade not found.' });
    }

    const gradeDetails = gradeResult.rows[0];

    // Delete salary grade
    await pool.query(
      'DELETE FROM salary_grades WHERE id = $1',
      [req.params.id]
    );

    // Invalidate cache after deletion
    invalidateSalaryGradesCache();

    // Log to audit trail
    try {
      await pool.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
        [
          req.user.emp_id,
          'DELETE_SALARY_GRADE',
          'salary_grade',
          req.params.id,
          JSON.stringify({ 
            grade: gradeDetails.grade, 
            step: gradeDetails.step, 
            monthly_salary: parseFloat(gradeDetails.monthly_salary) 
          }),
          null,
          req.user.emp_id
        ]
      );
    } catch (auditErr) {
      console.error('Audit trail error:', auditErr);
    }

    res.json({ message: 'Salary grade deleted successfully.' });
  } catch (err) {
    console.error('DELETE /salary-grades/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/salary-grades/import - Import CSV (HR Admin only)
router.post('/import', authenticate, requireRole('Super Administrator', 'HR Administrator'), upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded.' });
  }

  try {
    // Parse CSV
    const csvContent = req.file.buffer.toString('utf-8');
    const records = parse(csvContent, {
      columns: true,
      skip_empty_lines: true,
      trim: true
    });

    // Validate all rows before applying changes
    const errors = [];
    const validRecords = [];

    for (let i = 0; i < records.length; i++) {
      const record = records[i];
      const rowNum = i + 2; // +2 for header row and 0-index

      // Validate required columns
      if (!record.grade || !record.step || !record.monthly_salary) {
        errors.push(`Row ${rowNum}: Missing required columns (grade, step, monthly_salary)`);
        continue;
      }

      const grade = parseInt(record.grade);
      const step = parseInt(record.step);
      const monthly_salary = parseFloat(record.monthly_salary);

      // Validate grade
      const gradeValidation = validateGrade(grade);
      if (!gradeValidation.valid) {
        errors.push(`Row ${rowNum}: ${gradeValidation.error} (found: ${record.grade})`);
        continue;
      }

      // Validate step
      const stepValidation = validateStep(step, gradeValidation.value);
      if (!stepValidation.valid) {
        errors.push(`Row ${rowNum}: ${stepValidation.error} (found: ${record.step})`);
        continue;
      }

      // Validate monthly_salary
      const salaryValidation = validateMonthlySalary(monthly_salary);
      if (!salaryValidation.valid) {
        errors.push(`Row ${rowNum}: ${salaryValidation.error} (found: ${record.monthly_salary})`);
        continue;
      }

      validRecords.push({ 
        grade: gradeValidation.value, 
        step: stepValidation.value, 
        monthly_salary: salaryValidation.value 
      });
    }

    // If there are validation errors, reject the entire import
    if (errors.length > 0) {
      return res.status(400).json({ 
        error: 'Import validation failed',
        errors: errors
      });
    }

    // Apply changes in a transaction
    const client = await pool.connect();
    let imported = 0;
    let updated = 0;

    try {
      await client.query('BEGIN');

      for (const record of validRecords) {
        const result = await client.query(
          `INSERT INTO salary_grades (grade, step, monthly_salary, effective_date)
           VALUES ($1, $2, $3, CURRENT_DATE)
           ON CONFLICT (grade, step) 
           DO UPDATE SET 
             monthly_salary = EXCLUDED.monthly_salary,
             effective_date = EXCLUDED.effective_date,
             updated_at = NOW()
           RETURNING (xmax = 0) AS inserted`,
          [record.grade, record.step, record.monthly_salary]
        );

        if (result.rows[0].inserted) {
          imported++;
        } else {
          updated++;
        }
      }

      // Log import to audit trail
      try {
        await client.query(
          `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, old_value, new_value, performed_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
          [
            req.user.emp_id,
            'IMPORT_SALARY_GRADES',
            'salary_grade',
            null,
            null,
            JSON.stringify({ imported, updated, total: validRecords.length }),
            req.user.emp_id
          ]
        );
      } catch (auditErr) {
        console.error('Audit trail error:', auditErr);
        // Don't fail the request if audit logging fails
      }

      await client.query('COMMIT');

      // Invalidate cache after successful import
      invalidateSalaryGradesCache();

      res.json({
        success: true,
        imported,
        updated,
        errors: []
      });
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  } catch (err) {
    console.error('POST /salary-grades/import error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

module.exports = router;
