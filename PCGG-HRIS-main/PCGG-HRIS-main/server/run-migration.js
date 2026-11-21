/**
 * Run Database Migration for New Features
 * 
 * Executes the SQL migration file to add new tables
 * 
 * Run: node server/run-migration.js
 */
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const connectionString = process.env.DATABASE_URL;
const useSSL = process.env.DATABASE_SSL === 'true' || /[?&]sslmode=require/i.test(connectionString || '');
const sslConfig = useSSL
  ? {
      rejectUnauthorized: process.env.DATABASE_SSL_INSECURE !== 'true',
      ...(process.env.DATABASE_SSL_CA ? { ca: process.env.DATABASE_SSL_CA } : {}),
    }
  : false;
if (sslConfig && sslConfig.rejectUnauthorized === false) {
  console.warn('[DB] WARNING: DATABASE_SSL_INSECURE=true — TLS certificate verification is DISABLED.');
}
const pool = new Pool({ connectionString, ssl: sslConfig });

async function runMigration() {
  console.log('=== Running Database Migration ===\n');

  try {
    // Read the migration SQL file (defaults to add-new-features.sql)
    const fileArg = process.argv[2];
    const migrationFile = fileArg || 'add-new-features.sql';
    const migrationPath = path.join(__dirname, 'migrations', migrationFile);
    const sql = fs.readFileSync(migrationPath, 'utf-8');

    // Execute the migration
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
    if (fileArg) {
      console.log(`Migration completed: ${migrationFile}`);
      return;
    }

    console.log('✅ Migration completed successfully!\n');

    // Verify tables were created
    const result = await pool.query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public' 
      AND table_name IN (
        'tax_distributions',
        'tax_distribution_settings',
        'deduction_types',
        'employee_deductions',
        'earning_types',
        'employee_earnings',
        'payroll_schedules',
        'employee_documents',
        'document_access_log'
      )
      ORDER BY table_name
    `);

    console.log('New tables created:');
    result.rows.forEach(row => console.log(`  ✓ ${row.table_name}`));
    console.log(`\nTotal: ${result.rows.length} tables\n`);

    // Show record counts
    const counts = await pool.query(`
      SELECT 'tax_distributions' as table_name, COUNT(*) as count FROM tax_distributions
      UNION ALL
      SELECT 'tax_distribution_settings', COUNT(*) FROM tax_distribution_settings
      UNION ALL
      SELECT 'deduction_types', COUNT(*) FROM deduction_types
      UNION ALL
      SELECT 'employee_deductions', COUNT(*) FROM employee_deductions
      UNION ALL
      SELECT 'earning_types', COUNT(*) FROM earning_types
      UNION ALL
      SELECT 'employee_earnings', COUNT(*) FROM employee_earnings
      UNION ALL
      SELECT 'payroll_schedules', COUNT(*) FROM payroll_schedules
      UNION ALL
      SELECT 'employee_documents', COUNT(*) FROM employee_documents
      UNION ALL
      SELECT 'document_access_log', COUNT(*) FROM document_access_log
      ORDER BY table_name
    `);

    console.log('Initial record counts:');
    counts.rows.forEach(row => {
      console.log(`  ${row.table_name}: ${row.count} records`);
    });

    console.log('\n✨ Migration complete! You can now start the server.\n');

  } catch (err) {
    console.error('❌ Migration failed:', err.message);
    console.error(err);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

runMigration();
