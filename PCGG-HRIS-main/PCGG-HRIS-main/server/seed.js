require('./utils/dev-only-guard').assertDevOnly(module, __filename); // dev-only: refuses production/non-local DBs
/**
 * Database Seed Script
 * 
 * Reads src/data/db.json and imports ALL data into PostgreSQL.
 * Passwords are hashed with bcrypt before storing.
 * 
 * Run: node server/seed.js
 */
const pool = require('./db');
const bcrypt = require('bcrypt');
const path = require('path');
const fs = require('fs');

const SALT_ROUNDS = 10;

const seed = async () => {
  console.log('=== PCGG HRIS Database Seeder ===\n');

  // Read db.json
  const dbPath = path.join(__dirname, '..', 'src', 'data', 'db.json');
  const db = JSON.parse(fs.readFileSync(dbPath, 'utf-8'));

  try {
    // Clear existing data (in reverse FK order)
    console.log('Clearing existing data...');
    await pool.query(`
      DELETE FROM promotion_list_candidates;
      DELETE FROM promotion_lists;
      DELETE FROM promotion_calculations;
      DELETE FROM recalculation_queue;
      DELETE FROM attendance_flags;
      DELETE FROM credential_uploads;
      DELETE FROM document_access_log;
      DELETE FROM employee_deductions;
      DELETE FROM employee_earnings;
      DELETE FROM employee_documents;
      DELETE FROM password_reset_tokens;
      DELETE FROM performance_reviews;
      DELETE FROM promotion_requirements;
      DELETE FROM promotion_thresholds;
      DELETE FROM tax_distributions;
      DELETE FROM training_records;
      DELETE FROM audit_logs;
      DELETE FROM earning_types;
      DELETE FROM payroll_records;
      DELETE FROM leave_requests;
      DELETE FROM attendance;
      DELETE FROM leave_balances;
      DELETE FROM migration_log;
      DELETE FROM users;
      DELETE FROM employees;
    `);
    console.log('Cleared.\n');

    // ==== 1. EMPLOYEES ====
    console.log(`Inserting ${db.employees.length} employees...`);
    for (const emp of db.employees) {
      await pool.query(
        `INSERT INTO employees (emp_id, biometric_id, first_name, last_name, email, department, position, status, date_hired, salary, pds)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          emp.emp_id,
          emp.biometric_id,
          emp.first_name,
          emp.last_name,
          emp.email,
          emp.department,
          emp.position,
          emp.status,
          emp.date_hired,
          emp.salary,
          emp.pds ? JSON.stringify(emp.pds) : null
        ]
      );
    }
    console.log('  Employees inserted.\n');

    // ==== 2. USERS (with hashed passwords) ====
    console.log(`Inserting ${db.employees.length} user credentials (hashing passwords)...`);
    for (const emp of db.employees) {
      const hash = await bcrypt.hash(emp.password, SALT_ROUNDS);
      await pool.query(
        `INSERT INTO users (emp_id, password_hash, role)
         VALUES ($1, $2, $3)`,
        [emp.emp_id, hash, emp.role]
      );
    }
    console.log('  Users inserted (passwords hashed with bcrypt).\n');

    // ==== 3. LEAVE BALANCES ====
    console.log('Inserting leave balances...');
    for (const emp of db.employees) {
      if (emp.leave_balances) {
        await pool.query(
          `INSERT INTO leave_balances (emp_id, vacation_leave, sick_leave)
           VALUES ($1, $2, $3)`,
          [
            emp.emp_id,
            emp.leave_balances.vacation_leave || 0,
            emp.leave_balances.sick_leave || 0
          ]
        );
      }
    }
    console.log('  Leave balances inserted.\n');

    // ==== EARNING TYPES (baseline) ====
    // Seed baseline earning types so payroll computation has a consistent catalog.
    try {
      await pool.query(
        `INSERT INTO earning_types (earning_code, name, description, calculation_method, fixed_amount, applies_to, is_taxable, is_active)
         VALUES
           ('rice', 'Rice Subsidy', 'Standard rice subsidy allowance', 'FIXED', 1500, 'ALL', FALSE, TRUE),
           ('transportation', 'Transportation Allowance', 'Standard transportation allowance', 'FIXED', 800, 'ALL', TRUE, TRUE)
         ON CONFLICT (earning_code) DO NOTHING`
      );
      console.log('  Earning types inserted.\n');
    } catch (e) {
      console.log('  Skipped earning types seed (table may not exist yet).\n');
    }

    // ==== 4. ATTENDANCE ====
    console.log(`Inserting ${db.attendance.length} attendance records...`);
    for (const att of db.attendance) {
      await pool.query(
        `INSERT INTO attendance (log_id, emp_id, date, time_in, time_out, status, source)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [att.log_id, att.emp_id, att.date, att.time_in, att.time_out, att.status, att.source]
      );
    }
    console.log('  Attendance records inserted.\n');

    // ==== 5. LEAVE REQUESTS ====
    console.log(`Inserting ${db.leave_requests.length} leave requests...`);
    for (const lr of db.leave_requests) {
      await pool.query(
        `INSERT INTO leave_requests (leave_id, emp_id, office_department, position_at_filing, salary_at_filing, 
         leave_type, leave_details, start_date, end_date, days, reason, commutation, status, date_filed, 
         approved_by, approved_date, hr_action)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
        [
          lr.leave_id, lr.emp_id, lr.office_department, lr.position_at_filing, lr.salary_at_filing,
          lr.leave_type, lr.leave_details ? JSON.stringify(lr.leave_details) : null,
          lr.start_date, lr.end_date, lr.days, lr.reason, lr.commutation, lr.status, lr.date_filed,
          lr.approved_by, lr.approved_date,
          lr.hr_action ? JSON.stringify(lr.hr_action) : null
        ]
      );
    }
    console.log('  Leave requests inserted.\n');

    // ==== 6. PAYROLL RECORDS ====
    console.log(`Inserting ${db.payroll_records.length} payroll records...`);
    for (const pr of db.payroll_records) {
      await pool.query(
        `INSERT INTO payroll_records (payroll_id, emp_id, period_start, period_end, basic_pay, allowances, deductions, net_pay, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          pr.payroll_id, pr.emp_id, pr.period_start, pr.period_end, pr.basic_pay,
          JSON.stringify(pr.allowances), JSON.stringify(pr.deductions),
          pr.net_pay, pr.status
        ]
      );
    }
    console.log('  Payroll records inserted.\n');

    // ==== 7. AUDIT LOGS ====
    console.log(`Inserting ${db.audit_logs.length} audit logs...`);
    for (const log of db.audit_logs) {
      await pool.query(
        `INSERT INTO audit_logs (log_id, emp_id, action, target, timestamp, ip)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [log.log_id, log.emp_id, log.action, log.target, log.timestamp, log.ip]
      );
    }
    console.log('  Audit logs inserted.\n');

    // ==== 8. TRAINING RECORDS ====
    console.log(`Inserting ${db.training_records.length} training records...`);
    for (const tr of db.training_records) {
      await pool.query(
        `INSERT INTO training_records (training_id, emp_id, title, provider, type, date_completed, hours, certificate_no, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [tr.training_id, tr.emp_id, tr.title, tr.provider, tr.type, tr.date_completed, tr.hours, tr.certificate_no, tr.status]
      );
    }
    console.log('  Training records inserted.\n');

    // ==== 9. PROMOTION REQUIREMENTS ====
    console.log(`Inserting ${db.promotion_requirements.length} promotion requirements...`);
    for (const pr of db.promotion_requirements) {
      await pool.query(
        `INSERT INTO promotion_requirements (req_id, target_position, from_position, min_years_service, min_training_hours, required_certifications, min_performance_rating, education, eligibility)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          pr.req_id, pr.target_position, pr.from_position, pr.min_years_service,
          pr.min_training_hours, JSON.stringify(pr.required_certifications),
          pr.min_performance_rating, pr.education, pr.eligibility
        ]
      );
    }
    console.log('  Promotion requirements inserted.\n');

    // ==== SUMMARY ====
    console.log('=== SEED COMPLETE ===');
    console.log(`  Employees:        ${db.employees.length}`);
    console.log(`  Users:            ${db.employees.length}`);
    console.log(`  Leave Balances:   ${db.employees.filter(e => e.leave_balances).length}`);
    console.log(`  Attendance:       ${db.attendance.length}`);
    console.log(`  Leave Requests:   ${db.leave_requests.length}`);
    console.log(`  Payroll Records:  ${db.payroll_records.length}`);
    console.log(`  Audit Logs:       ${db.audit_logs.length}`);
    console.log(`  Training:         ${db.training_records.length}`);
    console.log(`  Promotions:       ${db.promotion_requirements.length}`);
    console.log('\nAll data imported successfully!');

  } catch (err) {
    console.error('\nSeed error:', err.message);
    throw err;
  } finally {
    await pool.end();
  }
};

seed();
