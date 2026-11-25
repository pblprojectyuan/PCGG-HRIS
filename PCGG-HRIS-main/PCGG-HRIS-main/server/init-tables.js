/**
 * Database Table Initialization
 * 
 * Creates all tables for the PCGG HRIS system.
 * Run this once: node server/init-tables.js
 * 
 * Safe to run multiple times — uses IF NOT EXISTS.
 */
const pool = require('./db');

const createTables = async () => {
  console.log('Creating database tables...\n');

  try {
    await pool.query(`
      -- ============================================
      -- EMPLOYEES TABLE (core employee data)
      -- ============================================
      CREATE TABLE IF NOT EXISTS employees (
        id              SERIAL PRIMARY KEY,
        emp_id          VARCHAR(20) UNIQUE NOT NULL,
        biometric_id    INTEGER,
        first_name      VARCHAR(100) NOT NULL,
        last_name       VARCHAR(100) NOT NULL,
        email           VARCHAR(255),
        department      VARCHAR(100),
        position        VARCHAR(150),
        status          VARCHAR(20) DEFAULT 'Active',
        date_hired      DATE,
        salary          NUMERIC(12, 2),
        pds             JSONB,
        created_at      TIMESTAMPTZ DEFAULT NOW(),
        updated_at      TIMESTAMPTZ DEFAULT NOW()
      );

      -- ============================================
      -- USERS TABLE (auth — separated from employees)
      -- In MySQL terms: a join table for login credentials
      -- ============================================
      CREATE TABLE IF NOT EXISTS users (
        id              SERIAL PRIMARY KEY,
        emp_id          VARCHAR(20) UNIQUE REFERENCES employees(emp_id) ON DELETE CASCADE,
        password_hash   VARCHAR(255) NOT NULL,
        role            VARCHAR(50) NOT NULL DEFAULT 'Regular Employee',
        is_active       BOOLEAN DEFAULT TRUE,
        last_login      TIMESTAMPTZ,
        created_at      TIMESTAMPTZ DEFAULT NOW()
      );

      -- ============================================
      -- LEAVE BALANCES (normalized from employees)
      -- ============================================
      CREATE TABLE IF NOT EXISTS leave_balances (
        id              SERIAL PRIMARY KEY,
        emp_id          VARCHAR(20) UNIQUE REFERENCES employees(emp_id) ON DELETE CASCADE,
        vacation_leave  NUMERIC(5, 1) DEFAULT 0,
        sick_leave      NUMERIC(5, 1) DEFAULT 0,
        updated_at      TIMESTAMPTZ DEFAULT NOW()
      );

      -- ============================================
      -- ATTENDANCE TABLE
      -- ============================================
      CREATE TABLE IF NOT EXISTS attendance (
        id              SERIAL PRIMARY KEY,
        log_id          VARCHAR(20) UNIQUE NOT NULL,
        emp_id          VARCHAR(20) REFERENCES employees(emp_id) ON DELETE CASCADE,
        date            DATE NOT NULL,
        time_in         VARCHAR(10),
        time_out        VARCHAR(10),
        status          VARCHAR(20),
        source          VARCHAR(50) DEFAULT 'ZKTeco Biometrics',
        created_at      TIMESTAMPTZ DEFAULT NOW()
      );

      -- ============================================
      -- LEAVE REQUESTS TABLE (CS Form 6)
      -- ============================================
      CREATE TABLE IF NOT EXISTS leave_requests (
        id              SERIAL PRIMARY KEY,
        leave_id        VARCHAR(20) UNIQUE NOT NULL,
        emp_id          VARCHAR(20) REFERENCES employees(emp_id) ON DELETE CASCADE,
        office_department VARCHAR(100),
        position_at_filing VARCHAR(150),
        salary_at_filing NUMERIC(12, 2),
        leave_type      VARCHAR(50) NOT NULL,
        leave_details   JSONB,
        start_date      DATE NOT NULL,
        end_date        DATE NOT NULL,
        days            NUMERIC(4, 1),
        reason          TEXT,
        commutation     VARCHAR(30),
        status          VARCHAR(20) DEFAULT 'Pending',
        date_filed      DATE,
        approved_by     VARCHAR(20),
        approved_date   DATE,
        hr_action       JSONB,
        created_at      TIMESTAMPTZ DEFAULT NOW()
      );

      -- ============================================
      -- PAYROLL RECORDS TABLE
      -- ============================================
      CREATE TABLE IF NOT EXISTS payroll_records (
        id              SERIAL PRIMARY KEY,
        payroll_id      VARCHAR(30) UNIQUE NOT NULL,
        emp_id          VARCHAR(20) REFERENCES employees(emp_id) ON DELETE CASCADE,
        period_start    DATE NOT NULL,
        period_end      DATE NOT NULL,
        basic_pay       NUMERIC(12, 2),
        allowances      JSONB,
        deductions      JSONB,
        net_pay         NUMERIC(12, 2),
        status          VARCHAR(20) DEFAULT 'Draft',
        created_at      TIMESTAMPTZ DEFAULT NOW()
      );

      -- ============================================
      -- AUDIT LOGS TABLE
      -- ============================================
      CREATE TABLE IF NOT EXISTS audit_logs (
        id              SERIAL PRIMARY KEY,
        log_id          VARCHAR(20) UNIQUE NOT NULL,
        emp_id          VARCHAR(20),
        action          VARCHAR(100) NOT NULL,
        target          VARCHAR(100),
        timestamp       TIMESTAMPTZ,
        ip              VARCHAR(45),
        created_at      TIMESTAMPTZ DEFAULT NOW()
      );

      -- ============================================
      -- TRAINING RECORDS TABLE
      -- ============================================
      CREATE TABLE IF NOT EXISTS training_records (
        id              SERIAL PRIMARY KEY,
        training_id     VARCHAR(20) UNIQUE NOT NULL,
        emp_id          VARCHAR(20) REFERENCES employees(emp_id) ON DELETE CASCADE,
        title           VARCHAR(255) NOT NULL,
        provider        VARCHAR(255),
        type            VARCHAR(50),
        date_completed  DATE,
        hours           INTEGER,
        certificate_no  VARCHAR(100),
        status          VARCHAR(30) DEFAULT 'Pending',
        created_at      TIMESTAMPTZ DEFAULT NOW()
      );

      -- ============================================
      -- PROMOTION REQUIREMENTS TABLE
      -- ============================================
      CREATE TABLE IF NOT EXISTS promotion_requirements (
        id              SERIAL PRIMARY KEY,
        req_id          VARCHAR(20) UNIQUE NOT NULL,
        target_position VARCHAR(150),
        from_position   VARCHAR(150),
        min_years_service INTEGER,
        min_training_hours INTEGER,
        required_certifications JSONB,
        min_performance_rating VARCHAR(50),
        education       VARCHAR(255),
        eligibility     VARCHAR(100),
        created_at      TIMESTAMPTZ DEFAULT NOW()
      );

      -- ============================================
      -- INDEXES (for fast queries)
      -- ============================================
      CREATE INDEX IF NOT EXISTS idx_attendance_emp_date ON attendance(emp_id, date);
      CREATE INDEX IF NOT EXISTS idx_leave_requests_emp ON leave_requests(emp_id);
      CREATE INDEX IF NOT EXISTS idx_leave_requests_status ON leave_requests(status);
      CREATE INDEX IF NOT EXISTS idx_payroll_emp ON payroll_records(emp_id);
      CREATE INDEX IF NOT EXISTS idx_payroll_period ON payroll_records(period_start, period_end);
      CREATE INDEX IF NOT EXISTS idx_audit_logs_timestamp ON audit_logs(timestamp);
      CREATE INDEX IF NOT EXISTS idx_training_emp ON training_records(emp_id);
    `);

    console.log('All tables created successfully!\n');
    
    // List all tables to confirm
    const result = await pool.query(`
      SELECT tablename FROM pg_tables 
      WHERE schemaname = 'public' 
      ORDER BY tablename;
    `);
    
    console.log('Tables in database:');
    result.rows.forEach(row => console.log(`  - ${row.tablename}`));
    console.log(`\nTotal: ${result.rows.length} tables`);

  } catch (err) {
    console.error('Error creating tables:', err.message);
    throw err;
  } finally {
    await pool.end();
  }
};

createTables();
