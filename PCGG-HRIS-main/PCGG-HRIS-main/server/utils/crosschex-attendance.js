/**
 * CrossChex Cloud attendance ingestion — shared core used by BOTH the
 * webhook route (/api/integrations/crosschex/webhook) and the polling
 * client (utils/crosschex-sync.js).
 *
 * Flow:
 *   raw CrossChex record -> normalizePunch() -> biometric_punches (deduped)
 *   -> resolveEmployee(workno) -> recomputeDay(emp_id, punch_date)
 *   -> attendance row (earliest punch = time_in, latest = time_out,
 *      Asia/Manila date, shift-aware status)
 *
 * The existing queue_recalc_on_dtr_update trigger fires on attendance
 * changes automatically, feeding recalculation_queue for payroll.
 */
const pool = require('../db');
const { getManilaParts, getCurrentShift, determineStatus } = require('./wfh-attendance');

const CROSSCHEX_SOURCE = 'CrossChex FaceDeep 3';
const AUDIT_ACTOR = 'CROSSCHEX_SYSTEM';

// First defined non-empty field wins. CrossChex field names are not yet
// verified against a live account, so all documented/community variants
// are accepted.
function firstField(obj, names) {
  for (const n of names) {
    const v = obj[n];
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return null;
}

/**
 * Normalize one CrossChex punch record into our internal shape.
 * Returns null when the record lacks a usable identifier or timestamp.
 */
function normalizePunch(record) {
  if (!record || typeof record !== 'object') return null;

  const workno = firstField(record, [
    'workno', 'work_no', 'employee_workno', 'employee_id', 'emp_code', 'emp_id', 'id', 'user_id', 'userid',
  ]);
  const checkTime = firstField(record, [
    'checktime', 'check_time', 'check_time_utc', 'time', 'punch_time', 'record_time', 'checkdate',
  ]);
  const deviceSn = firstField(record, [
    'sn', 'device_sn', 'serial', 'serial_number', 'device_serial', 'device_id',
  ]) || 'unknown';
  const checkType = firstField(record, [
    'checktype', 'check_type', 'inout', 'in_out', 'io', 'punch_type',
  ]);
  const verifyMode = firstField(record, [
    'verifytype', 'verify_type', 'verify_mode', 'verifymode', 'verify',
  ]);
  const deviceName = firstField(record, ['device_name', 'device', 'alias']);

  if (workno === null || checkTime === null) return null;

  // CrossChex checktime may be ISO with offset or 'YYYY-MM-DD HH:MM:SS'
  // (assumed device-local / Asia/Manila when no offset is present).
  const checkTimeUtc = parseCheckTime(checkTime);
  if (!checkTimeUtc) return null;

  return {
    device_sn: String(deviceSn),
    device_name: deviceName === null ? null : String(deviceName),
    workno: String(workno).trim(),
    check_time_utc: checkTimeUtc,
    check_type: checkType === null ? null : String(checkType),
    verify_mode: verifyMode === null ? null : String(verifyMode),
  };
}

/**
 * Parse a CrossChex timestamp into a JS Date (UTC instant).
 * - Values with an explicit offset/Z are honored as-is.
 * - Naive 'YYYY-MM-DD HH:MM(:SS)' values are assumed to be in the device's
 *   local timezone (Asia/Manila, fixed UTC+8 — the Philippines has no DST).
 *   REVISIT if the cloud turns out to return naive UTC timestamps.
 */
function parseCheckTime(raw) {
  if (raw instanceof Date) return isNaN(raw) ? null : raw;
  const s = String(raw).trim();
  if (!s) return null;

  // Explicit timezone information present — let Date handle it.
  if (/Z$|[+-]\d{2}:?\d{2}$/.test(s)) {
    const d = new Date(s);
    return isNaN(d) ? null : d;
  }

  // Naive timestamp — interpret as Asia/Manila (UTC+8).
  const m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[T ](\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (m) {
    const [, y, mo, d, h, mi, sec] = m;
    return new Date(Date.UTC(+y, +mo - 1, +d, +h - 8, +mi, +(sec || 0)));
  }

  const d = new Date(s);
  return isNaN(d) ? null : d;
}

function toManila(date) {
  const parts = getManilaParts(date);
  return { punch_date: parts.date, hhmm: parts.time };
}

/**
 * CrossChex work number -> emp_id.
 * 1) employees.biometric_id (integer) matched as text
 * 2) fallback: the workno IS the emp_id (covers "use emp_id as workno" setups)
 */
async function resolveEmployee(workno) {
  const result = await pool.query(
    `SELECT emp_id FROM employees
     WHERE biometric_id::text = $1 OR emp_id = $1
     LIMIT 1`,
    [workno]
  );
  return result.rows[0]?.emp_id || null;
}

/**
 * Ingest a batch of normalized-or-raw punch records.
 * Inserts into biometric_punches (dedupe via ON CONFLICT), then recomputes
 * every affected (emp_id, punch_date) attendance row.
 * Returns { inserted, duplicates, skipped, unmapped, recomputed }.
 */
async function ingestPunches(records, { source = 'crosschex', keepRaw = true } = {}) {
  const summary = { inserted: 0, duplicates: 0, skipped: 0, unmapped: [], recomputed: 0 };
  const affectedDays = new Set();
  const unmappedSet = new Set();

  for (const raw of records) {
    const punch = raw && raw.check_time_utc instanceof Date ? raw : normalizePunch(raw);
    if (!punch) { summary.skipped++; continue; }

    const empId = await resolveEmployee(punch.workno);
    const { punch_date } = toManila(punch.check_time_utc);

    const ins = await pool.query(
      `INSERT INTO biometric_punches
         (device_sn, device_name, workno, emp_id, check_time_utc, punch_date, check_type, verify_mode, source, raw_payload)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (device_sn, workno, check_time_utc) DO NOTHING
       RETURNING id`,
      [
        punch.device_sn, punch.device_name, punch.workno, empId,
        punch.check_time_utc, punch_date, punch.check_type, punch.verify_mode,
        source, keepRaw ? JSON.stringify(raw.check_time_utc instanceof Date ? (raw.raw_payload ?? raw) : raw) : null,
      ]
    );

    if (ins.rowCount === 0) { summary.duplicates++; continue; }
    summary.inserted++;

    if (!empId) {
      unmappedSet.add(punch.workno);
      continue; // attendance row only once the workno is mapped
    }
    affectedDays.add(`${empId}|${punch_date}`);
  }

  for (const key of affectedDays) {
    const [empId, punchDate] = key.split('|');
    await recomputeDay(empId, punchDate);
    summary.recomputed++;
  }

  summary.unmapped = [...unmappedSet];

  try {
    await pool.query(
      `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
      [
        null, 'CROSSCHEX_PUNCHES_INGESTED', 'biometric_punches', source,
        JSON.stringify({ ...summary, source }), AUDIT_ACTOR,
      ]
    );
  } catch (auditErr) {
    console.error('CrossChex ingest audit error:', auditErr.message);
  }

  return summary;
}

/**
 * Rebuild the attendance row for (emp_id, punch_date) from biometric_punches.
 * earliest punch -> time_in, latest punch -> time_out (only when >1 punch).
 * Existing rows from other sources are not overwritten — missing fields are
 * merged and an audit row records the conflict for HR review (DTR
 * Corrections is the resolution channel).
 */
async function recomputeDay(empId, punchDate) {
  const punches = await pool.query(
    `SELECT check_time_utc FROM biometric_punches
     WHERE emp_id = $1 AND punch_date = $2::date
     ORDER BY check_time_utc ASC`,
    [empId, punchDate]
  );
  if (punches.rowCount === 0) return;

  const first = toManila(punches.rows[0].check_time_utc).hhmm;
  const last = punches.rowCount > 1 ? toManila(punches.rows[punches.rowCount - 1].check_time_utc).hhmm : null;
  const timeIn = first;
  const timeOut = last && last > timeIn ? last : null;

  const shift = await getCurrentShift(empId);
  const status = determineStatus(timeIn, shift);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Serialize concurrent recompute of the same (emp_id, date) — attendance
    // has no unique(emp_id, date) constraint, so webhook + poller could
    // otherwise both find no row and double-insert.
    await client.query(
      `SELECT pg_advisory_xact_lock(hashtext($1))`,
      [`crosschex|${empId}|${punchDate}`]
    );

    const existing = await client.query(
      `SELECT * FROM attendance
       WHERE emp_id = $1 AND date = $2::date
       ORDER BY created_at DESC
       LIMIT 1`,
      [empId, punchDate]
    );

    if (existing.rowCount === 0) {
      const logId = `CCX${Date.now()}${Math.floor(Math.random() * 1000)}`.substring(0, 20);
      await client.query(
        `INSERT INTO attendance (log_id, emp_id, date, time_in, time_out, status, source)
         VALUES ($1, $2, $3::date, $4, $5, $6, $7)`,
        [logId, empId, punchDate, timeIn, timeOut, status, CROSSCHEX_SOURCE]
      );
    } else {
      const row = existing.rows[0];
      const isCrosschex = /^CrossChex/i.test(String(row.source || ''));

      if (isCrosschex || !row.time_in) {
        // Our own row (or an empty placeholder) — safe to update fully.
        await client.query(
          `UPDATE attendance
           SET time_in = $1, time_out = $2, status = $3, source = $4
           WHERE id = $5`,
          [timeIn, timeOut, status, CROSSCHEX_SOURCE, row.id]
        );
      } else {
        // Another source already recorded times — merge only missing
        // fields and flag the conflict for HR review.
        const mergedIn = row.time_in || timeIn;
        const mergedOut = row.time_out || timeOut;
        await client.query(
          `UPDATE attendance SET time_in = $1, time_out = $2 WHERE id = $3`,
          [mergedIn, mergedOut, row.id]
        );
        await client.query(
          `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
          [
            empId, 'CROSSCHEX_SOURCE_CONFLICT', 'attendance', String(row.id),
            JSON.stringify({
              existing: { source: row.source, time_in: row.time_in, time_out: row.time_out },
              crosschex: { time_in: timeIn, time_out: timeOut, status },
            }),
            AUDIT_ACTOR,
          ]
        );
      }
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Backfill biometric_punches.emp_id for a workno that was just mapped to an
 * employee, then recompute all affected attendance days.
 */
async function remapWorkno(workno, empId) {
  const updated = await pool.query(
    `UPDATE biometric_punches SET emp_id = $1
     WHERE workno = $2 AND emp_id IS NULL
     RETURNING punch_date`,
    [empId, workno]
  );
  const days = [...new Set(updated.rows.map((r) => r.punch_date))];
  for (const d of days) {
    await recomputeDay(empId, d);
  }
  return { punches: updated.rowCount, days: days.length };
}

module.exports = {
  CROSSCHEX_SOURCE,
  normalizePunch,
  parseCheckTime,
  toManila,
  resolveEmployee,
  ingestPunches,
  recomputeDay,
  remapWorkno,
};
