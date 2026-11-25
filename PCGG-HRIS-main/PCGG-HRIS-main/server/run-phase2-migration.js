/**
 * Run Phase 2 Employee Self-Service Migration
 * Run: node server/run-phase2-migration.js
 */
const pool = require('./db');
const fs = require('fs');
const path = require('path');

async function run() {
  console.log('=== Running Phase 2 Migration ===\n');
  try {
    const sql = fs.readFileSync(
      path.join(__dirname, 'migrations', 'add-phase2-employee-self-service.sql'),
      'utf-8'
    );
    await pool.query(sql);
    console.log('Migration SQL executed.\n');

    const result = await pool.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name IN (
          'cto_balances', 'cto_requests', 'pass_slips',
          'overtime_requests', 'shift_change_requests', 'dtr_corrections'
        )
      ORDER BY table_name
    `);

    if (result.rows.length === 6) {
      console.log('All 6 Phase 2 tables created successfully:');
    } else {
      console.log(`Warning: only ${result.rows.length}/6 tables found:`);
    }
    result.rows.forEach(r => console.log('  ✓', r.table_name));
    console.log('\nDone. Restart the server.');
  } catch (err) {
    console.error('Migration failed:', err.message);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

run();
