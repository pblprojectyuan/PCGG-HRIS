/**
 * Payroll Validation Setup
 * 
 * Inserts controlled attendance and leave data for 4 test scenarios
 * using real employees, then prints the expected payroll numbers
 * so you can compare against what the system computes.
 * 
 * Test period: 2026-06-01 to 2026-06-15 (first half of June)
 * Working days in this period: Mon Jun 1 – Mon Jun 15 = 11 working days
 * (Excluding Sat Jun 6, Sun Jun 7, Sat Jun 13, Sun Jun 14)
 * 
 * Run: node server/utils/payroll-validation-setup.js
 */
const pool = require('../db');

const PERIOD_START = '2026-06-01';
const PERIOD_END   = '2026-06-15';

// Working days in Jun 1–15 (no holidays assumed)
const WORKING_DAYS = [
  '2026-06-01', // Mon
  '2026-06-02', // Tue
  '2026-06-03', // Wed
  '2026-06-04', // Thu
  '2026-06-05', // Fri
  // Sat Jun 6, Sun Jun 7 — skip
  '2026-06-08', // Mon
  '2026-06-09', // Tue
  '2026-06-10', // Wed
  '2026-06-11', // Thu
  '2026-06-12', // Fri
  // Sat Jun 13, Sun Jun 14 — skip
  '2026-06-15', // Mon
];
// Total: 11 working days

async function main() {
  // ── Load employees ──────────────────────────────────────────────────────────
  const empResult = await pool.query(`
    SELECT e.emp_id, e.first_name, e.last_name, e.employee_type,
           sg.grade, sg.step, sg.monthly_salary,
           lb.vacation_leave, lb.sick_leave
    FROM employees e
    JOIN salary_grades sg ON sg.id = e.salary_grade_id
    LEFT JOIN leave_balances lb ON lb.emp_id = e.emp_id
    WHERE e.status = 'Active'
    ORDER BY e.emp_id
    LIMIT 4
  `);

  const [emp1, emp2, emp3, emp4] = empResult.rows;

  console.log('\n=== PAYROLL VALIDATION TEST SETUP ===');
  console.log(`Period: ${PERIOD_START} to ${PERIOD_END} (11 working days)\n`);
  console.log('Test employees:');
  empResult.rows.forEach((e, i) => {
    console.log(`  Scenario ${i+1}: ${e.emp_id} — ${e.first_name} ${e.last_name} (${e.employee_type})`);
    console.log(`    SG ${e.grade} Step ${e.step} | Monthly: ₱${parseFloat(e.monthly_salary).toLocaleString()}`);
    console.log(`    Leave credits: VL=${e.vacation_leave} SL=${e.sick_leave}`);
  });

  // ── Clear existing test data for this period ────────────────────────────────
  console.log('\nClearing existing attendance for test period...');
  for (const emp of empResult.rows) {
    await pool.query(
      `DELETE FROM attendance WHERE emp_id = $1 AND date >= $2 AND date <= $3`,
      [emp.emp_id, PERIOD_START, PERIOD_END]
    );
    await pool.query(
      `DELETE FROM leave_requests WHERE emp_id = $1 AND start_date >= $2 AND end_date <= $3`,
      [emp.emp_id, PERIOD_START, PERIOD_END]
    );
  }

  // ══════════════════════════════════════════════════════════════════════════
  // SCENARIO 1: Perfect attendance — no late, no undertime, no absence
  // Expected: zero deductions from attendance
  // ══════════════════════════════════════════════════════════════════════════
  console.log('\n--- SCENARIO 1: Perfect Attendance ---');
  console.log(`Employee: ${emp1.first_name} ${emp1.last_name} (${emp1.emp_id})`);
  const sal1 = parseFloat(emp1.monthly_salary);
  const semi1 = sal1 / 2;
  console.log(`Monthly: ₱${sal1.toLocaleString()} | Semi-monthly basic: ₱${semi1.toLocaleString()}`);
  console.log('Attendance: All 11 days present, clocked in 08:00, clocked out 17:00');
  console.log('Expected late deduction:      ₱0.00');
  console.log('Expected undertime deduction: ₱0.00');
  console.log('Expected LWOP deduction:      ₱0.00');

  for (const date of WORKING_DAYS) {
    const logId = `VALTEST1${date.replace(/-/g,'')}`;
    await pool.query(
      `INSERT INTO attendance (log_id, emp_id, date, time_in, time_out, status, source)
       VALUES ($1,$2,$3,'08:00','17:00','Present','Validation Test')
       ON CONFLICT DO NOTHING`,
      [logId, emp1.emp_id, date]
    );
  }

  // ══════════════════════════════════════════════════════════════════════════
  // SCENARIO 2: Late arrivals
  // Day 1: 30 min late (10:30 on flexi = 30 min late)
  // Day 2: 15 min late (10:15 on flexi = 15 min late)
  // Day 3–11: on time
  // ══════════════════════════════════════════════════════════════════════════
  console.log('\n--- SCENARIO 2: Late Arrivals ---');
  console.log(`Employee: ${emp2.first_name} ${emp2.last_name} (${emp2.emp_id})`);
  const sal2 = parseFloat(emp2.monthly_salary);
  const hourlyRate2 = sal2 / 22 / 8;
  const lateMin2 = 30 + 15; // 45 total late minutes
  const lateDeduction2 = Math.round(hourlyRate2 * (lateMin2 / 60) * 100) / 100;
  console.log(`Monthly: ₱${sal2.toLocaleString()}`);
  console.log(`Hourly rate: ₱${sal2}/22/8 = ₱${hourlyRate2.toFixed(4)}/min`);
  console.log(`Day 1 (${WORKING_DAYS[0]}): Clock in 10:30 → 30 min late`);
  console.log(`Day 2 (${WORKING_DAYS[1]}): Clock in 10:15 → 15 min late`);
  console.log(`Days 3–11: On time (08:30 clock-in, within flexi window)`);
  console.log(`Total late: 45 minutes`);
  console.log(`Expected late deduction: ₱${sal2}/22/8 × (45/60) = ₱${lateDeduction2.toFixed(2)}`);
  console.log('Expected undertime deduction: ₱0.00');
  console.log('Expected LWOP deduction:      ₱0.00');

  const scenario2Times = [
    { date: WORKING_DAYS[0], timeIn: '10:30', timeOut: '19:30', status: 'Late' },
    { date: WORKING_DAYS[1], timeIn: '10:15', timeOut: '19:15', status: 'Late' },
    ...WORKING_DAYS.slice(2).map(d => ({ date: d, timeIn: '08:30', timeOut: '17:30', status: 'Present' })),
  ];
  for (const r of scenario2Times) {
    const logId = `VALTEST2${r.date.replace(/-/g,'')}`;
    await pool.query(
      `INSERT INTO attendance (log_id, emp_id, date, time_in, time_out, status, source)
       VALUES ($1,$2,$3,$4,$5,$6,'Validation Test')
       ON CONFLICT DO NOTHING`,
      [logId, emp2.emp_id, r.date, r.timeIn, r.timeOut, r.status]
    );
  }

  // ══════════════════════════════════════════════════════════════════════════
  // SCENARIO 3: Undertime + 1 absent day (LWOP — no leave credits used)
  // Day 1: Left at 15:00 (clocked in 08:00, out 15:00 = 6h net after 1h break = 2h undertime)
  // Day 5: Absent (no leave request filed → LWOP)
  // Days 2–4, 6–11: Normal
  // ══════════════════════════════════════════════════════════════════════════
  console.log('\n--- SCENARIO 3: Undertime + Absent (LWOP) ---');
  console.log(`Employee: ${emp3.first_name} ${emp3.last_name} (${emp3.emp_id})`);
  const sal3 = parseFloat(emp3.monthly_salary);
  const hourlyRate3 = sal3 / 22 / 8;
  const dailyRate3  = sal3 / 22;
  // Undertime: clocked in 08:00, out 15:00, break 60min → worked 6h → undertime = 2h = 120 min
  const undertimeMin3 = 120;
  const undertimeDed3 = Math.round(hourlyRate3 * (undertimeMin3 / 60) * 100) / 100;
  const lwopDed3 = Math.round(dailyRate3 * 100) / 100;
  console.log(`Monthly: ₱${sal3.toLocaleString()}`);
  console.log(`Day 1 (${WORKING_DAYS[0]}): Clock in 08:00, out 15:00 → worked 6h (after 1h break) → 2h undertime`);
  console.log(`Day 5 (${WORKING_DAYS[4]}): Absent, no leave filed → LWOP`);
  console.log(`Expected undertime deduction: ₱${sal3}/22/8 × 2 = ₱${undertimeDed3.toFixed(2)}`);
  console.log(`Expected LWOP deduction:      ₱${sal3}/22 × 1 = ₱${lwopDed3.toFixed(2)}`);
  console.log('Expected late deduction:      ₱0.00');

  const scenario3Times = WORKING_DAYS.map((date, i) => {
    if (i === 0) return { date, timeIn: '08:00', timeOut: '15:00', status: 'Present' };
    if (i === 4) return { date, timeIn: null, timeOut: null, status: 'Absent' };
    return { date, timeIn: '08:00', timeOut: '17:00', status: 'Present' };
  });
  for (const r of scenario3Times) {
    const logId = `VALTEST3${r.date.replace(/-/g,'')}`;
    await pool.query(
      `INSERT INTO attendance (log_id, emp_id, date, time_in, time_out, status, source)
       VALUES ($1,$2,$3,$4,$5,$6,'Validation Test')
       ON CONFLICT DO NOTHING`,
      [logId, emp3.emp_id, r.date, r.timeIn, r.timeOut, r.status]
    );
  }

  // ══════════════════════════════════════════════════════════════════════════
  // SCENARIO 4: Approved leave (with credits) — no LWOP
  // Day 3–4: Vacation Leave (2 days), approved with pay
  // Day 5: Absent, no leave → LWOP
  // Days 1–2, 6–11: Normal
  // ══════════════════════════════════════════════════════════════════════════
  console.log('\n--- SCENARIO 4: Approved Leave (with credits) + 1 LWOP ---');
  console.log(`Employee: ${emp4.first_name} ${emp4.last_name} (${emp4.emp_id})`);
  const sal4 = parseFloat(emp4.monthly_salary);
  const dailyRate4 = sal4 / 22;
  console.log(`Monthly: ₱${sal4.toLocaleString()}`);
  console.log(`Days 3–4 (${WORKING_DAYS[2]}–${WORKING_DAYS[3]}): Vacation Leave, approved with pay`);
  console.log(`  → Leave credits deducted from balance, NO salary deduction`);
  console.log(`Day 5 (${WORKING_DAYS[4]}): Absent, no leave filed → LWOP`);
  console.log(`Expected LWOP deduction:      ₱${sal4}/22 × 1 = ₱${dailyRate4.toFixed(2)}`);
  console.log('Expected late deduction:      ₱0.00');
  console.log('Expected undertime deduction: ₱0.00');
  console.log('NOTE: Leave days (3–4) should NOT appear as LWOP — they are approved with pay');

  // Insert attendance for scenario 4
  const scenario4Times = WORKING_DAYS.map((date, i) => {
    if (i === 2 || i === 3) return { date, timeIn: null, timeOut: null, status: 'Absent' }; // on leave
    if (i === 4)            return { date, timeIn: null, timeOut: null, status: 'Absent' }; // LWOP
    return { date, timeIn: '08:00', timeOut: '17:00', status: 'Present' };
  });
  for (const r of scenario4Times) {
    const logId = `VALTEST4${r.date.replace(/-/g,'')}`;
    await pool.query(
      `INSERT INTO attendance (log_id, emp_id, date, time_in, time_out, status, source)
       VALUES ($1,$2,$3,$4,$5,$6,'Validation Test')
       ON CONFLICT DO NOTHING`,
      [logId, emp4.emp_id, r.date, r.timeIn, r.timeOut, r.status]
    );
  }

  // Insert approved leave request for scenario 4 (days 3–4)
  const leaveId = `LVVAL4${Date.now().toString().slice(-8)}`;
  await pool.query(
    `INSERT INTO leave_requests 
     (leave_id, emp_id, office_department, position_at_filing, salary_at_filing,
      leave_type, start_date, end_date, days, reason, status,
      approved_by, approved_date, hr_action, date_filed)
     VALUES ($1,$2,$3,$4,$5,'Vacation Leave',$6,$7,2,'Validation test leave','Approved',
             $8,CURRENT_DATE,$9,CURRENT_DATE)`,
    [
      leaveId,
      emp4.emp_id,
      emp4.department || 'Test',
      emp4.position || 'Test',
      sal4,
      WORKING_DAYS[2],
      WORKING_DAYS[3],
      emp4.emp_id,
      JSON.stringify({
        as_of_date: PERIOD_START,
        vl_earned: parseFloat(emp4.vacation_leave || 15),
        vl_less: 2,
        vl_balance: Math.max(0, parseFloat(emp4.vacation_leave || 15) - 2),
        sl_earned: parseFloat(emp4.sick_leave || 15),
        sl_less: 0,
        sl_balance: parseFloat(emp4.sick_leave || 15),
        recommendation: 'For approval',
        approved_days_with_pay: 2,
        approved_days_without_pay: 0,
        approved_days_others: 0,
        approved_days_others_specify: '',
        disapproval_reason: '',
      })
    ]
  );

  // ── Summary ─────────────────────────────────────────────────────────────────
  console.log('\n=== SETUP COMPLETE ===');
  console.log('\nNext steps:');
  console.log('1. Go to Payroll → Generate Payroll');
  console.log(`2. Set period: ${PERIOD_START} to ${PERIOD_END}`);
  console.log('3. Click Preview Payroll');
  console.log('4. Compare each employee\'s computed deductions against the expected values above');
  console.log('\nWhat to check per scenario:');
  console.log(`  Scenario 1 (${emp1.emp_id} ${emp1.first_name}): Late=₱0, Undertime=₱0, LWOP=₱0`);
  console.log(`  Scenario 2 (${emp2.emp_id} ${emp2.first_name}): Late=₱${lateDeduction2.toFixed(2)}, Undertime=₱0, LWOP=₱0`);
  console.log(`  Scenario 3 (${emp3.emp_id} ${emp3.first_name}): Late=₱0, Undertime=₱${undertimeDed3.toFixed(2)}, LWOP=₱${lwopDed3.toFixed(2)}`);
  console.log(`  Scenario 4 (${emp4.emp_id} ${emp4.first_name}): Late=₱0, Undertime=₱0, LWOP=₱${dailyRate4.toFixed(2)} (leave days NOT counted as LWOP)`);
  console.log('\nAlso check:');
  console.log('  - Scenario 4: Leave balance should show VL reduced by 2 days');
  console.log('  - Scenario 4: The 2 leave days should NOT appear in LWOP');
  console.log('  - All scenarios: SSS, PhilHealth, Pag-IBIG should be computed from monthly salary');
  console.log('  - All scenarios: Basic pay = monthly_salary / 2 (semi-monthly)');
  console.log('  - All scenarios: Allowances = Rice ₱1,500 + Transportation ₱800 = ₱2,300\n');

  process.exit(0);
}

main().catch(e => { console.error(e.message); process.exit(1); });
