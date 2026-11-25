/**
 * Create Positions Table
 * 
 * Run: node server/utils/create-positions-table.js
 */
const pool = require('../db');

async function createPositionsTable() {
  console.log('=== Creating Positions Table ===\n');

  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS positions (
          id SERIAL PRIMARY KEY,
          title VARCHAR(150) UNIQUE NOT NULL,
          salary_grade_id INTEGER NOT NULL REFERENCES salary_grades(id) ON DELETE RESTRICT,
          department VARCHAR(100),
          education_requirement TEXT,
          eligibility_requirement TEXT,
          reports_to_position_id INTEGER REFERENCES positions(id) ON DELETE SET NULL,
          position_level VARCHAR(20) CHECK (position_level IN ('Entry', 'Mid', 'Senior', 'Executive')),
          is_active BOOLEAN DEFAULT TRUE,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    console.log('✅ Positions table created');

    await pool.query('CREATE INDEX IF NOT EXISTS idx_positions_salary_grade ON positions(salary_grade_id)');
    await pool.query('CREATE INDEX IF NOT EXISTS idx_positions_department ON positions(department)');
    await pool.query('CREATE INDEX IF NOT EXISTS idx_positions_active ON positions(is_active)');
    await pool.query('CREATE INDEX IF NOT EXISTS idx_positions_reports_to ON positions(reports_to_position_id)');

    console.log('✅ Indexes created\n');

  } catch (err) {
    console.error('❌ Failed:', err.message);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

createPositionsTable();
