/**
 * Generates a sample ZKTeco-format Excel file using real employees from the database.
 * Output: public/zkteco_sample_export.xlsx
 *
 * This file serves two purposes:
 * 1. Shows HR what the expected import format looks like with real employee data
 * 2. Shows which biometric_id each employee has (so they can verify against the device)
 */
const XLSX = require('xlsx');
const pool = require('../db');
const path = require('path');
const fs   = require('fs');

async function main() {
  const result = await pool.query(`
    SELECT emp_id, biometric_id, first_name, last_name, department, status
    FROM employees
    WHERE status = 'Active'
    ORDER BY biometric_id ASC NULLS LAST, last_name ASC
  `);

  const employees = result.rows;

  if (employees.length === 0) {
    console.log('No active employees found.');
    process.exit(1);
  }

  console.log(`\nGenerating sample for ${employees.length} active employees:\n`);
  employees.forEach(e => {
    const bioId = e.biometric_id || '⚠️  NOT SET';
    console.log(`  ${String(bioId).padEnd(8)} ${e.emp_id.padEnd(18)} ${e.first_name} ${e.last_name}`);
  });

  // ── Build sample rows ──────────────────────────────────────────────────────
  // Generate 3 sample days for each employee — exactly as the ZKTeco machine exports
  const sampleDates = [
    { date: '02/05/2026', weekday: 'Saturday' },
    { date: '03/05/2026', weekday: 'Sunday'   },
    { date: '05/05/2026', weekday: 'Monday'   },
  ];

  // Exact ZKTeco column headers — do not add or remove columns
  const headers = [
    'Employee ID',
    'First Name',
    'Date',
    'Weekday',
    'Timetable',
    'Clock In',
    'Clock Out',
    'Total Hours',
    'Worked Hours',
    'Break Total Hours',
    'Rule Total OT',
    'Total Leaves',
  ];

  const rows = [headers];

  employees.forEach(emp => {
    const deviceId  = emp.biometric_id || '?';
    const firstName = emp.first_name;

    sampleDates.forEach(({ date, weekday }) => {
      const isWeekend = weekday === 'Saturday' || weekday === 'Sunday';

      if (isWeekend) {
        // Weekends: machine records clock-in/out if they worked, otherwise all blank
        // The machine does NOT put "1" in Total Leaves for weekends — that's a rest day, not a leave
        const worked = Math.random() > 0.8; // ~20% chance worked on weekend
        rows.push([
          deviceId,
          firstName,
          date,
          weekday,
          '',                              // No timetable on weekends
          worked ? '07:30:00' : '',        // Clock In
          worked ? '12:00:00' : '',        // Clock Out
          worked ? '04:30' : '',           // Total Hours
          worked ? '04:30' : '',           // Worked Hours
          '',                              // Break Total Hours
          '',                              // Rule Total OT
          '',                              // Total Leaves — blank on weekends (it's a rest day, not a leave)
        ]);
      } else {
        // Weekday: present, late, or absent
        const rand   = Math.random();
        const absent = rand < 0.05;
        const late   = !absent && rand < 0.15;

        const inHour   = late ? 10 : 7 + Math.floor(Math.random() * 3);
        const inMin    = String(Math.floor(Math.random() * 60)).padStart(2, '0');
        const outHour  = 17 + Math.floor(Math.random() * 2);
        const outMin   = String(Math.floor(Math.random() * 60)).padStart(2, '0');
        const clockIn  = absent ? '' : `${String(inHour).padStart(2, '0')}:${inMin}:00`;
        const clockOut = absent ? '' : `${outHour}:${outMin}:00`;

        rows.push([
          deviceId,
          firstName,
          date,
          weekday,
          'Regular Day',
          clockIn,
          clockOut,
          absent ? '' : '08:00',
          absent ? '' : '08:00',
          absent ? '' : '01:00',
          '',
          absent ? '1' : '',  // Total Leaves = 1 only on a scheduled workday with no clock-in
        ]);
      }
    });
  });

  // ── Write Excel file — single sheet, exactly like the machine export ───────
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(rows);

  ws['!cols'] = [
    { wch: 12 }, { wch: 16 }, { wch: 14 }, { wch: 12 },
    { wch: 20 }, { wch: 12 }, { wch: 12 }, { wch: 12 },
    { wch: 14 }, { wch: 16 }, { wch: 14 }, { wch: 14 },
  ];

  // Single sheet — exactly what the machine produces
  XLSX.utils.book_append_sheet(wb, ws, 'Attendance Report');

  const outPath = path.join(__dirname, '../../public/zkteco_sample_export.xlsx');
  XLSX.writeFile(wb, outPath);

  console.log(`\n✅ Sample file written to: public/zkteco_sample_export.xlsx`);
  console.log('   Single sheet, exact ZKTeco machine export format.');
  console.log('   Weekends have blank Total Leaves (rest day, not a leave).');
  console.log('   Weekdays have Total Leaves = 1 only when the employee was absent on a scheduled day.\n');

  process.exit(0);
}

main().catch(e => { console.error(e.message); process.exit(1); });
