const { parse } = require('csv-parse/sync');
const { randomBytes } = require('crypto');
const { determineStatus } = require('./attendance-status');

const COLUMNS = ['emp_id', 'date', 'time_in', 'time_out'];
const LEGACY_COLUMNS = [...COLUMNS, 'status', 'remarks'];

function invalid(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

function parseAttendanceCsv(input) {
  let rows;
  try {
    rows = parse(input, {
      bom: true,
      skip_empty_lines: true,
      trim: true,
      max_record_size: 4096,
    });
  } catch (error) {
    throw invalid(`Invalid CSV: ${error.message}`);
  }
  const legacyFormat = rows[0]?.length === LEGACY_COLUMNS.length &&
    rows[0].every((value, index) => value === LEGACY_COLUMNS[index]);
  const currentFormat = rows[0]?.length === COLUMNS.length &&
    rows[0].every((value, index) => value === COLUMNS[index]);
  if (!rows.length || (!currentFormat && !legacyFormat)) {
    throw invalid(`CSV header must be: ${COLUMNS.join(',')}`);
  }
  if (rows.length === 1 || rows.length > 5001) throw invalid('CSV must contain between 1 and 5000 data rows.');
  const seen = new Set();
  return rows.slice(1).map((row, index) => {
    const line = index + 2;
    const columnCount = legacyFormat ? LEGACY_COLUMNS.length : COLUMNS.length;
    if (row.length !== columnCount) throw invalid(`Row ${line} must have ${columnCount} columns.`);
    const [emp_id, date, time_in, time_out] = row;
    const remarks = legacyFormat ? row[5] : '';
    if (!emp_id || emp_id.length > 20) throw invalid(`Row ${line}: invalid employee ID.`);
    const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : null;
    if (!parsedDate || date.startsWith('0000-') || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) {
      throw invalid(`Row ${line}: date must be a valid YYYY-MM-DD date.`);
    }
    const timePattern = /^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/;
    if ((time_in && !timePattern.test(time_in)) || (time_out && !timePattern.test(time_out))) {
      throw invalid(`Row ${line}: times must be HH:MM or HH:MM:SS.`);
    }
    const status = determineStatus(time_in);
    if (status === 'Absent' && (time_in || time_out)) throw invalid(`Row ${line}: absent records cannot have clock times.`);
    const seconds = value => value.split(':').reduce((total, part) => total * 60 + Number(part), 0) * (value.length === 5 ? 60 : 1);
    if (status !== 'Absent' && (!time_in || !time_out || seconds(time_out) <= seconds(time_in))) {
      throw invalid(`Row ${line}: present or late records require clock-out after clock-in.`);
    }
    if (remarks.length > 1000) throw invalid(`Row ${line}: remarks must not exceed 1000 characters.`);
    const key = `${emp_id}\0${date}`;
    if (seen.has(key)) throw invalid(`Row ${line}: duplicate employee and date.`);
    seen.add(key);
    return { emp_id, date, time_in: time_in || null, time_out: time_out || null, status, remarks };
  });
}

function createAttendanceCsvService(pool) {
  async function importCsv(input, performedBy) {
    const rows = parseAttendanceCsv(input);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('LOCK TABLE attendance IN SHARE ROW EXCLUSIVE MODE');
      const payload = JSON.stringify(rows.map(row => ({ ...row, log_id: `CSV${randomBytes(8).toString('hex')}` })));
      const recordset = `jsonb_to_recordset($1::jsonb)
        AS r(log_id text, emp_id text, date date, time_in text, time_out text, status text, remarks text)`;
      const missing = await client.query(
        `SELECT r.emp_id FROM ${recordset}
         LEFT JOIN employees e ON e.emp_id = r.emp_id AND UPPER(e.status) = 'ACTIVE'
         WHERE e.emp_id IS NULL LIMIT 1`, [payload]
      );
      if (missing.rows.length) throw invalid(`Active employee not found: ${missing.rows[0].emp_id}.`);
      const existing = await client.query(
        `SELECT r.emp_id, r.date::text AS date FROM ${recordset}
         JOIN attendance a ON a.emp_id = r.emp_id AND a.date = r.date AND a.archived_at IS NULL LIMIT 1`,
        [payload]
      );
      if (existing.rows.length) throw invalid(`Attendance already exists for ${existing.rows[0].emp_id} on ${existing.rows[0].date}.`);
      await client.query(
        `INSERT INTO attendance (log_id, emp_id, date, time_in, time_out, status, source, remarks)
         SELECT r.log_id, r.emp_id, r.date, r.time_in, r.time_out, r.status, 'CSV Import', r.remarks
         FROM ${recordset}`, [payload]
      );
      await client.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, details, performed_by, created_at)
         VALUES ($1, 'ATTENDANCE_CSV_IMPORT', 'attendance', $2, $1, NOW())`,
        [performedBy, JSON.stringify({ count: rows.length })]
      );
      await client.query('COMMIT');
      return { imported: rows.length };
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch (rollbackError) {
        console.error('Attendance CSV rollback failed:', rollbackError.message);
      }
      throw error;
    } finally {
      client.release();
    }
  }
  return { importCsv };
}

module.exports = { createAttendanceCsvService, parseAttendanceCsv };
