require('./utils/dev-only-guard').assertDevOnly(module, __filename); // dev-only: refuses production/non-local DBs
/**
 * Seed Script: 10 Test Regular Employees
 * 
 * Adds 10 regular employees with realistic PCGG data.
 * Safe to run multiple times — uses ON CONFLICT DO NOTHING.
 * 
 * Run: node server/seed-test-employees.js
 */
const pool = require('./db');
const bcrypt = require('bcrypt');

const SALT_ROUNDS = 10;

const employees = [
  {
    emp_id: 'PCGG-2024-011',
    biometric_id: 111,
    first_name: 'Jose',
    last_name: 'Reyes',
    email: 'jose.reyes@pcgg.gov.ph',
    password: 'pcgg1234',
    role: 'Regular Employee',
    department: 'Finance',
    position: 'Budget Officer I',
    status: 'Active',
    date_hired: '2021-06-01',
    salary: 27000.00,
    leave_balances: { vacation_leave: 12.0, sick_leave: 15.0 },
  },
  {
    emp_id: 'PCGG-2024-012',
    biometric_id: 112,
    first_name: 'Ana',
    last_name: 'Villanueva',
    email: 'ana.villanueva@pcgg.gov.ph',
    password: 'pcgg1234',
    role: 'Regular Employee',
    department: 'Legal',
    position: 'Legal Officer I',
    status: 'Active',
    date_hired: '2020-09-14',
    salary: 32000.00,
    leave_balances: { vacation_leave: 15.0, sick_leave: 15.0 },
  },
  {
    emp_id: 'PCGG-2024-013',
    biometric_id: 113,
    first_name: 'Ramon',
    last_name: 'Castillo',
    email: 'ramon.castillo@pcgg.gov.ph',
    password: 'pcgg1234',
    role: 'Regular Employee',
    department: 'Administrative',
    position: 'Administrative Officer II',
    status: 'Active',
    date_hired: '2019-03-20',
    salary: 29500.00,
    leave_balances: { vacation_leave: 18.0, sick_leave: 15.0 },
  },
  {
    emp_id: 'PCGG-2024-014',
    biometric_id: 114,
    first_name: 'Liza',
    last_name: 'Mendoza',
    email: 'liza.mendoza@pcgg.gov.ph',
    password: 'pcgg1234',
    role: 'Regular Employee',
    department: 'Information Technology',
    position: 'Information Systems Analyst I',
    status: 'Active',
    date_hired: '2022-01-10',
    salary: 35000.00,
    leave_balances: { vacation_leave: 10.0, sick_leave: 15.0 },
  },
  {
    emp_id: 'PCGG-2024-015',
    biometric_id: 115,
    first_name: 'Carlo',
    last_name: 'Bautista',
    email: 'carlo.bautista@pcgg.gov.ph',
    password: 'pcgg1234',
    role: 'Regular Employee',
    department: 'Finance',
    position: 'Accountant I',
    status: 'Active',
    date_hired: '2021-11-08',
    salary: 30000.00,
    leave_balances: { vacation_leave: 11.0, sick_leave: 15.0 },
  },
  {
    emp_id: 'PCGG-2024-016',
    biometric_id: 116,
    first_name: 'Grace',
    last_name: 'Aquino',
    email: 'grace.aquino@pcgg.gov.ph',
    password: 'pcgg1234',
    role: 'Regular Employee',
    department: 'Human Resources',
    position: 'Human Resource Management Officer I',
    status: 'Active',
    date_hired: '2020-07-22',
    salary: 28500.00,
    leave_balances: { vacation_leave: 14.0, sick_leave: 15.0 },
  },
  {
    emp_id: 'PCGG-2024-017',
    biometric_id: 117,
    first_name: 'Mark',
    last_name: 'Torres',
    email: 'mark.torres@pcgg.gov.ph',
    password: 'pcgg1234',
    role: 'Regular Employee',
    department: 'Legal',
    position: 'Legal Researcher',
    status: 'Active',
    date_hired: '2023-02-15',
    salary: 26000.00,
    leave_balances: { vacation_leave: 8.0, sick_leave: 15.0 },
  },
  {
    emp_id: 'PCGG-2024-018',
    biometric_id: 118,
    first_name: 'Patricia',
    last_name: 'Gomez',
    email: 'patricia.gomez@pcgg.gov.ph',
    password: 'pcgg1234',
    role: 'Regular Employee',
    department: 'Administrative',
    position: 'Records Officer I',
    status: 'Active',
    date_hired: '2022-08-01',
    salary: 25000.00,
    leave_balances: { vacation_leave: 9.5, sick_leave: 15.0 },
  },
  {
    emp_id: 'PCGG-2024-019',
    biometric_id: 119,
    first_name: 'Eduardo',
    last_name: 'Flores',
    email: 'eduardo.flores@pcgg.gov.ph',
    password: 'pcgg1234',
    role: 'Regular Employee',
    department: 'Information Technology',
    position: 'Computer Programmer I',
    status: 'Active',
    date_hired: '2021-04-05',
    salary: 33000.00,
    leave_balances: { vacation_leave: 13.0, sick_leave: 15.0 },
  },
  {
    emp_id: 'PCGG-2024-020',
    biometric_id: 120,
    first_name: 'Rosario',
    last_name: 'Navarro',
    email: 'rosario.navarro@pcgg.gov.ph',
    password: 'pcgg1234',
    role: 'Regular Employee',
    department: 'Finance',
    position: 'Cashier I',
    status: 'Active',
    date_hired: '2020-05-18',
    salary: 26500.00,
    leave_balances: { vacation_leave: 16.0, sick_leave: 15.0 },
  },
];

const run = async () => {
  console.log('=== Seeding 10 Test Regular Employees ===\n');
  try {
    for (const emp of employees) {
      // Insert employee
      await pool.query(
        `INSERT INTO employees (emp_id, biometric_id, first_name, last_name, email, department, position, status, date_hired, salary)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (emp_id) DO NOTHING`,
        [emp.emp_id, emp.biometric_id, emp.first_name, emp.last_name, emp.email,
         emp.department, emp.position, emp.status, emp.date_hired, emp.salary]
      );

      // Insert user with hashed password
      const hash = await bcrypt.hash(emp.password, SALT_ROUNDS);
      await pool.query(
        `INSERT INTO users (emp_id, password_hash, role)
         VALUES ($1,$2,$3)
         ON CONFLICT (emp_id) DO NOTHING`,
        [emp.emp_id, hash, emp.role]
      );

      // Insert leave balances
      await pool.query(
        `INSERT INTO leave_balances (emp_id, vacation_leave, sick_leave)
         VALUES ($1,$2,$3)
         ON CONFLICT (emp_id) DO NOTHING`,
        [emp.emp_id, emp.leave_balances.vacation_leave, emp.leave_balances.sick_leave]
      );

      console.log(`  ✓ ${emp.emp_id} — ${emp.first_name} ${emp.last_name} (${emp.department})`);
    }

    console.log('\n=== Done! 10 employees added. ===');
    console.log('Login password for all: pcgg1234');
  } catch (err) {
    console.error('\nError:', err.message);
  } finally {
    await pool.end();
  }
};

run();
