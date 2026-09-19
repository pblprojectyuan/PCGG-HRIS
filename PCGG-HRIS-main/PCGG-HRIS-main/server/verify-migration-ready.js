/**
 * Migration Readiness Verification Script
 * 
 * Checks if the system is ready for salary grade migration.
 * Run this before starting the migration process.
 * 
 * Usage: node server/verify-migration-ready.js
 */

const pool = require('./db');

const colors = {
  reset: '\x1b[0m',
  green: '\x1b[32m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m'
};

function printSuccess(message) {
  console.log(`${colors.green}✓ ${message}${colors.reset}`);
}

function printError(message) {
  console.log(`${colors.red}✗ ${message}${colors.reset}`);
}

function printWarning(message) {
  console.log(`${colors.yellow}⚠ ${message}${colors.reset}`);
}

function printInfo(message) {
  console.log(`${colors.cyan}${message}${colors.reset}`);
}

async function verifyMigrationReadiness() {
  console.log('\n========================================');
  console.log('MIGRATION READINESS VERIFICATION');
  console.log('========================================\n');

  let allChecksPass = true;

  try {
    // Check 1: Database connection
    printInfo('Checking database connection...');
    try {
      await pool.query('SELECT 1');
      printSuccess('Database connection successful');
    } catch (err) {
      printError('Database connection failed');
      console.error('  Error:', err.message);
      allChecksPass = false;
    }

    // Check 2: Salary grades table exists
    printInfo('\nChecking salary_grades table...');
    try {
      const result = await pool.query('SELECT COUNT(*) FROM salary_grades');
      const count = parseInt(result.rows[0].count);
      
      if (count === 258) {
        printSuccess(`Salary grades table exists with ${count} records`);
      } else if (count > 0) {
        printWarning(`Salary grades table exists but has ${count} records (expected 258)`);
        printInfo('  Run: psql -U postgres -d pcgg_hris -f server/migrations/add-salary-grade-system.sql');
        allChecksPass = false;
      } else {
        printError('Salary grades table is empty');
        printInfo('  Run: psql -U postgres -d pcgg_hris -f server/migrations/add-salary-grade-system.sql');
        allChecksPass = false;
      }
    } catch (err) {
      printError('Salary grades table does not exist');
      printInfo('  Run: psql -U postgres -d pcgg_hris -f server/migrations/add-salary-grade-system.sql');
      allChecksPass = false;
    }

    // Check 3: Positions table exists
    printInfo('\nChecking positions table...');
    try {
      await pool.query('SELECT 1 FROM positions LIMIT 1');
      printSuccess('Positions table exists');
    } catch (err) {
      printError('Positions table does not exist');
      printInfo('  Run: psql -U postgres -d pcgg_hris -f server/migrations/add-salary-grade-system.sql');
      allChecksPass = false;
    }

    // Check 4: Migration log table exists
    printInfo('\nChecking migration_log table...');
    try {
      await pool.query('SELECT 1 FROM migration_log LIMIT 1');
      printSuccess('Migration log table exists');
    } catch (err) {
      printError('Migration log table does not exist');
      printInfo('  Run: psql -U postgres -d pcgg_hris -f server/migrations/add-salary-grade-system.sql');
      allChecksPass = false;
    }

    // Check 5: Employees table has legacy salary column
    printInfo('\nChecking employees table structure...');
    try {
      const result = await pool.query(`
        SELECT column_name 
        FROM information_schema.columns 
        WHERE table_name = 'employees' 
          AND column_name IN ('salary', 'position_id', 'salary_grade_id', 'step')
      `);
      
      const columns = result.rows.map(r => r.column_name);
      
      if (columns.includes('salary')) {
        printSuccess('Legacy salary column exists (ready for migration)');
      } else {
        printWarning('Legacy salary column does not exist (already migrated?)');
      }
      
      if (columns.includes('position_id') && columns.includes('salary_grade_id') && columns.includes('step')) {
        printSuccess('Salary grade columns exist (position_id, salary_grade_id, step)');
      } else {
        printError('Salary grade columns missing');
        printInfo('  Run: psql -U postgres -d pcgg_hris -f server/migrations/add-salary-grade-system.sql');
        allChecksPass = false;
      }
    } catch (err) {
      printError('Could not check employees table structure');
      console.error('  Error:', err.message);
      allChecksPass = false;
    }

    // Check 6: Count employees
    printInfo('\nChecking employee data...');
    try {
      const result = await pool.query('SELECT COUNT(*) FROM employees');
      const count = parseInt(result.rows[0].count);
      
      if (count > 0) {
        printSuccess(`Found ${count} employees in database`);
        
        // Check how many are already migrated
        const migratedResult = await pool.query(`
          SELECT COUNT(*) FROM employees 
          WHERE position_id IS NOT NULL 
            AND salary_grade_id IS NOT NULL
        `);
        const migratedCount = parseInt(migratedResult.rows[0].count);
        
        if (migratedCount === count) {
          printWarning(`All ${count} employees already migrated to salary grade system`);
        } else if (migratedCount > 0) {
          printWarning(`${migratedCount} of ${count} employees already migrated`);
          printInfo(`  ${count - migratedCount} employees still need migration`);
        } else {
          printSuccess(`${count} employees ready for migration`);
        }
      } else {
        printWarning('No employees found in database');
        printInfo('  Database will be seeded with dummy data after migration');
      }
    } catch (err) {
      printError('Could not check employee data');
      console.error('  Error:', err.message);
      allChecksPass = false;
    }

    // Check 7: Node.js dependencies
    printInfo('\nChecking Node.js dependencies...');
    try {
      require('bcrypt');
      printSuccess('bcrypt package installed');
    } catch (err) {
      printError('bcrypt package not installed');
      printInfo('  Run: npm install');
      allChecksPass = false;
    }

    // Final summary
    console.log('\n========================================');
    if (allChecksPass) {
      printSuccess('SYSTEM READY FOR MIGRATION');
      console.log('\nNext steps:');
      console.log('  1. Create database backup:');
      console.log('     pg_dump -U postgres pcgg_hris > backup.sql');
      console.log('  2. Run migration script:');
      console.log('     Windows: .\\server\\migrate-to-salary-grade-system.ps1');
      console.log('     Linux/Mac: bash server/migrate-to-salary-grade-system.sh');
    } else {
      printError('SYSTEM NOT READY FOR MIGRATION');
      console.log('\nPlease fix the issues above before proceeding.');
    }
    console.log('========================================\n');

  } catch (err) {
    printError('Verification failed');
    console.error('Error:', err.message);
    console.error(err.stack);
  } finally {
    await pool.end();
  }
}

verifyMigrationReadiness();
