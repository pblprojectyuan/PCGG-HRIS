const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { Pool } = require('pg');
const { createTimeClockService } = require('./time-clock-service');

async function checkIntegration() {
  const pool = new Pool({ connectionString: process.env.TIME_CLOCK_TEST_DATABASE_URL });
  const previousDebug = process.env.WFH_DEBUG_DAILY;
  try {
    assert.match((await pool.query('SELECT current_database() AS name')).rows[0].name, /^clock_demo_test_[a-f0-9]+$/);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM employees')).rows[0].n, 0);
    // Load the existing pure clock helpers without running db.js startup migrations.
    const sandbox = {
      module: { exports: {} }, Date, Intl, process,
      require: name => {
        if (name === '../modules/attendance/time-clock-policy') return require('./time-clock-policy');
        assert.equal(name, '../db');
        return { query: () => { throw new Error('Unexpected legacy database access'); } };
      },
    };
    vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, '../../utils/wfh-attendance.js'), 'utf8'), sandbox);
    const service = createTimeClockService(pool, sandbox.module.exports);
    process.env.WFH_DEBUG_DAILY = 'true';
    await pool.query(`
      INSERT INTO employees(emp_id,first_name,last_name,status,date_hired)
        SELECT id,'Clock','Test','Active','2020-01-01' FROM unnest(ARRAY[
          'CLOCK-REG','CLOCK-WFH','CLOCK-RACE','CLOCK-SWITCH','CLOCK-LEAVE','CLOCK-FAIL','CLOCK-ARCH'
        ]) id;
      INSERT INTO shift_templates(shift_name,shift_code,time_in,time_out,shift_type,flexi_window_start)
        VALUES ('Clock flexi test','CLOCK-F','10:00','17:00','FLEXI','07:00');
      INSERT INTO employee_shifts(emp_id,shift_id,effective_date)
        SELECT 'CLOCK-REG',id,'2026-10-01' FROM shift_templates WHERE shift_code='CLOCK-F';
      INSERT INTO leave_requests(leave_id,emp_id,leave_type,start_date,end_date,days,reason,status)
        VALUES ('CLOCK-LEAVE-TEST','CLOCK-LEAVE','Vacation Leave','2026-11-22','2026-11-22',1,'Clock test','Approved');
      INSERT INTO attendance(log_id,emp_id,date,time_in,time_out,status,source,archived_at)
        VALUES ('CLOCK-ARCH-OLD','CLOCK-ARCH','2026-11-22','08:00','17:00','Present','CSV Import',NOW());
    `);
    const now = new Date('2026-11-22T10:00:00+08:00');
    const later = new Date('2026-11-22T18:30:00+08:00');
    for (const [empId, mode, status, source] of [
      ['CLOCK-REG', 'regular', 'Present', 'Web Time Clock'],
      ['CLOCK-WFH', 'wfh', 'Late', 'Web WFH (Friday)'],
    ]) {
      const punchedIn = await service.clockIn(empId, mode, now);
      assert.equal(punchedIn.record.source, source);
      assert.equal(punchedIn.record.status, status);
      assert.equal(punchedIn.record.time_in, '09:30');
      assert.equal(punchedIn.canClockOut, true);
      await assert.rejects(service.clockOut(empId, mode, now), /Time out must be after/);
      await assert.rejects(service.clockOut(empId, mode === 'wfh' ? 'regular' : 'wfh', later), error => error.status === 403);
      const punchedOut = await service.clockOut(empId, mode, later);
      assert.equal(punchedOut.record.time_out, '18:30');
      assert.equal(punchedOut.canClockOut, false);
      await assert.rejects(service.clockOut(empId, mode, later), error => error.status === 400);
    }

    const repeated = await Promise.allSettled([
      service.clockIn('CLOCK-RACE', 'regular', now),
      service.clockIn('CLOCK-RACE', 'regular', now),
    ]);
    assert.equal(repeated.filter(result => result.status === 'fulfilled').length, 1);
    assert.equal(repeated.find(result => result.status === 'rejected').reason.status, 400);
    const switched = await Promise.allSettled([
      service.clockIn('CLOCK-SWITCH', 'regular', now),
      service.clockIn('CLOCK-SWITCH', 'wfh', now),
    ]);
    assert.equal(switched.filter(result => result.status === 'fulfilled').length, 1);
    assert.equal(switched.find(result => result.status === 'rejected').reason.status, 403);
    const counts = await pool.query(`SELECT emp_id,COUNT(*)::int AS n FROM attendance
      WHERE emp_id IN ('CLOCK-RACE','CLOCK-SWITCH') GROUP BY emp_id`);
    assert(counts.rows.every(row => row.n === 1));
    await assert.rejects(service.clockIn('CLOCK-LEAVE', 'regular', now), error => error.status === 403);
    await service.clockIn('CLOCK-ARCH', 'regular', now);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM attendance WHERE emp_id='CLOCK-ARCH'")).rows[0].n, 2);

    await pool.query(`
      CREATE FUNCTION reject_clock_test_audit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.emp_id='CLOCK-FAIL' THEN RAISE EXCEPTION 'Clock audit test failure'; END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER clock_test_audit_failure BEFORE INSERT ON audit_trail
        FOR EACH ROW EXECUTE FUNCTION reject_clock_test_audit();
    `);
    await assert.rejects(service.clockIn('CLOCK-FAIL', 'regular', now), /Clock audit test failure/);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM attendance WHERE emp_id='CLOCK-FAIL'")).rows[0].n, 0);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM audit_trail WHERE emp_id='CLOCK-FAIL'")).rows[0].n, 0);
    assert.equal((await pool.query(`SELECT count(*)::int AS n FROM audit_trail
      WHERE action IN ('TIME_CLOCK_IN','TIME_CLOCK_OUT','WFH_CLOCK_IN','WFH_CLOCK_OUT')`)).rows[0].n, 7);
    console.log('Time clock PostgreSQL integration passed: real schema, both modes, shifts, concurrent punches, source isolation, leave blocking, preserved archives and atomic rollback.');
  } finally {
    if (previousDebug === undefined) delete process.env.WFH_DEBUG_DAILY;
    else process.env.WFH_DEBUG_DAILY = previousDebug;
    await pool.end();
  }
}

if (typeof test === 'function') {
  const integration = process.env.TIME_CLOCK_TEST_DATABASE_URL ? test : test.skip;
  integration('records safe regular and WFH punches against the actual PostgreSQL schema', checkIntegration, 30000);
} else {
  checkIntegration().catch(error => { console.error(error.message); process.exitCode = 1; });
}
