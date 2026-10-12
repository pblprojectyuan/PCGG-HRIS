/**
 * Generate Rollback Report (Task 23.3)
 * 
 * This script generates a comprehensive rollback report showing:
 * 1. Current database state (employees, positions, salary grades)
 * 2. What would be restored (employee salary values)
 * 3. What would be removed (tables, columns, records)
 * 4. Impact analysis (affected employees, positions, promotion tracks)
 * 5. Optional: Execute rollback and log to audit trail
 * 6. Post-rollback verification report
 * 
 * Requirements: 19.8
 * 
 * Usage:
 *   node server/utils/generate-rollback-report.js [--execute] [--output=filename.md]
 * 
 * Options:
 *   --execute    Actually perform the rollback (default: preview only)
 *   --output     Save report to file (default: console only)
 */

const pool = require('../db');
const fs = require('fs');
const path = require('path');

// Parse command line arguments
const args = process.argv.slice(2);
const executeRollback = args.includes('--execute');
const outputArg = args.find(arg => arg.startsWith('--output='));
const outputFile = outputArg ? outputArg.split('=')[1] : null;

async function generateRollbackReport() {
  console.log('========================================');
  console.log('SALARY GRADE SYSTEM ROLLBACK REPORT');
  console.log('========================================\n');
  console.log(`Generated: ${new Date().toISOString()}`);
  console.log(`Mode: ${executeRollback ? 'EXECUTE ROLLBACK' : 'PREVIEW ONLY'}\n`);

  const report = {
    timestamp: new Date().toISOString(),
    mode: executeRollback ? 'execute' : 'preview',
    sections: []
  };

  try {
    // ============================================
    // SECTION 1: VERIFY MIGRATION EXISTS
    // ============================================
    console.log('========================================');
    console.log('SECTION 1: MIGRATION STATUS');
    console.log('========================================\n');

    const migrationStatus = await checkMigrationStatus();
    report.sections.push({
      title: 'Migration Status',
      data: migrationStatus
    });

    if (!migrationStatus.isMigrated) {
      console.log('❌ ERROR: Salary grade system is not currently migrated.');
      console.log('   No rollback is needed.\n');
      
      if (outputFile) {
        saveReport(report, outputFile);
      }
      
      await pool.end();
      return;
    }

    console.log('✅ Salary grade system is currently migrated');
    console.log(`   - salary_grades table: ${migrationStatus.salaryGradesExists ? 'EXISTS' : 'NOT FOUND'}`);
    console.log(`   - positions table: ${migrationStatus.positionsExists ? 'EXISTS' : 'NOT FOUND'}`);
    console.log(`   - migration_log table: ${migrationStatus.migrationLogExists ? 'EXISTS' : 'NOT FOUND'}`);
    console.log('');

    // ============================================
    // SECTION 2: CURRENT DATABASE STATE
    // ============================================
    console.log('========================================');
    console.log('SECTION 2: CURRENT DATABASE STATE');
    console.log('========================================\n');

    const currentState = await captureCurrentState();
    report.sections.push({
      title: 'Current Database State',
      data: currentState
    });

    console.log('Employee Statistics:');
    console.log(`  - Total employees: ${currentState.employeeCount}`);
    console.log(`  - Employees with salary: ${currentState.employeesWithSalary}`);
    console.log(`  - Employees with positions: ${currentState.employeesWithPositions}`);
    console.log(`  - Employees with salary grades: ${currentState.employeesWithSalaryGrades}`);
    console.log('');

    console.log('Salary Grade System Data:');
    console.log(`  - Total salary grades: ${currentState.salaryGradeCount}`);
    console.log(`  - Total positions: ${currentState.positionCount}`);
    console.log(`  - Active positions: ${currentState.activePositionCount}`);
    console.log(`  - Migration log entries: ${currentState.migrationLogCount}`);
    console.log('');

    console.log('Promotion Tracks:');
    console.log(`  - Total promotion requirements: ${currentState.promotionRequirementCount}`);
    console.log(`  - Requirements with position refs: ${currentState.promotionReqsWithPositionRefs}`);
    console.log('');

    // ============================================
    // SECTION 3: WHAT WILL BE RESTORED
    // ============================================
    console.log('========================================');
    console.log('SECTION 3: DATA TO BE RESTORED');
    console.log('========================================\n');

    const restorationData = await analyzeRestorationData();
    report.sections.push({
      title: 'Data to be Restored',
      data: restorationData
    });

    console.log('Employee Salary Restoration:');
    console.log(`  - Employees with migration log: ${restorationData.employeesWithMigrationLog}`);
    console.log(`  - Employees with original salary: ${restorationData.employeesWithOriginalSalary}`);
    console.log(`  - Employees needing restoration: ${restorationData.employeesNeedingRestoration}`);
    console.log('');

    if (restorationData.salaryChanges.length > 0) {
      console.log('Sample Salary Changes (first 10):');
      restorationData.salaryChanges.slice(0, 10).forEach(change => {
        const diff = change.current_salary - change.original_salary;
        const diffStr = diff >= 0 ? `+${diff.toFixed(2)}` : diff.toFixed(2);
        console.log(`  - ${change.emp_id}: ₱${change.current_salary.toFixed(2)} → ₱${change.original_salary.toFixed(2)} (${diffStr})`);
      });
      if (restorationData.salaryChanges.length > 10) {
        console.log(`  ... and ${restorationData.salaryChanges.length - 10} more`);
      }
      console.log('');
    }

    // ============================================
    // SECTION 4: WHAT WILL BE REMOVED
    // ============================================
    console.log('========================================');
    console.log('SECTION 4: DATA TO BE REMOVED');
    console.log('========================================\n');

    const removalData = await analyzeRemovalData();
    report.sections.push({
      title: 'Data to be Removed',
      data: removalData
    });

    console.log('Tables to be Dropped:');
    console.log(`  - salary_grades (${removalData.salaryGradeCount} records)`);
    console.log(`  - positions (${removalData.positionCount} records)`);
    console.log(`  - migration_log (${removalData.migrationLogCount} records)`);
    console.log('');

    console.log('Columns to be Dropped:');
    console.log('  From employees table:');
    console.log(`    - position_id (${removalData.employeesWithPositionId} employees affected)`);
    console.log(`    - salary_grade_id (${removalData.employeesWithSalaryGradeId} employees affected)`);
    console.log(`    - step (${removalData.employeesWithStep} employees affected)`);
    console.log('  From promotion_requirements table:');
    console.log(`    - from_position_id (${removalData.promotionReqsWithFromPositionId} requirements affected)`);
    console.log(`    - to_position_id (${removalData.promotionReqsWithToPositionId} requirements affected)`);
    console.log('');

    console.log('Indexes to be Dropped:');
    removalData.indexes.forEach(idx => {
      console.log(`  - ${idx.indexname} on ${idx.tablename}`);
    });
    console.log('');

    // ============================================
    // SECTION 5: POSITION DETAILS
    // ============================================
    console.log('========================================');
    console.log('SECTION 5: POSITIONS TO BE REMOVED');
    console.log('========================================\n');

    const positionDetails = await getPositionDetails();
    report.sections.push({
      title: 'Positions to be Removed',
      data: positionDetails
    });

    console.log(`Total Positions: ${positionDetails.positions.length}\n`);

    if (positionDetails.positions.length > 0) {
      console.log('Position Summary (sorted by employee count):');
      console.log('');
      console.log('Position Title                          | SG | Employees | Department');
      console.log('----------------------------------------|----|-----------|-----------------');
      
      positionDetails.positions
        .sort((a, b) => b.employee_count - a.employee_count)
        .forEach(pos => {
          const title = pos.title.padEnd(40).substring(0, 40);
          const sg = `${pos.grade}`.padStart(2);
          const empCount = `${pos.employee_count}`.padStart(9);
          const dept = (pos.department || 'N/A').padEnd(17).substring(0, 17);
          console.log(`${title}| ${sg} | ${empCount} | ${dept}`);
        });
      console.log('');
    }

    // ============================================
    // SECTION 6: IMPACT ANALYSIS
    // ============================================
    console.log('========================================');
    console.log('SECTION 6: ROLLBACK IMPACT ANALYSIS');
    console.log('========================================\n');

    const impactAnalysis = {
      employeesAffected: currentState.employeesWithPositions,
      positionsRemoved: currentState.positionCount,
      salaryGradesRemoved: currentState.salaryGradeCount,
      promotionTracksAffected: currentState.promotionReqsWithPositionRefs,
      dataLossRisk: restorationData.employeesNeedingRestoration > 0 ? 'LOW' : 'NONE',
      reversibility: 'REVERSIBLE (can re-run migration)'
    };

    report.sections.push({
      title: 'Impact Analysis',
      data: impactAnalysis
    });

    console.log('Impact Summary:');
    console.log(`  - Employees affected: ${impactAnalysis.employeesAffected}`);
    console.log(`  - Positions removed: ${impactAnalysis.positionsRemoved}`);
    console.log(`  - Salary grades removed: ${impactAnalysis.salaryGradesRemoved}`);
    console.log(`  - Promotion tracks affected: ${impactAnalysis.promotionTracksAffected}`);
    console.log(`  - Data loss risk: ${impactAnalysis.dataLossRisk}`);
    console.log(`  - Reversibility: ${impactAnalysis.reversibility}`);
    console.log('');

    console.log('⚠️  IMPORTANT NOTES:');
    console.log('  - All employee salary data will be preserved');
    console.log('  - Original salary values will be restored from migration_log');
    console.log('  - Position assignments will be removed');
    console.log('  - Salary grade system can be re-migrated later if needed');
    console.log('  - Payroll system will fall back to legacy salary column');
    console.log('');

    // ============================================
    // SECTION 7: EXECUTE ROLLBACK (IF REQUESTED)
    // ============================================
    if (executeRollback) {
      console.log('========================================');
      console.log('SECTION 7: EXECUTING ROLLBACK');
      console.log('========================================\n');

      console.log('⚠️  EXECUTING ROLLBACK - THIS WILL MODIFY THE DATABASE\n');

      const rollbackResult = await executeRollbackScript();
      report.sections.push({
        title: 'Rollback Execution',
        data: rollbackResult
      });

      if (rollbackResult.success) {
        console.log('✅ Rollback executed successfully\n');
        console.log('Rollback Actions:');
        rollbackResult.actions.forEach(action => {
          console.log(`  ✅ ${action}`);
        });
        console.log('');

        // Log to audit trail
        await logRollbackToAuditTrail(currentState, rollbackResult);
        console.log('✅ Rollback action logged to audit trail\n');

        // ============================================
        // SECTION 8: POST-ROLLBACK VERIFICATION
        // ============================================
        console.log('========================================');
        console.log('SECTION 8: POST-ROLLBACK VERIFICATION');
        console.log('========================================\n');

        const postRollbackState = await verifyPostRollback();
        report.sections.push({
          title: 'Post-Rollback Verification',
          data: postRollbackState
        });

        console.log('Verification Results:');
        console.log(`  - Tables dropped: ${postRollbackState.tablesDropped ? '✅ YES' : '❌ NO'}`);
        console.log(`  - Columns dropped: ${postRollbackState.columnsDropped ? '✅ YES' : '❌ NO'}`);
        console.log(`  - Employee count: ${postRollbackState.employeeCount} (unchanged: ${postRollbackState.employeeCount === currentState.employeeCount ? '✅' : '❌'})`);
        console.log(`  - Employees with salary: ${postRollbackState.employeesWithSalary} (unchanged: ${postRollbackState.employeesWithSalary === currentState.employeesWithSalary ? '✅' : '❌'})`);
        console.log('');

        if (postRollbackState.tablesDropped && postRollbackState.columnsDropped) {
          console.log('✅ ROLLBACK COMPLETED SUCCESSFULLY');
          console.log('   Database restored to pre-migration state\n');
        } else {
          console.log('❌ ROLLBACK INCOMPLETE');
          console.log('   Some tables or columns were not dropped\n');
        }
      } else {
        console.log('❌ Rollback failed\n');
        console.log('Error:', rollbackResult.error);
        console.log('');
      }
    } else {
      console.log('========================================');
      console.log('PREVIEW MODE - NO CHANGES MADE');
      console.log('========================================\n');
      console.log('This was a preview only. No changes were made to the database.');
      console.log('To execute the rollback, run:');
      console.log('  node server/utils/generate-rollback-report.js --execute\n');
    }

    // ============================================
    // SAVE REPORT TO FILE
    // ============================================
    if (outputFile) {
      saveReport(report, outputFile);
      console.log(`\n📄 Report saved to: ${outputFile}\n`);
    }

  } catch (error) {
    console.error('ERROR generating rollback report:', error.message);
    console.error(error.stack);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

/**
 * Check if migration has been applied
 */
async function checkMigrationStatus() {
  const result = await pool.query(`
    SELECT 
      EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'salary_grades') as salary_grades_exists,
      EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'positions') as positions_exists,
      EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'migration_log') as migration_log_exists
  `);

  const row = result.rows[0];
  return {
    salaryGradesExists: row.salary_grades_exists,
    positionsExists: row.positions_exists,
    migrationLogExists: row.migration_log_exists,
    isMigrated: row.salary_grades_exists || row.positions_exists || row.migration_log_exists
  };
}

/**
 * Capture current database state
 */
async function captureCurrentState() {
  const state = {};

  // Employee counts
  const employeeCountResult = await pool.query('SELECT COUNT(*) as count FROM employees');
  state.employeeCount = parseInt(employeeCountResult.rows[0].count);

  const employeesWithSalaryResult = await pool.query('SELECT COUNT(*) as count FROM employees WHERE salary IS NOT NULL');
  state.employeesWithSalary = parseInt(employeesWithSalaryResult.rows[0].count);

  // Check if columns exist
  const columnsResult = await pool.query(`
    SELECT 
      EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'employees' AND column_name = 'position_id') as position_id_exists,
      EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'employees' AND column_name = 'salary_grade_id') as salary_grade_id_exists
  `);

  if (columnsResult.rows[0].position_id_exists) {
    const employeesWithPositionsResult = await pool.query('SELECT COUNT(*) as count FROM employees WHERE position_id IS NOT NULL');
    state.employeesWithPositions = parseInt(employeesWithPositionsResult.rows[0].count);
  } else {
    state.employeesWithPositions = 0;
  }

  if (columnsResult.rows[0].salary_grade_id_exists) {
    const employeesWithSalaryGradesResult = await pool.query('SELECT COUNT(*) as count FROM employees WHERE salary_grade_id IS NOT NULL');
    state.employeesWithSalaryGrades = parseInt(employeesWithSalaryGradesResult.rows[0].count);
  } else {
    state.employeesWithSalaryGrades = 0;
  }

  // Salary grade system counts
  const salaryGradeCountResult = await pool.query('SELECT COUNT(*) as count FROM salary_grades');
  state.salaryGradeCount = parseInt(salaryGradeCountResult.rows[0].count);

  const positionCountResult = await pool.query('SELECT COUNT(*) as count FROM positions');
  state.positionCount = parseInt(positionCountResult.rows[0].count);

  const activePositionCountResult = await pool.query('SELECT COUNT(*) as count FROM positions WHERE is_active = TRUE');
  state.activePositionCount = parseInt(activePositionCountResult.rows[0].count);

  const migrationLogCountResult = await pool.query('SELECT COUNT(*) as count FROM migration_log');
  state.migrationLogCount = parseInt(migrationLogCountResult.rows[0].count);

  // Promotion requirements
  const promotionReqCountResult = await pool.query('SELECT COUNT(*) as count FROM promotion_requirements');
  state.promotionRequirementCount = parseInt(promotionReqCountResult.rows[0].count);

  const promotionReqColumnsResult = await pool.query(`
    SELECT 
      EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'promotion_requirements' AND column_name = 'from_position_id') as from_position_id_exists
  `);

  if (promotionReqColumnsResult.rows[0].from_position_id_exists) {
    const promotionReqsWithPositionRefsResult = await pool.query(`
      SELECT COUNT(*) as count 
      FROM promotion_requirements 
      WHERE from_position_id IS NOT NULL OR to_position_id IS NOT NULL
    `);
    state.promotionReqsWithPositionRefs = parseInt(promotionReqsWithPositionRefsResult.rows[0].count);
  } else {
    state.promotionReqsWithPositionRefs = 0;
  }

  return state;
}

/**
 * Analyze what data will be restored
 */
async function analyzeRestorationData() {
  const data = {};

  // Count employees with migration log
  const employeesWithMigrationLogResult = await pool.query('SELECT COUNT(*) as count FROM migration_log');
  data.employeesWithMigrationLog = parseInt(employeesWithMigrationLogResult.rows[0].count);

  const employeesWithOriginalSalaryResult = await pool.query('SELECT COUNT(*) as count FROM migration_log WHERE original_salary IS NOT NULL');
  data.employeesWithOriginalSalary = parseInt(employeesWithOriginalSalaryResult.rows[0].count);

  // Find employees whose salary differs from original
  const salaryChangesResult = await pool.query(`
    SELECT 
      e.emp_id,
      e.salary as current_salary,
      ml.original_salary,
      (e.salary - ml.original_salary) as difference
    FROM employees e
    JOIN migration_log ml ON e.emp_id = ml.emp_id
    WHERE ml.original_salary IS NOT NULL
      AND e.salary != ml.original_salary
    ORDER BY ABS(e.salary - ml.original_salary) DESC
  `);

  data.salaryChanges = salaryChangesResult.rows.map(row => ({
    emp_id: row.emp_id,
    current_salary: parseFloat(row.current_salary),
    original_salary: parseFloat(row.original_salary),
    difference: parseFloat(row.difference)
  }));

  data.employeesNeedingRestoration = data.salaryChanges.length;

  return data;
}

/**
 * Analyze what data will be removed
 */
async function analyzeRemovalData() {
  const data = {};

  // Count records in tables to be dropped
  const salaryGradeCountResult = await pool.query('SELECT COUNT(*) as count FROM salary_grades');
  data.salaryGradeCount = parseInt(salaryGradeCountResult.rows[0].count);

  const positionCountResult = await pool.query('SELECT COUNT(*) as count FROM positions');
  data.positionCount = parseInt(positionCountResult.rows[0].count);

  const migrationLogCountResult = await pool.query('SELECT COUNT(*) as count FROM migration_log');
  data.migrationLogCount = parseInt(migrationLogCountResult.rows[0].count);

  // Count employees with values in columns to be dropped
  const employeesWithPositionIdResult = await pool.query('SELECT COUNT(*) as count FROM employees WHERE position_id IS NOT NULL');
  data.employeesWithPositionId = parseInt(employeesWithPositionIdResult.rows[0].count);

  const employeesWithSalaryGradeIdResult = await pool.query('SELECT COUNT(*) as count FROM employees WHERE salary_grade_id IS NOT NULL');
  data.employeesWithSalaryGradeId = parseInt(employeesWithSalaryGradeIdResult.rows[0].count);

  const employeesWithStepResult = await pool.query('SELECT COUNT(*) as count FROM employees WHERE step IS NOT NULL');
  data.employeesWithStep = parseInt(employeesWithStepResult.rows[0].count);

  // Count promotion requirements with position references
  const promotionReqsWithFromPositionIdResult = await pool.query('SELECT COUNT(*) as count FROM promotion_requirements WHERE from_position_id IS NOT NULL');
  data.promotionReqsWithFromPositionId = parseInt(promotionReqsWithFromPositionIdResult.rows[0].count);

  const promotionReqsWithToPositionIdResult = await pool.query('SELECT COUNT(*) as count FROM promotion_requirements WHERE to_position_id IS NOT NULL');
  data.promotionReqsWithToPositionId = parseInt(promotionReqsWithToPositionIdResult.rows[0].count);

  // Get list of indexes to be dropped
  const indexesResult = await pool.query(`
    SELECT indexname, tablename
    FROM pg_indexes
    WHERE indexname IN (
      'idx_employees_position',
      'idx_employees_salary_grade',
      'idx_employees_step',
      'idx_promotion_req_from_pos',
      'idx_promotion_req_to_pos'
    )
    ORDER BY tablename, indexname
  `);
  data.indexes = indexesResult.rows;

  return data;
}

/**
 * Get detailed position information
 */
async function getPositionDetails() {
  const positionsResult = await pool.query(`
    SELECT 
      p.id,
      p.title,
      p.department,
      sg.grade,
      sg.step,
      sg.monthly_salary,
      p.is_active,
      COUNT(e.emp_id) as employee_count
    FROM positions p
    JOIN salary_grades sg ON p.salary_grade_id = sg.id
    LEFT JOIN employees e ON e.position_id = p.id
    GROUP BY p.id, p.title, p.department, sg.grade, sg.step, sg.monthly_salary, p.is_active
    ORDER BY p.title
  `);

  return {
    positions: positionsResult.rows.map(row => ({
      id: row.id,
      title: row.title,
      department: row.department,
      grade: row.grade,
      step: row.step,
      monthly_salary: parseFloat(row.monthly_salary),
      is_active: row.is_active,
      employee_count: parseInt(row.employee_count)
    }))
  };
}

/**
 * Execute the rollback script
 */
async function executeRollbackScript() {
  try {
    const rollbackPath = path.join(__dirname, '../migrations/rollback-salary-grade-system.sql');
    const { execFileSync } = require('child_process');
    const dbUrl = process.env.DATABASE_URL;
    if (!dbUrl) {
      throw new Error('DATABASE_URL environment variable is required.');
    }

    // execFileSync with an argument array — no shell interpolation, so a
    // malformed DATABASE_URL can't inject extra commands.
    const output = execFileSync('psql', [dbUrl, '-f', rollbackPath], {
      encoding: 'utf8',
      stdio: 'pipe'
    });

    return {
      success: true,
      output: output,
      actions: [
        'Restored original salaries from migration_log',
        'Cleared salary grade references in employees table',
        'Cleared position references in promotion_requirements table',
        'Dropped migration_log table',
        'Dropped positions table',
        'Dropped salary_grades table',
        'Dropped salary grade system indexes',
        'Dropped salary grade columns from employees table',
        'Dropped position reference columns from promotion_requirements table'
      ]
    };
  } catch (error) {
    return {
      success: false,
      error: error.message,
      output: error.stdout || error.stderr
    };
  }
}

/**
 * Log rollback action to audit trail
 */
async function logRollbackToAuditTrail(currentState, rollbackResult) {
  try {
    await pool.query(`
      INSERT INTO audit_trail (
        action,
        table_name,
        record_id,
        changes,
        user_id,
        timestamp
      ) VALUES (
        'ROLLBACK',
        'salary_grade_system',
        NULL,
        $1,
        'system',
        NOW()
      )
    `, [JSON.stringify({
      action: 'Salary Grade System Rollback',
      employeesAffected: currentState.employeesWithPositions,
      positionsRemoved: currentState.positionCount,
      salaryGradesRemoved: currentState.salaryGradeCount,
      promotionTracksAffected: currentState.promotionReqsWithPositionRefs,
      timestamp: new Date().toISOString(),
      success: rollbackResult.success
    })]);
  } catch (error) {
    console.error('Warning: Could not log to audit trail:', error.message);
  }
}

/**
 * Verify post-rollback state
 */
async function verifyPostRollback() {
  const verification = {};

  // Check if tables were dropped
  const tablesResult = await pool.query(`
    SELECT 
      EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'salary_grades') as salary_grades_exists,
      EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'positions') as positions_exists,
      EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'migration_log') as migration_log_exists
  `);

  verification.tablesDropped = !tablesResult.rows[0].salary_grades_exists && 
                                !tablesResult.rows[0].positions_exists && 
                                !tablesResult.rows[0].migration_log_exists;

  // Check if columns were dropped
  const columnsResult = await pool.query(`
    SELECT 
      EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'employees' AND column_name = 'position_id') as position_id_exists,
      EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'employees' AND column_name = 'salary_grade_id') as salary_grade_id_exists,
      EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'employees' AND column_name = 'step') as step_exists
  `);

  verification.columnsDropped = !columnsResult.rows[0].position_id_exists && 
                                 !columnsResult.rows[0].salary_grade_id_exists && 
                                 !columnsResult.rows[0].step_exists;

  // Check employee counts
  const employeeCountResult = await pool.query('SELECT COUNT(*) as count FROM employees');
  verification.employeeCount = parseInt(employeeCountResult.rows[0].count);

  const employeesWithSalaryResult = await pool.query('SELECT COUNT(*) as count FROM employees WHERE salary IS NOT NULL');
  verification.employeesWithSalary = parseInt(employeesWithSalaryResult.rows[0].count);

  return verification;
}

/**
 * Save report to markdown file
 */
function saveReport(report, filename) {
  const lines = [];
  
  lines.push('# Salary Grade System Rollback Report');
  lines.push('');
  lines.push(`**Generated**: ${report.timestamp}`);
  lines.push(`**Mode**: ${report.mode.toUpperCase()}`);
  lines.push('');

  report.sections.forEach(section => {
    lines.push(`## ${section.title}`);
    lines.push('');
    lines.push('```json');
    lines.push(JSON.stringify(section.data, null, 2));
    lines.push('```');
    lines.push('');
  });

  const outputPath = path.join(__dirname, '../migrations', filename);
  fs.writeFileSync(outputPath, lines.join('\n'), 'utf8');
}

// Run the report generator
generateRollbackReport();
