require('./utils/dev-only-guard').assertDevOnly(module, __filename); // dev-only: refuses production/non-local DBs
/**
 * Database Seed Script - Salary Grade System
 * 
 * Seeds the database with dummy data using the NEW salary grade system.
 * All employees are assigned to positions with salary grades and steps.
 * 
 * Prerequisites:
 * 1. Run add-salary-grade-system.sql migration first
 * 2. Salary grades table must have 258 records
 * 3. Legacy salary column should be removed
 * 
 * Run: node server/seed-salary-grade.js
 */
const pool = require('./db');
const bcrypt = require('bcrypt');

const SALT_ROUNDS = 10;

const seed = async () => {
  console.log('=== PCGG HRIS Database Seeder (Salary Grade System) ===\n');

  try {
    // ============================================================================
    // STEP 1: CLEAR EXISTING DATA
    // ============================================================================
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
      DELETE FROM employee_documents;
      DELETE FROM password_reset_tokens;
      DELETE FROM performance_reviews;
      DELETE FROM promotion_requirements;
      DELETE FROM promotion_thresholds;
      DELETE FROM tax_distributions;
      DELETE FROM training_records;
      DELETE FROM audit_logs;
      DELETE FROM payroll_records;
      DELETE FROM leave_requests;
      DELETE FROM attendance;
      DELETE FROM leave_balances;
      DELETE FROM migration_log;
      DELETE FROM users;
      DELETE FROM employees;
      DELETE FROM positions;
    `);
    console.log('✓ Cleared.\n');

    // ============================================================================
    // STEP 2: CREATE POSITIONS
    // ============================================================================
    console.log('Creating positions...');
    
    const positions = [
      // Executive positions (SG 24-30)
      { title: 'System Administrator', grade: 24, step: 1, department: 'Executive Office', level: 'Executive' },
      { title: 'Division Chief', grade: 24, step: 1, department: 'Legal', level: 'Executive' },
      { title: 'Department Head', grade: 26, step: 1, department: 'Finance', level: 'Executive' },
      
      // Senior positions (SG 15-23)
      { title: 'HR Officer III', grade: 18, step: 1, department: 'Human Resources', level: 'Senior' },
      { title: 'Internal Auditor III', grade: 19, step: 1, department: 'Finance', level: 'Senior' },
      { title: 'IT Officer II', grade: 16, step: 1, department: 'IT', level: 'Senior' },
      
      // Mid-level positions (SG 8-14)
      { title: 'Legal Researcher', grade: 11, step: 1, department: 'Legal', level: 'Mid' },
      { title: 'Payroll Officer II', grade: 13, step: 1, department: 'Finance', level: 'Mid' },
      { title: 'IT Officer I', grade: 11, step: 1, department: 'IT', level: 'Mid' },
      { title: 'Records Officer II', grade: 9, step: 1, department: 'Administration', level: 'Mid' },
      
      // Entry-level positions (SG 1-7)
      { title: 'Administrative Aide VI', grade: 6, step: 1, department: 'Administration', level: 'Entry' },
      { title: 'Administrative Assistant I', grade: 4, step: 1, department: 'Administration', level: 'Entry' },
    ];

    const positionIds = {};
    
    for (const pos of positions) {
      // Get salary_grade_id for this grade and step
      const sgResult = await pool.query(
        'SELECT id FROM salary_grades WHERE grade = $1 AND step = $2',
        [pos.grade, pos.step]
      );
      
      if (sgResult.rows.length === 0) {
        throw new Error(`Salary grade ${pos.grade} step ${pos.step} not found`);
      }
      
      const salary_grade_id = sgResult.rows[0].id;
      
      // Insert position
      const result = await pool.query(
        `INSERT INTO positions (title, salary_grade_id, department, position_level, is_active)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id`,
        [pos.title, salary_grade_id, pos.department, pos.level, true]
      );
      
      positionIds[pos.title] = result.rows[0].id;
    }
    
    console.log(`✓ Created ${positions.length} positions.\n`);

    // ============================================================================
    // STEP 3: CREATE EMPLOYEES
    // ============================================================================
    console.log('Creating employees...');
    
    const employees = [
      {
        emp_id: 'PCGG-2024-000',
        biometric_id: 100,
        first_name: 'Admin',
        last_name: 'Superuser',
        email: 'superadmin@pcgg.gov.ph',
        password: 'pcgg1234',
        role: 'Super Administrator',
        department: 'Executive Office',
        position: 'System Administrator',
        status: 'Active',
        date_hired: '2020-01-01',
        step: 4,
        leave_balances: { vacation_leave: 20.0, sick_leave: 20.0 }
      },
      {
        emp_id: 'PCGG-2024-001',
        biometric_id: 101,
        first_name: 'Juan',
        last_name: 'Dela Cruz',
        email: 'juan.delacruz@pcgg.gov.ph',
        password: 'pcgg1234',
        role: 'Regular Employee',
        department: 'Legal',
        position: 'Legal Researcher',
        status: 'Active',
        date_hired: '2022-03-15',
        step: 2,
        leave_balances: { vacation_leave: 10.5, sick_leave: 15.0 }
      },
      {
        emp_id: 'PCGG-2024-002',
        biometric_id: 102,
        first_name: 'Maria',
        last_name: 'Santos',
        email: 'maria.santos@pcgg.gov.ph',
        password: 'pcgg1234',
        role: 'HR Administrator',
        department: 'Human Resources',
        position: 'HR Officer III',
        status: 'Active',
        date_hired: '2019-06-01',
        step: 3,
        leave_balances: { vacation_leave: 12.0, sick_leave: 14.5 }
      },
      {
        emp_id: 'PCGG-2024-003',
        biometric_id: 103,
        first_name: 'Ricardo',
        last_name: 'Reyes',
        email: 'ricardo.reyes@pcgg.gov.ph',
        password: 'pcgg1234',
        role: 'Payroll Officer',
        department: 'Finance',
        position: 'Payroll Officer II',
        status: 'Active',
        date_hired: '2021-09-10',
        step: 2,
        leave_balances: { vacation_leave: 8.0, sick_leave: 10.0 }
      },
      {
        emp_id: 'PCGG-2024-004',
        biometric_id: 104,
        first_name: 'Ana',
        last_name: 'Garcia',
        email: 'ana.garcia@pcgg.gov.ph',
        password: 'pcgg1234',
        role: 'Department Supervisor',
        department: 'Legal',
        position: 'Division Chief',
        status: 'Active',
        date_hired: '2018-02-20',
        step: 5,
        leave_balances: { vacation_leave: 15.0, sick_leave: 12.0 }
      },
      {
        emp_id: 'PCGG-2024-005',
        biometric_id: 105,
        first_name: 'Jose',
        last_name: 'Mendoza',
        email: 'jose.mendoza@pcgg.gov.ph',
        password: 'pcgg1234',
        role: 'Regular Employee',
        department: 'Administration',
        position: 'Administrative Aide VI',
        status: 'Active',
        date_hired: '2023-07-01',
        step: 1,
        leave_balances: { vacation_leave: 5.0, sick_leave: 8.0 }
      },
      {
        emp_id: 'PCGG-2024-006',
        biometric_id: 106,
        first_name: 'Lourdes',
        last_name: 'Villanueva',
        email: 'lourdes.villanueva@pcgg.gov.ph',
        password: 'pcgg1234',
        role: 'Finance / Auditor',
        department: 'Finance',
        position: 'Internal Auditor III',
        status: 'Active',
        date_hired: '2020-04-15',
        step: 4,
        leave_balances: { vacation_leave: 11.0, sick_leave: 13.0 }
      },
      {
        emp_id: 'PCGG-2024-007',
        biometric_id: 107,
        first_name: 'Carlo',
        last_name: 'Ramos',
        email: 'carlo.ramos@pcgg.gov.ph',
        password: 'pcgg1234',
        role: 'Regular Employee',
        department: 'IT',
        position: 'IT Officer I',
        status: 'Active',
        date_hired: '2024-01-08',
        step: 1,
        leave_balances: { vacation_leave: 3.5, sick_leave: 7.0 }
      },
      {
        emp_id: 'PCGG-2024-008',
        biometric_id: 108,
        first_name: 'Patricia',
        last_name: 'Cruz',
        email: 'patricia.cruz@pcgg.gov.ph',
        password: 'pcgg1234',
        role: 'Regular Employee',
        department: 'Administration',
        position: 'Records Officer II',
        status: 'Inactive',
        date_hired: '2021-05-12',
        step: 2,
        leave_balances: { vacation_leave: 0.0, sick_leave: 2.0 }
      }
    ];

    for (const emp of employees) {
      const position_id = positionIds[emp.position];
      
      // Get salary_grade_id for this position and step
      const posResult = await pool.query(
        'SELECT salary_grade_id FROM positions WHERE id = $1',
        [position_id]
      );
      
      const base_salary_grade_id = posResult.rows[0].salary_grade_id;
      
      // Get the grade number
      const gradeResult = await pool.query(
        'SELECT grade FROM salary_grades WHERE id = $1',
        [base_salary_grade_id]
      );
      
      const grade = gradeResult.rows[0].grade;
      
      // Get the salary_grade_id for the employee's specific step
      const stepResult = await pool.query(
        'SELECT id FROM salary_grades WHERE grade = $1 AND step = $2',
        [grade, emp.step]
      );
      
      const employee_salary_grade_id = stepResult.rows[0].id;
      
      // Insert employee
      await pool.query(
        `INSERT INTO employees (emp_id, biometric_id, first_name, last_name, email, department, position, 
         status, date_hired, position_id, salary_grade_id, step, pds)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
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
          position_id,
          employee_salary_grade_id,
          emp.step,
          null
        ]
      );
    }
    
    console.log(`✓ Created ${employees.length} employees.\n`);

    // ============================================================================
    // STEP 4: CREATE USERS (with hashed passwords)
    // ============================================================================
    console.log('Creating user credentials...');
    for (const emp of employees) {
      const hash = await bcrypt.hash(emp.password, SALT_ROUNDS);
      await pool.query(
        `INSERT INTO users (emp_id, password_hash, role)
         VALUES ($1, $2, $3)`,
        [emp.emp_id, hash, emp.role]
      );
    }
    console.log(`✓ Created ${employees.length} user accounts.\n`);

    // ============================================================================
    // STEP 5: CREATE LEAVE BALANCES
    // ============================================================================
    console.log('Creating leave balances...');
    for (const emp of employees) {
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
    console.log(`✓ Created leave balances.\n`);

    // ============================================================================
    // STEP 6: CREATE SAMPLE ATTENDANCE RECORDS
    // ============================================================================
    console.log('Creating attendance records...');
    const attendance = [
      { log_id: 'ATT-0001', emp_id: 'PCGG-2024-001', date: '2024-11-04', time_in: '07:55', time_out: '17:05', status: 'Present' },
      { log_id: 'ATT-0002', emp_id: 'PCGG-2024-001', date: '2024-11-05', time_in: '08:02', time_out: '17:00', status: 'Present' },
      { log_id: 'ATT-0003', emp_id: 'PCGG-2024-001', date: '2024-11-06', time_in: '07:50', time_out: '17:10', status: 'Present' },
      { log_id: 'ATT-0004', emp_id: 'PCGG-2024-001', date: '2024-11-07', time_in: '08:15', time_out: '17:00', status: 'Late' },
      { log_id: 'ATT-0005', emp_id: 'PCGG-2024-002', date: '2024-11-04', time_in: '07:45', time_out: '17:10', status: 'Present' },
      { log_id: 'ATT-0006', emp_id: 'PCGG-2024-002', date: '2024-11-05', time_in: '07:50', time_out: '17:00', status: 'Present' },
      { log_id: 'ATT-0007', emp_id: 'PCGG-2024-004', date: '2024-11-04', time_in: '07:40', time_out: '17:20', status: 'Present' },
      { log_id: 'ATT-0008', emp_id: 'PCGG-2024-005', date: '2024-11-04', time_in: '08:05', time_out: '17:00', status: 'Present' },
      { log_id: 'ATT-0009', emp_id: 'PCGG-2024-007', date: '2024-11-04', time_in: '08:00', time_out: '17:00', status: 'Present' },
    ];

    for (const att of attendance) {
      await pool.query(
        `INSERT INTO attendance (log_id, emp_id, date, time_in, time_out, status, source)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [att.log_id, att.emp_id, att.date, att.time_in, att.time_out, att.status, 'ZKTeco Biometrics']
      );
    }
    console.log(`✓ Created ${attendance.length} attendance records.\n`);

    // ============================================================================
    // STEP 7: CREATE SAMPLE LEAVE REQUESTS
    // ============================================================================
    console.log('Creating leave requests...');
    const leaveRequests = [
      {
        leave_id: 'LR-001',
        emp_id: 'PCGG-2024-001',
        office_department: 'Legal',
        position_at_filing: 'Legal Researcher',
        leave_type: 'Vacation Leave',
        leave_details: { vacation_where: 'Within the Philippines', vacation_where_text: 'Palawan' },
        start_date: '2024-11-18',
        end_date: '2024-11-19',
        days: 2,
        reason: 'Family vacation',
        commutation: 'Not Requested',
        status: 'Approved',
        date_filed: '2024-11-04',
        approved_by: 'PCGG-2024-004',
        approved_date: '2024-11-05'
      },
      {
        leave_id: 'LR-002',
        emp_id: 'PCGG-2024-005',
        office_department: 'Administration',
        position_at_filing: 'Administrative Aide VI',
        leave_type: 'Vacation Leave',
        leave_details: { vacation_where: 'Within the Philippines', vacation_where_text: 'Cebu' },
        start_date: '2024-12-20',
        end_date: '2024-12-23',
        days: 4,
        reason: 'Year-end holiday travel',
        commutation: 'Not Requested',
        status: 'Pending',
        date_filed: '2024-11-14',
        approved_by: null,
        approved_date: null
      }
    ];

    for (const lr of leaveRequests) {
      // Get employee's current salary from salary_grades
      const salaryResult = await pool.query(
        `SELECT sg.monthly_salary 
         FROM employees e
         JOIN salary_grades sg ON e.salary_grade_id = sg.id
         WHERE e.emp_id = $1`,
        [lr.emp_id]
      );
      
      const salary_at_filing = salaryResult.rows[0].monthly_salary;
      
      await pool.query(
        `INSERT INTO leave_requests (leave_id, emp_id, office_department, position_at_filing, salary_at_filing, 
         leave_type, leave_details, start_date, end_date, days, reason, commutation, status, date_filed, 
         approved_by, approved_date, hr_action)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
        [
          lr.leave_id, lr.emp_id, lr.office_department, lr.position_at_filing, salary_at_filing,
          lr.leave_type, JSON.stringify(lr.leave_details),
          lr.start_date, lr.end_date, lr.days, lr.reason, lr.commutation, lr.status, lr.date_filed,
          lr.approved_by, lr.approved_date, null
        ]
      );
    }
    console.log(`✓ Created ${leaveRequests.length} leave requests.\n`);

    // ============================================================================
    // STEP 8: CREATE SAMPLE AUDIT LOGS
    // ============================================================================
    console.log('Creating audit logs...');
    const auditLogs = [
      { log_id: 'AUD-001', emp_id: 'PCGG-2024-002', action: 'Employee Created', target: 'PCGG-2024-007', timestamp: '2024-01-08T09:15:00', ip: '192.168.1.10' },
      { log_id: 'AUD-002', emp_id: 'PCGG-2024-004', action: 'Leave Approved', target: 'LR-001', timestamp: '2024-11-05T10:30:00', ip: '192.168.1.12' },
      { log_id: 'AUD-003', emp_id: 'PCGG-2024-000', action: 'System Login', target: 'PCGG-2024-000', timestamp: '2024-11-20T08:00:00', ip: '192.168.1.1' }
    ];

    for (const log of auditLogs) {
      await pool.query(
        `INSERT INTO audit_logs (log_id, emp_id, action, target, timestamp, ip)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [log.log_id, log.emp_id, log.action, log.target, log.timestamp, log.ip]
      );
    }
    console.log(`✓ Created ${auditLogs.length} audit logs.\n`);

    // ============================================================================
    // SUMMARY
    // ============================================================================
    console.log('========================================');
    console.log('SEED COMPLETE');
    console.log('========================================');
    console.log(`  Positions:        ${positions.length}`);
    console.log(`  Employees:        ${employees.length}`);
    console.log(`  Users:            ${employees.length}`);
    console.log(`  Leave Balances:   ${employees.length}`);
    console.log(`  Attendance:       ${attendance.length}`);
    console.log(`  Leave Requests:   ${leaveRequests.length}`);
    console.log(`  Audit Logs:       ${auditLogs.length}`);
    console.log('\nAll dummy data imported successfully!');
    console.log('All employees are using the salary grade system.');

  } catch (err) {
    console.error('\nSeed error:', err.message);
    console.error(err.stack);
    throw err;
  } finally {
    await pool.end();
  }
};

seed();
