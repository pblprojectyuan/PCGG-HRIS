/**
 * Migration Routes
 * 
 * Manages salary grade system migration, status, rollback, and logging
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
// GET /api/migration/status - Check migration status
router.get('/status', authenticate, requireRole('Super Administrator'), async (req, res) => {
  try {
    // Check if positions table has records (indicates migration has been run)
    const positionsResult = await pool.query(
      'SELECT COUNT(*) as count FROM positions'
    );
    
    const positionCount = parseInt(positionsResult.rows[0].count);
    const isMigrated = positionCount > 0;
    
    // Get migration date from migration_log if available
    let migrationDate = null;
    if (isMigrated) {
      const logResult = await pool.query(
        'SELECT MIN(migration_date) as migration_date FROM migration_log'
      );
      if (logResult.rows.length > 0 && logResult.rows[0].migration_date) {
        migrationDate = logResult.rows[0].migration_date;
      }
    }
    
    // Get employee count
    const employeeResult = await pool.query(
      'SELECT COUNT(*) as count FROM employees WHERE position_id IS NOT NULL'
    );
    const employeeCount = parseInt(employeeResult.rows[0].count);
    
    res.json({
      isMigrated,
      migrationDate,
      employeeCount,
      positionCount
    });
  } catch (err) {
    console.error('GET /migration/status error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/migration/log - Get migration log entries
router.get('/log', authenticate, requireRole('Super Administrator'), async (req, res) => {
  try {
    const { emp_id, limit } = req.query;
    
    let query = `
      SELECT ml.*, 
             e.first_name, e.last_name
      FROM migration_log ml
      LEFT JOIN employees e ON ml.emp_id = e.emp_id
      WHERE 1=1
    `;
    
    const params = [];
    let paramIndex = 1;
    
    // Filter by emp_id if provided
    if (emp_id) {
      query += ` AND ml.emp_id = $${paramIndex}`;
      params.push(emp_id);
      paramIndex++;
    }
    
    query += ` ORDER BY ml.migration_date DESC`;
    
    // Apply limit if provided
    if (limit) {
      query += ` LIMIT $${paramIndex}`;
      params.push(parseInt(limit));
    }
    
    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error('GET /migration/log error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/migration/salary-grades - Execute salary grade migration (Super Admin only)
router.post('/salary-grades', authenticate, requireRole('Super Administrator'), async (req, res) => {
  const { dryRun = false } = req.body;
  
  const client = await pool.connect();
  const log = [];
  const errors = [];
  let employeesMigrated = 0;
  let positionsCreated = 0;
  
  try {
    await client.query('BEGIN');
    
    log.push('Starting salary grade migration...');
    
    // Step 1: Check if salary_grades table exists and has data
    const salaryGradesCheck = await client.query(
      'SELECT COUNT(*) as count FROM salary_grades'
    );
    const salaryGradesCount = parseInt(salaryGradesCheck.rows[0].count);
    
    if (salaryGradesCount === 0) {
      errors.push('The salary grades table is empty. Please run the database migration SQL script first to populate the salary grade schedule before attempting to migrate employee data.');
      await client.query('ROLLBACK');
      return res.status(400).json({
        success: false,
        employeesMigrated: 0,
        positionsCreated: 0,
        errors,
        log
      });
    }
    
    log.push(`Found ${salaryGradesCount} salary grade records`);
    
    // Step 2: Check if positions already exist (migration already run)
    const existingPositionsCheck = await client.query(
      'SELECT COUNT(*) as count FROM positions'
    );
    const existingPositionsCount = parseInt(existingPositionsCheck.rows[0].count);
    
    if (existingPositionsCount > 0) {
      log.push(`Migration already run. Found ${existingPositionsCount} existing positions.`);
      
      // Check if employees are already migrated
      const migratedEmployeesCheck = await client.query(
        'SELECT COUNT(*) as count FROM employees WHERE position_id IS NOT NULL'
      );
      employeesMigrated = parseInt(migratedEmployeesCheck.rows[0].count);
      
      await client.query(dryRun ? 'ROLLBACK' : 'COMMIT');
      
      return res.json({
        success: true,
        employeesMigrated,
        positionsCreated: existingPositionsCount,
        errors: [],
        log: [...log, 'Migration already completed.']
      });
    }
    
    // Step 3: Create positions from unique employee position titles
    log.push('Creating positions from employee data...');
    
    const createPositionsResult = await client.query(`
      INSERT INTO positions (title, salary_grade_id, department, is_active)
      SELECT DISTINCT 
          e.position as title,
          sg.id as salary_grade_id,
          e.department,
          TRUE as is_active
      FROM employees e
      CROSS JOIN LATERAL (
          SELECT id, grade, step, monthly_salary,
                 ABS(monthly_salary - e.salary) as diff
          FROM salary_grades
          ORDER BY diff ASC
          LIMIT 1
      ) sg
      WHERE e.position IS NOT NULL 
        AND e.position != ''
        AND e.salary IS NOT NULL
      ON CONFLICT (title) DO NOTHING
      RETURNING id
    `);
    
    positionsCreated = createPositionsResult.rowCount;
    log.push(`Created ${positionsCreated} positions`);
    
    // Step 4: Assign employees to positions and salary grades
    log.push('Assigning employees to positions...');
    
    const assignEmployeesResult = await client.query(`
      UPDATE employees e
      SET 
          position_id = p.id,
          salary_grade_id = p.salary_grade_id,
          step = COALESCE(
              (SELECT step 
               FROM salary_grades 
               WHERE id = p.salary_grade_id 
                 AND monthly_salary <= e.salary 
               ORDER BY monthly_salary DESC 
               LIMIT 1),
              1
          )
      FROM positions p
      WHERE e.position = p.title
        AND e.position IS NOT NULL
        AND e.position != ''
        AND e.salary IS NOT NULL
    `);
    
    employeesMigrated = assignEmployeesResult.rowCount;
    log.push(`Assigned ${employeesMigrated} employees to positions`);
    
    // Step 5: Log migrations
    log.push('Creating migration log entries...');
    
    const logResult = await client.query(`
      INSERT INTO migration_log (
          emp_id, 
          original_salary, 
          assigned_grade, 
          assigned_step, 
          new_salary, 
          salary_difference, 
          position_title, 
          migration_status, 
          notes
      )
      SELECT 
          e.emp_id,
          e.salary as original_salary,
          sg.grade as assigned_grade,
          e.step as assigned_step,
          sg.monthly_salary as new_salary,
          (sg.monthly_salary - e.salary) as salary_difference,
          p.title as position_title,
          CASE 
              WHEN ABS(sg.monthly_salary - e.salary) < 100 THEN 'Success'
              WHEN ABS(sg.monthly_salary - e.salary) < 1000 THEN 'Warning'
              ELSE 'Error'
          END as migration_status,
          CASE 
              WHEN ABS(sg.monthly_salary - e.salary) >= 100 THEN 
                  'Salary difference: ₱' || ABS(sg.monthly_salary - e.salary)::TEXT || 
                  ' (' || 
                  CASE 
                      WHEN (sg.monthly_salary - e.salary) > 0 THEN 'increase'
                      ELSE 'decrease'
                  END || 
                  ')'
              ELSE NULL
          END as notes
      FROM employees e
      JOIN positions p ON e.position_id = p.id
      JOIN salary_grades sg ON e.salary_grade_id = sg.id
      WHERE e.position_id IS NOT NULL 
        AND e.salary_grade_id IS NOT NULL
        AND e.salary IS NOT NULL
    `);
    
    log.push(`Created ${logResult.rowCount} migration log entries`);
    
    // Step 6: Update promotion_requirements table
    log.push('Updating promotion requirements...');
    
    const updatePromoResult = await client.query(`
      UPDATE promotion_requirements pr
      SET 
          from_position_id = (SELECT id FROM positions WHERE title = pr.from_position LIMIT 1),
          to_position_id = (SELECT id FROM positions WHERE title = pr.target_position LIMIT 1)
      WHERE pr.from_position IS NOT NULL 
        AND pr.target_position IS NOT NULL
    `);
    
    log.push(`Updated ${updatePromoResult.rowCount} promotion requirements`);
    
    // Log to audit trail
    try {
      await client.query(
        `INSERT INTO audit_logs (log_id, emp_id, action, target, timestamp)
         VALUES ($1, $2, $3, $4, NOW())`,
        [
          `MIGRATION_${dryRun ? 'DRYRUN' : 'EXECUTE'}_${Date.now()}`,
          req.user.emp_id,
          dryRun ? 'MIGRATION_DRY_RUN' : 'MIGRATION_EXECUTE',
          `Salary grade migration: ${positionsCreated} positions, ${employeesMigrated} employees`
        ]
      );
    } catch (auditErr) {
      console.error('Audit log error:', auditErr);
    }
    
    if (dryRun) {
      log.push('DRY RUN: Rolling back changes (preview only)');
      await client.query('ROLLBACK');
    } else {
      log.push('Committing changes to database');
      await client.query('COMMIT');
    }
    
    res.json({
      success: true,
      employeesMigrated,
      positionsCreated,
      errors,
      log
    });
    
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('POST /migration/salary-grades error:', err);
    errors.push(err.message);
    
    res.status(500).json({
      success: false,
      employeesMigrated,
      positionsCreated,
      errors,
      log
    });
  } finally {
    client.release();
  }
});

// POST /api/migration/rollback - Rollback migration (Super Admin only)
router.post('/rollback', authenticate, requireRole('Super Administrator'), async (req, res) => {
  const client = await pool.connect();
  let restoredCount = 0;
  
  try {
    await client.query('BEGIN');
    
    // Step 1: Clear employee position assignments
    const clearResult = await client.query(`
      UPDATE employees
      SET 
          position_id = NULL,
          salary_grade_id = NULL,
          step = NULL
      WHERE position_id IS NOT NULL
      RETURNING emp_id
    `);
    
    restoredCount = clearResult.rowCount;
    
    // Step 2: Clear promotion_requirements position references
    await client.query(`
      UPDATE promotion_requirements
      SET 
          from_position_id = NULL,
          to_position_id = NULL
      WHERE from_position_id IS NOT NULL OR to_position_id IS NOT NULL
    `);
    
    // Step 3: Delete migration log entries
    await client.query('DELETE FROM migration_log');
    
    // Step 4: Delete positions (this will cascade if needed)
    await client.query('DELETE FROM positions');
    
    // Note: We do NOT delete salary_grades table as it contains the government schedule
    
    // Log to audit trail
    try {
      await client.query(
        `INSERT INTO audit_logs (log_id, emp_id, action, target, timestamp)
         VALUES ($1, $2, $3, $4, NOW())`,
        [
          `MIGRATION_ROLLBACK_${Date.now()}`,
          req.user.emp_id,
          'MIGRATION_ROLLBACK',
          `Rolled back salary grade migration: ${restoredCount} employees restored`
        ]
      );
    } catch (auditErr) {
      console.error('Audit log error:', auditErr);
    }
    
    await client.query('COMMIT');
    
    res.json({
      success: true,
      restoredCount
    });
    
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('POST /migration/rollback error:', err);
    res.status(500).json({
      success: false,
      restoredCount: 0,
      error: err.message
    });
  } finally {
    client.release();
  }
});

module.exports = router;
