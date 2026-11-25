const assert = require('node:assert/strict');
const { Client } = require('pg');
const { buildAttendanceRecord, seedDummyAttendance, FROM, TO, SOURCE } = require('./seed-dummy-attendance');

function checkGeneration() {
  for (const shift of [{}, {
    shift_type: 'FLEXI', time_in: '10:00:00', time_out: '17:00:00',
    flexi_window_start: '07:00:00', required_hours: 8, break_duration: 60,
  }]) {
    const records = [];
    for (let employee = 0; employee < 22; employee++) {
      for (let day = 2; day <= 20; day++) {
        const date = `2026-11-${String(day).padStart(2, '0')}`;
        if (new Date(`${date}T00:00:00Z`).getUTCDay() % 6 === 0) continue;
        records.push(buildAttendanceRecord(`DEMO-${employee}`, date, shift));
      }
    }
    const normal = records.filter(row => row.kind === 'normal');
    assert(normal.length / records.length >= 0.8 && normal.length / records.length <= 0.95);
    assert.equal(new Set(records.map(row => row.log_id)).size, records.length);
    for (const kind of ['late', 'early', 'absent']) assert(records.some(row => row.kind === kind));
    const mins = time => time.split(':').reduce((hours, minutes) => hours * 60 + Number(minutes));
    for (const record of records) {
      assert(record.log_id.length <= 20);
      if (record.kind === 'absent') {
        assert.equal(record.status, 'Absent');
        assert.equal(record.time_in, null);
        assert.equal(record.time_out, null);
        continue;
      }
      const start = mins(record.time_in);
      const end = mins(record.time_out);
      assert(end > start && end < 1440);
      assert.equal(record.status, record.kind === 'late' ? 'Late' : 'Present');
      if (shift.shift_type === 'FLEXI') {
        assert.equal(start > 600, record.kind === 'late');
        assert.equal(end - start - 60 < 480, record.kind === 'early');
      } else {
        assert.equal(start > 490, record.kind === 'late');
        assert.equal(end < 1020, record.kind === 'early');
      }
    }
    assert(new Set(normal.map(row => row.time_in)).size > 15);
    assert.deepEqual(records[0], buildAttendanceRecord(records[0].emp_id, records[0].date, shift));
  }
  assert.throws(() => buildAttendanceRecord('DEMO-FAIL', FROM, {
    shift_type: 'FLEXI', time_in: '23:00', flexi_window_start: '22:00', required_hours: 8,
  }), /overnight/);
}

async function checkIntegration() {
  const client = new Client({ connectionString: process.env.MIGRATION_TEST_DATABASE_URL });
  await client.connect();
  const previous = process.env.CONFIRM_DUMMY_ATTENDANCE;
  try {
    assert.match((await client.query('SELECT current_database() AS name')).rows[0].name,
      /^attendance_demo_test_[a-f0-9]+$/);
    assert.equal((await client.query('SELECT count(*)::int AS n FROM employees')).rows[0].n, 0);
    await client.query(`
      INSERT INTO employees(emp_id,first_name,last_name,status,date_hired) VALUES
        ('DEMO-A','Synthetic','One','Active','2024-01-01'),
        ('DEMO-B','Synthetic','Two','Active','2024-01-01'),
        ('DEMO-INACTIVE','Synthetic','Three','Inactive','2024-01-01'),
        ('DEMO-NEW','Synthetic','Four','Active','2026-11-18');
      INSERT INTO shift_templates(shift_name,shift_code,time_in,time_out,shift_type,flexi_window_start)
        VALUES ('Demo flexi','DEMO-F','10:00','17:00','FLEXI','07:00');
      INSERT INTO employee_shifts(emp_id,shift_id,effective_date)
        SELECT 'DEMO-B',id,'2026-11-10' FROM shift_templates WHERE shift_code='DEMO-F';
      INSERT INTO attendance(log_id,emp_id,date,time_in,time_out,status,source,archived_at)
        VALUES ('EXISTING-DEMO','DEMO-A','2026-11-02','08:00','17:00','Present','Existing synthetic',NOW());
      INSERT INTO holidays(holiday_date,holiday_name,holiday_type) VALUES
        ('2026-11-03','Synthetic non-working day','Special Non-Working Holiday'),
        ('2026-11-04','Synthetic working holiday','Special Working Holiday');
      INSERT INTO work_suspensions(suspension_date,suspension_type,reason,affected_areas)
        VALUES ('2026-11-05','Other','Synthetic suspension','All offices');
      INSERT INTO leave_requests(leave_id,emp_id,leave_type,start_date,end_date,days,reason,status)
        VALUES ('DEMO-LEAVE','DEMO-B','Vacation Leave','2026-11-06','2026-11-06',1,'Synthetic leave','Approved');
    `);
    const originals = (await client.query('SELECT to_jsonb(a) AS record FROM attendance a ORDER BY id')).rows;
    const employees = (await client.query('SELECT to_jsonb(e) AS record FROM employees e ORDER BY emp_id')).rows;
    delete process.env.CONFIRM_DUMMY_ATTENDANCE;
    await assert.rejects(seedDummyAttendance(client), /confirmation is required/);
    process.env.CONFIRM_DUMMY_ATTENDANCE = 'fictional-data-only';
    assert.equal((await seedDummyAttendance(client)).added, 27);
    assert.equal((await seedDummyAttendance(client)).added, 0);
    assert.deepEqual((await client.query('SELECT to_jsonb(e) AS record FROM employees e ORDER BY emp_id')).rows, employees);
    assert.deepEqual((await client.query('SELECT to_jsonb(a) AS record FROM attendance a WHERE source<>$1 ORDER BY id', [SOURCE])).rows, originals);
    const rows = (await client.query('SELECT emp_id,date::text AS date FROM attendance WHERE source=$1', [SOURCE])).rows;
    assert(rows.every(row => row.emp_id !== 'DEMO-INACTIVE' && row.date >= FROM && row.date <= TO));
    assert(rows.every(row => !['2026-11-03', '2026-11-05'].includes(row.date)));
    assert(!rows.some(row => row.emp_id === 'DEMO-B' && row.date === '2026-11-06'));
    assert(rows.some(row => row.date === '2026-11-04'));
    assert(rows.filter(row => row.emp_id === 'DEMO-NEW').every(row => row.date >= '2026-11-18'));
    await client.query(`
      INSERT INTO employees(emp_id,first_name,last_name,status) VALUES
        ('DEMO-ROLLBACK','Synthetic','Rollback','Active'),('ZZZ-FAIL','Synthetic','Failure','Active');
      INSERT INTO shift_templates(shift_name,shift_code,time_in,time_out,shift_type,flexi_window_start)
        VALUES ('Unsupported overnight','DEMO-BAD','23:00','08:00','FLEXI','22:00');
      INSERT INTO employee_shifts(emp_id,shift_id,effective_date)
        SELECT 'ZZZ-FAIL',id,'2026-01-01' FROM shift_templates WHERE shift_code='DEMO-BAD';
    `);
    await assert.rejects(seedDummyAttendance(client), /overnight/);
    assert.equal((await client.query('SELECT count(*)::int AS n FROM attendance')).rows[0].n, 28);
    console.log('Attendance integration passed: additive records, repeat safety, calendar/leave/hire exclusions, preserved employees and rollback.');
  } finally {
    if (previous === undefined) delete process.env.CONFIRM_DUMMY_ATTENDANCE;
    else process.env.CONFIRM_DUMMY_ATTENDANCE = previous;
    await client.end();
  }
}

if (typeof test === 'function') {
  test('generates mostly normal, varied attendance consistent with fixed and flexi shifts', checkGeneration);
  const integration = process.env.MIGRATION_TEST_DATABASE_URL ? test : test.skip;
  integration('adds only eligible attendance without overwriting records and rolls back failures', checkIntegration);
} else {
  checkGeneration();
  checkIntegration().catch(error => { console.error(error.message); process.exitCode = 1; });
}
