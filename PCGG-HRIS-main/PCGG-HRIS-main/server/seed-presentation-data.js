/**
 * Seed Presentation Data
 * 
 * Populates the database with comprehensive sample data for presentation purposes.
 * This includes employees, attendance, leaves, payroll, documents, and more.
 * 
 * Run: node server/seed-presentation-data.js
 */

const pool = require('./db');
const bcrypt = require('bcrypt');

const SALT_ROUNDS = 10;

const seedPresentationData = async () => {
  console.log('\n=== PCGG HRIS - Seed Presentation Data ===\n');

  try {
    // ============================================================================
    // STEP 1: CREATE MORE EMPLOYEES (add to existing)
    // ============================================================================
    console.log('Creating additional employees...');
    
    const newEmployees = [
      {
        emp_id: 'PCGG-2024-009',
        biometric_id: 109,
        first_name: 'Roberto',
        last_name: 'Aquino',
        email: 'roberto.aquino@pcgg.gov.ph',
        password: 'pcgg1234',
        role: 'Regular Employee',
        department: 'Finance',
        position: 'Payroll Officer II',
        status: 'Active',
        date_hired: '2020-08-15',
        step: 3
      },
      {
        emp_id: 'PCGG-2024-010',
        biometric_id: 110,
        first_name: 'Elena',
        last_name: 'Torres',
        email: 'elena.torres@pcgg.gov.ph',
        password: 'pcgg1234',
        role: 'Regular Employee',
        department: 'Human Resources',
        position: 'HR Officer III',
        status: 'Active',
        date_hired: '2021-03-20',
        step: 2
      },
      {
        emp_id: 'PCGG-2024-011',
        biometric_id: 111,
        first_name: 'Miguel',
        last_name: 'Fernandez',
        email: 'miguel.fernandez@pcgg.gov.ph',
        password: 'pcgg1234',
        role: 'Regular Employee',
        department: 'IT',
        position: 'IT Officer II',
        status: 'Active',
        date_hired: '2019-11-10',
        step: 4
      },
      {
        emp_id: 'PCGG-2024-012',
        biometric_id: 112,
        first_name: 'Sofia',
        last_name: 'Bautista',
        email: 'sofia.bautista@pcgg.gov.ph',
        password: 'pcgg1234',
        role: 'Regular Employee',
        department: 'Legal',
        position: 'Legal Researcher',
        status: 'Active',
        date_hired: '2023-02-14',
        step: 1
      },
      {
        emp_id: 'PCGG-2024-013',
        biometric_id: 113,
        first_name: 'Daniel',
        last_name: 'Morales',
        email: 'daniel.morales@pcgg.gov.ph',
        password: 'pcgg1234',
        role: 'Regular Employee',
        department: 'Administration',
        position: 'Administrative Assistant I',
        status: 'Active',
        date_hired: '2024-05-01',
        step: 1
      },
      {
        emp_id: 'PCGG-2024-014',
        biometric_id: 114,
        first_name: 'Isabella',
        last_name: 'Navarro',
        email: 'isabella.navarro@pcgg.gov.ph',
        password: 'pcgg1234',
        role: 'Regular Employee',
        department: 'Finance',
        position: 'Department Head',
        status: 'Active',
        date_hired: '2017-09-05',
        step: 6
      },
      {
        emp_id: 'PCGG-2024-015',
        biometric_id: 115,
        first_name: 'Gabriel',
        last_name: 'Santiago',
        email: 'gabriel.santiago@pcgg.gov.ph',
        password: 'pcgg1234',
        role: 'Regular Employee',
        department: 'Administration',
        position: 'Records Officer II',
        status: 'Active',
        date_hired: '2022-06-18',
        step: 2
      }
    ];

    for (const emp of newEmployees) {
      // Get position_id
      const posResult = await pool.query(
        'SELECT id, salary_grade_id FROM positions WHERE title = $1',
        [emp.position]
      );
      
      if (posResult.rows.length === 0) continue;
      
      const position_id = posResult.rows[0].id;
      const base_salary_grade_id = posResult.rows[0].salary_grade_id;
      
      // Get grade
      const gradeResult = await pool.query(
        'SELECT grade FROM salary_grades WHERE id = $1',
        [base_salary_grade_id]
      );
      
      const grade = gradeResult.rows[0].grade;
      
      // Get salary_grade_id for employee's step
      const stepResult = await pool.query(
        'SELECT id FROM salary_grades WHERE grade = $1 AND step = $2',
        [grade, emp.step]
      );
      
      const employee_salary_grade_id = stepResult.rows[0].id;
      
      // Insert employee
      await pool.query(
        `INSERT INTO employees (emp_id, biometric_id, first_name, last_name, email, department, position, 
         status, date_hired, position_id, salary_grade_id, step)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         ON CONFLICT (emp_id) DO NOTHING`,
        [
          emp.emp_id, emp.biometric_id, emp.first_name, emp.last_name, emp.email,
          emp.department, emp.position, emp.status, emp.date_hired,
          position_id, employee_salary_grade_id, emp.step
        ]
      );
      
      // Create user
      const hash = await bcrypt.hash(emp.password, SALT_ROUNDS);
      await pool.query(
        `INSERT INTO users (emp_id, password_hash, role)
         VALUES ($1, $2, $3)
         ON CONFLICT (emp_id) DO NOTHING`,
        [emp.emp_id, hash, emp.role]
      );
      
      // Create leave balance
      await pool.query(
        `INSERT INTO leave_balances (emp_id, vacation_leave, sick_leave)
         VALUES ($1, $2, $3)
         ON CONFLICT (emp_id) DO NOTHING`,
        [emp.emp_id, Math.floor(Math.random() * 15) + 5, Math.floor(Math.random() * 15) + 5]
      );
    }
    
    console.log(`✓ Created ${newEmployees.length} additional employees.\n`);

    // ============================================================================
    // STEP 2: CREATE COMPREHENSIVE ATTENDANCE RECORDS
    // ============================================================================
    console.log('Creating comprehensive attendance records...');
    
    const allEmployees = await pool.query('SELECT emp_id FROM employees WHERE status = $1', ['Active']);
    const empIds = allEmployees.rows.map(r => r.emp_id);
    
    const attendanceRecords = [];
    let attCounter = 1000;
    
    // Generate attendance for the last 30 days
    const today = new Date();
    for (let i = 30; i >= 1; i--) {
      const date = new Date(today);
      date.setDate(date.getDate() - i);
      const dateStr = date.toISOString().split('T')[0];
      const dayOfWeek = date.getDay();
      
      // Skip weekends
      if (dayOfWeek === 0 || dayOfWeek === 6) continue;
      
      for (const emp_id of empIds) {
        // 90% attendance rate
        if (Math.random() > 0.9) continue;
        
        const timeIn = `0${7 + Math.floor(Math.random() * 2)}:${String(Math.floor(Math.random() * 60)).padStart(2, '0')}`;
        const timeOut = `17:${String(Math.floor(Math.random() * 30)).padStart(2, '0')}`;
        
        attendanceRecords.push({
          log_id: `ATT-${String(attCounter++).padStart(5, '0')}`,
          emp_id,
          date: dateStr,
          time_in: timeIn,
          time_out: timeOut,
          status: 'Present'
        });
      }
    }
    
    for (const att of attendanceRecords) {
      await pool.query(
        `INSERT INTO attendance (log_id, emp_id, date, time_in, time_out, status, source)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (log_id) DO NOTHING`,
        [att.log_id, att.emp_id, att.date, att.time_in, att.time_out, att.status, 'ZKTeco Biometrics']
      );
    }
    
    console.log(`✓ Created ${attendanceRecords.length} attendance records.\n`);

    // ============================================================================
    // STEP 3: CREATE LEAVE REQUESTS
    // ============================================================================
    console.log('Creating leave requests...');
    
    const leaveTypes = ['Vacation Leave', 'Sick Leave', 'Maternity Leave', 'Paternity Leave', 'Special Leave'];
    const statuses = ['Pending', 'Approved', 'Approved', 'Rejected'];
    
    const leaveRequests = [
      {
        emp_id: 'PCGG-2024-002',
        leave_type: 'Vacation Leave',
        start_date: '2024-12-20',
        end_date: '2024-12-24',
        days: 5,
        reason: 'Christmas vacation with family',
        status: 'Pending'
      },
      {
        emp_id: 'PCGG-2024-003',
        leave_type: 'Sick Leave',
        start_date: '2024-11-15',
        end_date: '2024-11-16',
        days: 2,
        reason: 'Medical checkup and recovery',
        status: 'Approved'
      },
      {
        emp_id: 'PCGG-2024-007',
        leave_type: 'Vacation Leave',
        start_date: '2024-12-02',
        end_date: '2024-12-06',
        days: 5,
        reason: 'Family reunion',
        status: 'Approved'
      },
      {
        emp_id: 'PCGG-2024-010',
        leave_type: 'Maternity Leave',
        start_date: '2024-11-25',
        end_date: '2025-02-22',
        days: 90,
        reason: 'Maternity leave',
        status: 'Approved'
      },
      {
        emp_id: 'PCGG-2024-012',
        leave_type: 'Vacation Leave',
        start_date: '2024-11-28',
        end_date: '2024-11-29',
        days: 2,
        reason: 'Personal matters',
        status: 'Pending'
      }
    ];
    
    let lrCounter = 100;
    for (const lr of leaveRequests) {
      const empResult = await pool.query(
        `SELECT e.department, e.position, sg.monthly_salary 
         FROM employees e
         JOIN salary_grades sg ON e.salary_grade_id = sg.id
         WHERE e.emp_id = $1`,
        [lr.emp_id]
      );
      
      if (empResult.rows.length === 0) continue;
      
      const { department, position, monthly_salary } = empResult.rows[0];
      
      await pool.query(
        `INSERT INTO leave_requests (leave_id, emp_id, office_department, position_at_filing, salary_at_filing, 
         leave_type, leave_details, start_date, end_date, days, reason, commutation, status, date_filed, 
         approved_by, approved_date)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
         ON CONFLICT (leave_id) DO NOTHING`,
        [
          `LR-${String(lrCounter++).padStart(3, '0')}`,
          lr.emp_id,
          department,
          position,
          monthly_salary,
          lr.leave_type,
          JSON.stringify({ vacation_where: 'Within the Philippines' }),
          lr.start_date,
          lr.end_date,
          lr.days,
          lr.reason,
          'Not Requested',
          lr.status,
          new Date().toISOString().split('T')[0],
          lr.status === 'Approved' ? 'PCGG-2024-002' : null,
          lr.status === 'Approved' ? new Date().toISOString().split('T')[0] : null
        ]
      );
    }
    
    console.log(`✓ Created ${leaveRequests.length} leave requests.\n`);

    // ============================================================================
    // STEP 4: CREATE ANNOUNCEMENTS
    // ============================================================================
    console.log('Creating announcements...');
    
    const announcements = [
      {
        announcement_id: 'ANN-001',
        title: 'Year-End Performance Review Schedule',
        content: 'All employees are reminded that the year-end performance review will be conducted from December 1-15, 2024. Please prepare your self-assessment forms and submit them to your immediate supervisor by November 30.',
        announcement_type: 'Announcement',
        priority: 'High',
        created_by: 'PCGG-2024-002'
      },
      {
        announcement_id: 'ANN-002',
        title: 'Holiday Schedule for December 2024',
        content: 'Please be informed of the following holidays: December 24 (Special Non-Working), December 25 (Regular Holiday), December 30 (Regular Holiday), December 31 (Special Non-Working). The office will resume regular operations on January 2, 2025.',
        announcement_type: 'Memorandum',
        priority: 'High',
        created_by: 'PCGG-2024-000'
      },
      {
        announcement_id: 'ANN-003',
        title: 'New Biometric System Update',
        content: 'The biometric attendance system will undergo maintenance on November 25, 2024, from 6:00 AM to 8:00 AM. Please use the manual logbook during this period.',
        announcement_type: 'Announcement',
        priority: 'Normal',
        created_by: 'PCGG-2024-011'
      },
      {
        announcement_id: 'ANN-004',
        title: 'Mandatory Training: Data Privacy Act',
        content: 'All employees are required to attend the Data Privacy Act training on December 10, 2024, at 2:00 PM in the Conference Room. Attendance is mandatory.',
        announcement_type: 'Circular',
        priority: 'High',
        created_by: 'PCGG-2024-002'
      },
      {
        announcement_id: 'ANN-005',
        title: 'Office Supplies Request Deadline',
        content: 'Please submit your office supplies requests for Q1 2025 by November 30, 2024. Late submissions will be processed in the next quarter.',
        announcement_type: 'Announcement',
        priority: 'Low',
        created_by: 'PCGG-2024-005'
      }
    ];
    
    for (const ann of announcements) {
      await pool.query(
        `INSERT INTO announcements (announcement_id, title, content, announcement_type, priority, created_by, is_published, published_date)
         VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
         ON CONFLICT (announcement_id) DO NOTHING`,
        [ann.announcement_id, ann.title, ann.content, ann.announcement_type, ann.priority, ann.created_by, true]
      );
    }
    
    console.log(`✓ Created ${announcements.length} announcements.\n`);

    // ============================================================================
    // STEP 5: CREATE HOLIDAYS
    // ============================================================================
    console.log('Creating holidays...');
    
    const holidays = [
      { holiday_name: 'Bonifacio Day', holiday_date: '2024-11-30', holiday_type: 'Regular Holiday' },
      { holiday_name: 'Feast of the Immaculate Conception', holiday_date: '2024-12-08', holiday_type: 'Special Non-Working Holiday' },
      { holiday_name: 'Christmas Eve', holiday_date: '2024-12-24', holiday_type: 'Special Non-Working Holiday' },
      { holiday_name: 'Christmas Day', holiday_date: '2024-12-25', holiday_type: 'Regular Holiday' },
      { holiday_name: 'Rizal Day', holiday_date: '2024-12-30', holiday_type: 'Regular Holiday' },
      { holiday_name: 'New Year\'s Eve', holiday_date: '2024-12-31', holiday_type: 'Special Non-Working Holiday' },
      { holiday_name: 'New Year\'s Day', holiday_date: '2025-01-01', holiday_type: 'Regular Holiday' },
      { holiday_name: 'Chinese New Year', holiday_date: '2025-01-29', holiday_type: 'Special Non-Working Holiday' }
    ];
    
    for (const holiday of holidays) {
      await pool.query(
        `INSERT INTO holidays (holiday_name, holiday_date, holiday_type, is_nationwide)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (holiday_date) DO NOTHING`,
        [holiday.holiday_name, holiday.holiday_date, holiday.holiday_type, true]
      );
    }
    
    console.log(`✓ Created ${holidays.length} holidays.\n`);

    // ============================================================================
    // STEP 6: VERIFY DEPARTMENTS (already exist from migration)
    // ============================================================================
    console.log('Verifying departments...');
    const deptCheck = await pool.query('SELECT COUNT(*) FROM departments');
    console.log(`✓ Departments verified: ${deptCheck.rows[0].count} records.\n`);

    // ============================================================================
    // STEP 7: CREATE COST CENTERS
    // ============================================================================
    console.log('Creating cost centers...');
    
    const costCenters = [
      { code: 'CC-001', name: 'Personnel Services', department: 'Human Resources', budget_allocation: 50000000 },
      { code: 'CC-002', name: 'Maintenance and Operations', department: 'Administration', budget_allocation: 15000000 },
      { code: 'CC-003', name: 'Legal Services', department: 'Legal', budget_allocation: 8000000 },
      { code: 'CC-004', name: 'IT Infrastructure', department: 'IT', budget_allocation: 12000000 },
      { code: 'CC-005', name: 'Financial Management', department: 'Finance', budget_allocation: 5000000 }
    ];
    
    for (const cc of costCenters) {
      await pool.query(
        `INSERT INTO cost_centers (code, name, department, budget_allocation, is_active)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (code) DO NOTHING`,
        [cc.code, cc.name, cc.department, cc.budget_allocation, true]
      );
    }
    
    console.log(`✓ Created ${costCenters.length} cost centers.\n`);

    // ============================================================================
    // STEP 8: CREATE DEDUCTION TYPES
    // ============================================================================
    console.log('Creating deduction types...');
    
    const deductionTypes = [
      { deduction_code: 'GSIS', name: 'GSIS Premium', calculation_method: 'PERCENTAGE', rate: 9.0, applies_to: 'ALL', is_mandatory: true },
      { deduction_code: 'PHIC', name: 'PhilHealth', calculation_method: 'PERCENTAGE', rate: 2.5, applies_to: 'ALL', is_mandatory: true },
      { deduction_code: 'HDMF', name: 'Pag-IBIG', calculation_method: 'FIXED', fixed_amount: 200, applies_to: 'ALL', is_mandatory: true },
      { deduction_code: 'WTAX', name: 'Withholding Tax', calculation_method: 'FORMULA', applies_to: 'ALL', is_mandatory: true },
      { deduction_code: 'LOAN', name: 'Salary Loan', calculation_method: 'FIXED', applies_to: 'INDIVIDUAL', is_mandatory: false },
      { deduction_code: 'COOP', name: 'Cooperative Contribution', calculation_method: 'FIXED', fixed_amount: 500, applies_to: 'INDIVIDUAL', is_mandatory: false }
    ];
    
    for (const dt of deductionTypes) {
      await pool.query(
        `INSERT INTO deduction_types (deduction_code, name, calculation_method, rate, fixed_amount, applies_to, is_mandatory, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (deduction_code) DO NOTHING`,
        [dt.deduction_code, dt.name, dt.calculation_method, dt.rate || null, dt.fixed_amount || null, dt.applies_to, dt.is_mandatory, true]
      );
    }
    
    console.log(`✓ Created ${deductionTypes.length} deduction types.\n`);

    // ============================================================================
    // STEP 8.1: CREATE EARNING TYPES (baseline)
    // ============================================================================
    console.log('Creating earning types...');

    const earningTypes = [
      { earning_code: 'rice', name: 'Rice Subsidy', calculation_method: 'FIXED', fixed_amount: 1500, applies_to: 'ALL', is_taxable: false, is_active: true },
      { earning_code: 'transportation', name: 'Transportation Allowance', calculation_method: 'FIXED', fixed_amount: 800, applies_to: 'ALL', is_taxable: true, is_active: true },
    ];

    for (const et of earningTypes) {
      await pool.query(
        `INSERT INTO earning_types (earning_code, name, calculation_method, rate, fixed_amount, applies_to, is_taxable, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (earning_code) DO NOTHING`,
        [et.earning_code, et.name, et.calculation_method, et.rate || null, et.fixed_amount || null, et.applies_to, et.is_taxable, et.is_active]
      );
    }

    console.log(`✓ Created ${earningTypes.length} earning types.\n`);

    // ============================================================================
    // STEP 9: SKIP EMPLOYEE DEDUCTIONS (complex foreign key relationships)
    // ============================================================================
    console.log('Skipping employee deductions (can be added via UI)...\n');

    // ============================================================================
    // STEP 10: CREATE TRAINING RECORDS
    // ============================================================================
    console.log('Creating training records...');
    
    const trainings = [
      {
        emp_id: 'PCGG-2024-001',
        title: 'Legal Research and Writing',
        provider: 'Philippine Judicial Academy',
        type: 'Certificate',
        date_completed: '2024-06-15',
        hours: 40,
        certificate_no: 'PJA-2024-001',
        status: 'Verified'
      },
      {
        emp_id: 'PCGG-2024-002',
        title: 'HR Management Best Practices',
        provider: 'Civil Service Commission',
        type: 'Certificate',
        date_completed: '2024-08-20',
        hours: 24,
        certificate_no: 'CSC-HR-2024-045',
        status: 'Verified'
      },
      {
        emp_id: 'PCGG-2024-011',
        title: 'Cybersecurity Fundamentals',
        provider: 'DICT',
        type: 'Certificate',
        date_completed: '2024-09-10',
        hours: 32,
        certificate_no: 'DICT-CS-2024-089',
        status: 'Verified'
      },
      {
        emp_id: 'PCGG-2024-003',
        title: 'Payroll Processing and Compliance',
        provider: 'BIR',
        type: 'Certificate',
        date_completed: '2024-07-05',
        hours: 16,
        certificate_no: 'BIR-PP-2024-123',
        status: 'Verified'
      }
    ];
    
    let trCounter = 1;
    for (const tr of trainings) {
      await pool.query(
        `INSERT INTO training_records (training_id, emp_id, title, provider, type, date_completed, hours, certificate_no, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (training_id) DO NOTHING`,
        [
          `TR-${String(trCounter++).padStart(4, '0')}`,
          tr.emp_id,
          tr.title,
          tr.provider,
          tr.type,
          tr.date_completed,
          tr.hours,
          tr.certificate_no,
          tr.status
        ]
      );
    }
    
    console.log(`✓ Created ${trainings.length} training records.\n`);

    // ============================================================================
    // STEP 10.5: CREATE PROMOTION TRACKS
    // ============================================================================
    console.log('Creating promotion tracks...');
    
    const promotionTracks = [
      {
        req_id: 'PR-001',
        from_position_title: 'Legal Researcher',
        to_position_title: 'Division Chief',
        min_years_service: 3,
        min_training_hours: 40,
        required_certifications: ['Legal Research and Writing'],
        min_performance_rating: 'Very Satisfactory',
        education: "Bachelor's Degree in Law",
        eligibility: 'Career Service Professional'
      },
      {
        req_id: 'PR-002',
        from_position_title: 'Administrative Aide VI',
        to_position_title: 'Records Officer II',
        min_years_service: 2,
        min_training_hours: 16,
        required_certifications: [],
        min_performance_rating: 'Satisfactory',
        education: 'High School Graduate',
        eligibility: 'Career Service Sub-Professional'
      },
      {
        req_id: 'PR-003',
        from_position_title: 'IT Officer I',
        to_position_title: 'IT Officer II',
        min_years_service: 3,
        min_training_hours: 32,
        required_certifications: ['Cybersecurity Fundamentals'],
        min_performance_rating: 'Very Satisfactory',
        education: "Bachelor's Degree in IT/CS",
        eligibility: 'Career Service Professional'
      },
      {
        req_id: 'PR-004',
        from_position_title: 'Payroll Officer II',
        to_position_title: 'Department Head',
        min_years_service: 3,
        min_training_hours: 24,
        required_certifications: ['Payroll Processing and Compliance'],
        min_performance_rating: 'Very Satisfactory',
        education: "Bachelor's Degree in Accounting",
        eligibility: 'Career Service Professional'
      },
      {
        req_id: 'PR-005',
        from_position_title: 'HR Officer III',
        to_position_title: 'Department Head',
        min_years_service: 4,
        min_training_hours: 40,
        required_certifications: ['HR Management Best Practices'],
        min_performance_rating: 'Very Satisfactory',
        education: "Bachelor's Degree in HR Management",
        eligibility: 'Career Service Professional'
      }
    ];
    
    for (const track of promotionTracks) {
      // Get position IDs from position titles
      const fromPosResult = await pool.query(
        'SELECT id FROM positions WHERE title = $1',
        [track.from_position_title]
      );
      
      const toPosResult = await pool.query(
        'SELECT id FROM positions WHERE title = $1',
        [track.to_position_title]
      );
      
      if (fromPosResult.rows.length === 0) {
        console.log(`  ⚠ Skipping track ${track.req_id}: Position "${track.from_position_title}" not found`);
        continue;
      }
      
      if (toPosResult.rows.length === 0) {
        console.log(`  ⚠ Skipping track ${track.req_id}: Position "${track.to_position_title}" not found`);
        continue;
      }
      
      const from_position_id = fromPosResult.rows[0].id;
      const to_position_id = toPosResult.rows[0].id;
      
      await pool.query(
        `INSERT INTO promotion_requirements (req_id, from_position_id, to_position_id, min_years_service, 
         min_training_hours, required_certifications, min_performance_rating, education, eligibility)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (req_id) DO NOTHING`,
        [
          track.req_id,
          from_position_id,
          to_position_id,
          track.min_years_service,
          track.min_training_hours,
          JSON.stringify(track.required_certifications),
          track.min_performance_rating,
          track.education,
          track.eligibility
        ]
      );
    }
    
    console.log(`✓ Created ${promotionTracks.length} promotion tracks.\n`);

    // ============================================================================
    // STEP 11: SKIP ADMINISTRATIVE CASES (can be added via UI)
    // ============================================================================
    console.log('Skipping administrative cases (can be added via UI)...\n');

    // ============================================================================
    // STEP 12: CREATE AUDIT TRAIL ENTRIES
    // ============================================================================
    console.log('Creating audit trail entries...');
    
    const auditEntries = [
      { emp_id: 'PCGG-2024-000', action: 'System Login', entity_type: 'System', entity_id: 'Dashboard', performed_by: 'PCGG-2024-000' },
      { emp_id: 'PCGG-2024-010', action: 'Employee Updated', entity_type: 'Employee', entity_id: 'PCGG-2024-010', performed_by: 'PCGG-2024-002' },
      { emp_id: null, action: 'Payroll Generated', entity_type: 'Payroll', entity_id: 'November 2024', performed_by: 'PCGG-2024-003' },
      { emp_id: 'PCGG-2024-001', action: 'Leave Approved', entity_type: 'Leave', entity_id: 'LR-100', performed_by: 'PCGG-2024-004' },
      { emp_id: null, action: 'Announcement Created', entity_type: 'Announcement', entity_id: 'ANN-002', performed_by: 'PCGG-2024-002' }
    ];
    
    for (const entry of auditEntries) {
      await pool.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [entry.emp_id, entry.action, entry.entity_type, entry.entity_id, entry.performed_by, new Date(Date.now() - Math.random() * 86400000 * 7)]
      );
    }
    
    console.log(`✓ Created ${auditEntries.length} audit trail entries.\n`);

    // ============================================================================
    // SUMMARY
    // ============================================================================
    console.log('========================================');
    console.log('PRESENTATION DATA SEEDING COMPLETE');
    console.log('========================================');
    console.log(`  Additional Employees:     ${newEmployees.length}`);
    console.log(`  Attendance Records:       ${attendanceRecords.length}`);
    console.log(`  Leave Requests:           ${leaveRequests.length}`);
    console.log(`  Announcements:            ${announcements.length}`);
    console.log(`  Holidays:                 ${holidays.length}`);
    console.log(`  Cost Centers:             ${costCenters.length}`);
    console.log(`  Deduction Types:          ${deductionTypes.length}`);
    console.log(`  Training Records:         ${trainings.length}`);
    console.log(`  Promotion Tracks:         ${promotionTracks.length}`);
    console.log(`  Audit Trail Entries:      ${auditEntries.length}`);
    console.log('\n✓ Database populated with comprehensive presentation data!');
    console.log('\nYou can now showcase all features of the HRIS system.');
    console.log('\n📊 Promotion Assessment is now functional with sample tracks!\n');

  } catch (err) {
    console.error('\n❌ Error:', err.message);
    console.error(err.stack);
    throw err;
  } finally {
    await pool.end();
  }
};

seedPresentationData();
