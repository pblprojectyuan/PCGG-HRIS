require('./utils/dev-only-guard').assertDevOnly(module, __filename); // dev-only: refuses production/non-local DBs
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { Client } = require('pg');

const FROM = '2026-11-01';
const TO = '2026-11-20';
const SOURCE = 'Dummy attendance (synthetic)';

function minutes(value) {
  assert(/^\d{2}:\d{2}(:\d{2})?$/.test(value), 'Review an invalid shift time.');
  const [hours, mins] = value.split(':').map(Number);
  assert(hours < 24 && mins < 60, 'Review an invalid shift time.');
  return hours * 60 + mins;
}

function clock(value) {
  assert(Number.isInteger(value) && value >= 0 && value < 1440,
    'Review a shift that would require overnight dummy attendance.');
  return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
}

function buildAttendanceRecord(empId, date, shift = {}) {
  const hash = createHash('sha256').update(`${empId}:${date}`).digest();
  const kind = hash[0] < 8 ? 'absent' : hash[0] < 23 ? 'late' : hash[0] < 33 ? 'early' : 'normal';
  const flexi = shift.shift_type === 'FLEXI';
  const start = minutes(shift.time_in || '08:00');
  const end = minutes(shift.time_out || '17:00');
  const breakMinutes = Number(shift.break_duration ?? 60);
  const required = Math.round(Number(shift.required_hours ?? 8) * 60);
  assert(Number.isFinite(breakMinutes) && breakMinutes >= 0 && required > 0,
    'Review an invalid shift duration.');
  assert(flexi || end > start, 'Review an invalid fixed shift.');
  const windowStart = flexi ? minutes(shift.flexi_window_start || '07:00') : start;
  assert(!flexi || windowStart <= start, 'Review an invalid flexi window.');
  const earliest = Math.min(windowStart + 30, start);
  let arrival = flexi
    ? earliest + hash[1] % (Math.min(105, start - earliest) + 1)
    : start - 20 + hash[1] % 29;
  if (kind === 'late') arrival = start + (flexi ? 1 : 11) + hash[2] % 30;
  let departure = (flexi ? arrival + required + breakMinutes : end) + hash[3] % 13;
  if (kind === 'early') departure -= 20 + hash[4] % 51;
  const timeIn = clock(arrival);
  const timeOut = clock(departure);
  assert(departure > arrival, 'Review a shift with an invalid clock-out time.');
  return {
    log_id: `DEMO${date.replace(/-/g, '')}${hash.toString('hex').slice(0, 8)}`,
    emp_id: empId, date, kind,
    time_in: kind === 'absent' ? null : timeIn,
    time_out: kind === 'absent' ? null : timeOut,
    status: kind === 'absent' ? 'Absent' : kind === 'late' ? 'Late' : 'Present',
    source: SOURCE,
    remarks: `Synthetic demo: ${kind === 'normal' ? 'regular workday' : kind === 'early' ? 'early departure' : kind === 'late' ? 'late arrival' : 'absence'}.`,
  };
}

async function seedDummyAttendance(client) {
  assert.equal(process.env.CONFIRM_DUMMY_ATTENDANCE, 'fictional-data-only',
    'Explicit fictional-data-only confirmation is required.');
  const database = (await client.query(`SELECT current_database() AS name,
    (NOW() AT TIME ZONE 'Asia/Manila')::date::text AS today`)).rows[0];
  assert(database.name === 'pcgg_hris_demo' || /^attendance_demo_test_[a-f0-9]+$/.test(database.name),
    'Attendance seeding is restricted to approved dummy databases.');
  assert(TO < database.today, 'Only completed attendance dates may be populated.');
  await client.query('BEGIN');
  try {
    await client.query("SET LOCAL lock_timeout = '10s'");
    await client.query('LOCK TABLE attendance IN SHARE ROW EXCLUSIVE MODE');
    const triggers = (await client.query(`SELECT t.tgname, p.proname FROM pg_trigger t
      JOIN pg_proc p ON p.oid = t.tgfoid
      WHERE t.tgrelid = 'attendance'::regclass AND NOT t.tgisinternal`)).rows;
    assert(triggers.every(trigger => trigger.tgname === 'trigger_dtr_updated' &&
      trigger.proname === 'queue_recalc_on_dtr_update'),
    'Review unexpected attendance triggers before inserting synthetic records.');
    const before = (await client.query('SELECT to_jsonb(a) AS record FROM attendance a ORDER BY id')).rows;
    const candidates = (await client.query(`
      SELECT e.emp_id, d::date::text AS date, s.time_in::text, s.time_out::text,
        s.shift_type, s.flexi_window_start::text, s.break_duration, s.required_hours
      FROM employees e CROSS JOIN generate_series($1::date, $2::date, INTERVAL '1 day') d
      LEFT JOIN LATERAL (
        SELECT st.* FROM employee_shifts es JOIN shift_templates st ON st.id = es.shift_id
        WHERE es.emp_id = e.emp_id AND es.archived_at IS NULL AND st.archived_at IS NULL AND st.is_active
          AND es.effective_date <= d::date AND (es.end_date IS NULL OR es.end_date >= d::date)
        ORDER BY es.effective_date DESC, es.id DESC LIMIT 1
      ) s ON TRUE
      WHERE lower(e.status) = 'active' AND (e.date_hired IS NULL OR e.date_hired <= d::date)
        AND extract(isodow FROM d) BETWEEN 1 AND 5
        AND NOT EXISTS (SELECT 1 FROM attendance a WHERE a.emp_id = e.emp_id AND a.date = d::date)
        AND NOT EXISTS (SELECT 1 FROM holidays h WHERE h.archived_at IS NULL AND h.holiday_date = d::date
          AND h.holiday_type <> 'Special Working Holiday')
        AND NOT EXISTS (SELECT 1 FROM work_suspensions w WHERE w.archived_at IS NULL AND w.suspension_date = d::date)
        AND NOT EXISTS (SELECT 1 FROM leave_requests l WHERE l.emp_id = e.emp_id AND l.status = 'Approved'
          AND l.start_date <= d::date AND l.end_date >= d::date)
      ORDER BY e.emp_id, d
    `, [FROM, TO])).rows;
    const counts = { normal: 0, late: 0, early: 0, absent: 0 };
    const insertedIds = [];
    for (const candidate of candidates) {
      const record = buildAttendanceRecord(candidate.emp_id, candidate.date, candidate);
      const inserted = await client.query(`INSERT INTO attendance
        (log_id, emp_id, date, time_in, time_out, status, source, remarks)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [record.log_id, record.emp_id, record.date, record.time_in, record.time_out,
        record.status, record.source, record.remarks]);
      insertedIds.push(inserted.rows[0].id);
      counts[record.kind]++;
    }
    const originals = (await client.query(`SELECT to_jsonb(a) AS record FROM attendance a
      WHERE NOT (id = ANY($1::int[])) ORDER BY id`, [insertedIds])).rows;
    assert.deepEqual(originals, before, 'Existing attendance records must remain unchanged.');
    await client.query('COMMIT');
    return { from: FROM, to: TO, added: insertedIds.length,
      employees: new Set(candidates.map(row => row.emp_id)).size, ...counts };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

async function main() {
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try { console.log(JSON.stringify(await seedDummyAttendance(client))); }
  finally { await client.end(); }
}
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { buildAttendanceRecord, seedDummyAttendance, FROM, TO, SOURCE };
