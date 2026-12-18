/**
 * Parse a ZKTeco date string (DD/MM/YYYY) to YYYY-MM-DD.
 * Also handles YYYY-MM-DD passthrough and Excel serial numbers.
 */
// ── Helpers ──────────────────────────────────────────────────────────────────
const { determineStatus } = require('./attendance-status');

/**
 * Parse a ZKTeco date string (DD/MM/YYYY) to YYYY-MM-DD.
 * Also handles YYYY-MM-DD passthrough and Excel serial numbers.
 */
function parseDate(raw, xlsx) {
  if (!raw) return null;

  // Excel serial number (number of days since 1900-01-01)
  if (typeof raw === 'number') {
    const date = xlsx.SSF.parse_date_code(raw);
    if (date) {
      const y = date.y;
      const m = String(date.m).padStart(2, '0');
      const d = String(date.d).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
  }

  const str = String(raw).trim();

  // DD/MM/YYYY
  const ddmmyyyy = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (ddmmyyyy) {
    const [, d, m, y] = ddmmyyyy;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // YYYY-MM-DD passthrough
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;

  return null;
}

/**
 * Parse a time value from ZKTeco export.
 * Handles HH:MM:SS strings and Excel fractional day numbers.
 * Returns HH:MM string or null.
 */
function parseTime(raw) {
  if (raw === null || raw === undefined || raw === '') return null;

  // Excel stores times as fractions of a day (0.5 = 12:00)
  if (typeof raw === 'number') {
    const totalMinutes = Math.round(raw * 24 * 60);
    const h = Math.floor(totalMinutes / 60) % 24;
    const m = totalMinutes % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  const str = String(raw).trim();
  if (!str) return null;

  // HH:MM:SS or HH:MM
  const match = str.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (match) {
    return `${match[1].padStart(2, '0')}:${match[2]}`;
  }

  return null;
}

// ── Employee matching ───────────────────────────────────────────────────────

/** Case, accent, punctuation and spacing insensitive form of a name. */
function normalizeName(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[.,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Biometric IDs are whole numbers. Accepts what spreadsheets produce for the same
 * number (15, "15", " 015 ", "15.0") and returns an integer, or null if the value
 * is not a whole number.
 */
function parseBiometricId(value) {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (!/^\d+(\.0+)?$/.test(text)) return null;
  const number = Number(text.replace(/\.0+$/, ''));
  return Number.isSafeInteger(number) ? number : null;
}

function addToIndex(index, key, empId) {
  if (!key) return;
  const list = index.get(key) || [];
  if (!list.includes(empId)) list.push(empId);
  index.set(key, list);
}

/**
 * Matches import rows to employees.
 *   1. Biometric ID: the identical number in employees.biometric_id.
 *   2. Name: "First Last" or "Last, First" (case/accent/punctuation insensitive);
 *      a single word matches only if exactly one employee has that first name.
 * A row with an ID that is not in the system but a name that is will match by name.
 * Nothing is ever guessed: duplicates and ambiguous names are reported with the
 * employees involved instead of silently picking one.
 */
function createEmployeeMatcher(employees) {
  const byBiometricId = new Map();
  const byFullName = new Map();
  const byFirstName = new Map();
  for (const employee of employees) {
    const id = parseBiometricId(employee.biometric_id);
    if (id !== null) addToIndex(byBiometricId, id, employee.emp_id);
    addToIndex(byFullName, normalizeName(`${employee.first_name} ${employee.last_name}`), employee.emp_id);
    addToIndex(byFullName, normalizeName(`${employee.last_name} ${employee.first_name}`), employee.emp_id);
    addToIndex(byFirstName, normalizeName(employee.first_name), employee.emp_id);
  }

  function matchName(name) {
    const key = normalizeName(name);
    if (!key) return { none: true };
    let candidates = byFullName.get(key) || [];
    if (!candidates.length && !key.includes(' ')) candidates = byFirstName.get(key) || [];
    if (candidates.length === 1) return { empId: candidates[0] };
    if (candidates.length > 1) return { ambiguous: candidates };
    return { none: true };
  }

  return function resolve({ deviceId, name }) {
    const rawId = String(deviceId ?? '').trim();
    const rawName = String(name ?? '').trim();
    let idProblem = null;

    if (rawId) {
      const id = parseBiometricId(rawId);
      if (id === null) {
        idProblem = `Biometric ID "${rawId}" is not a whole number`;
      } else {
        const candidates = byBiometricId.get(id) || [];
        if (candidates.length === 1) return { empId: candidates[0], matchedBy: 'biometric_id' };
        if (candidates.length > 1) {
          return {
            error: `Biometric ID ${id} is assigned to more than one employee (${candidates.join(', ')}) — fix the Biometric IDs in the Employee Profiles`,
          };
        }
        idProblem = `Biometric ID ${id} was not found`;
      }
    }

    if (rawName) {
      const found = matchName(rawName);
      if (found.empId) return { empId: found.empId, matchedBy: 'name' };
      if (found.ambiguous) {
        return {
          error: `${idProblem ? `${idProblem} and name` : 'Name'} "${rawName}" matches more than one employee (${found.ambiguous.join(', ')}) — use the Biometric ID instead`,
        };
      }
      return {
        error: rawId
          ? `No employee match for Biometric ID ${rawId} or name "${rawName}" — set the Biometric ID in the Employee Profile`
          : `No employee match for name "${rawName}" — check the spelling or set the employee's Biometric ID`,
      };
    }

    return {
      error: idProblem === null || idProblem.endsWith('not found')
        ? `No employee match for Biometric ID ${rawId} — set the Biometric ID in the Employee Profile`
        : `${idProblem} — no name was given to match by instead`,
    };
  };
}

/**
 * Determine attendance status using the flexi-time rule:
 *   - No clock-in → Absent
 *   - Clock-in after 10:00 → Late
 *   - Otherwise → Present
 *
 * The cutoff is configurable; defaults to 10:00 (PCGG flexi rule).
 */
function createImportError(message, payload = {}) {
  const error = new Error(message);
  error.status = 400;
  error.payload = { error: message, ...payload };
  return error;
}

function createBiometricImportService(pool, xlsx, options = {}) {
  const today = () => (options.today ? options.today() : new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }));

  async function importBuffer(buffer, performedBy, fileName) {
    // ── 1. Parse the Excel file ──────────────────────────────────────────
    const workbook = xlsx.read(buffer, { type: 'buffer', cellDates: false });
    const sheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];

    // Convert to array-of-arrays (raw values, no header row assumed)
    const rows = xlsx.utils.sheet_to_json(sheet, { header: 1, defval: '' });
    return importRows(rows, performedBy, fileName);
  }

  async function importRows(rows, performedBy, fileName) {
    if (rows.length < 2) {
      throw createImportError('File appears to be empty or has no data rows.');
    }

    // ── 2. Detect header row ─────────────────────────────────────────────
    // Find the first row that looks like a header (contains "Date" or "First Name")
    let dataStartRow = 0;
    for (let i = 0; i < Math.min(5, rows.length); i++) {
      const rowStr = rows[i].join(' ').toLowerCase();
      if (rowStr.includes('date') || rowStr.includes('first name') || rowStr.includes('clock')) {
        dataStartRow = i + 1;
        break;
      }
    }

    // ── 3. Load active employees and build the matcher ───────────────────
    const empResult = await pool.query(
      `SELECT emp_id, first_name, last_name, biometric_id, status
       FROM employees
       WHERE status = 'Active'`
    );
    const resolveEmployee = createEmployeeMatcher(empResult.rows);

    // ── 4. Parse rows ────────────────────────────────────────────────────
    const parsed = [];
    const unmapped = new Set(); // names we couldn't match
    const skipped = [];

    for (let i = dataStartRow; i < rows.length; i++) {
      const row = rows[i];

      // Skip completely empty rows
      if (row.every(cell => cell === '' || cell === null || cell === undefined)) continue;

      // Must have at least a name and a date
      const deviceId = String(row[0] || '').trim();
      const firstName = String(row[1] || '').trim();
      const rawDate = row[2];
      const rawTimeIn = row[5];
      const rawTimeOut = row[6];

      if (!firstName && !deviceId) { skipped.push({ row: i + 1, reason: 'No employee identifier' }); continue; }
      if (!rawDate) { skipped.push({ row: i + 1, reason: 'No date' }); continue; }

      const date = parseDate(rawDate, xlsx);
      if (!date) { skipped.push({ row: i + 1, reason: `Unparseable date: ${rawDate}` }); continue; }

      if (date > today()) { skipped.push({ row: i + 1, reason: `Date ${date} is in the future` }); continue; }

      const match = resolveEmployee({ deviceId, name: firstName });
      if (match.error) {
        unmapped.add(firstName && deviceId ? `${firstName} (device ID: ${deviceId})` : firstName || `Device ID: ${deviceId}`);
        skipped.push({ row: i + 1, reason: match.error });
        continue;
      }

      const timeIn = parseTime(rawTimeIn);
      const timeOut = parseTime(rawTimeOut);
      const isBlank = value => value === '' || value === null || value === undefined;
      if (!isBlank(rawTimeIn) && timeIn === null) { skipped.push({ row: i + 1, reason: `Unreadable clock-in time: ${rawTimeIn}` }); continue; }
      if (!isBlank(rawTimeOut) && timeOut === null) { skipped.push({ row: i + 1, reason: `Unreadable clock-out time: ${rawTimeOut}` }); continue; }
      if (timeOut && !timeIn) { skipped.push({ row: i + 1, reason: 'Clock-out without a clock-in' }); continue; }
      if (timeIn && timeOut && timeOut < timeIn) { skipped.push({ row: i + 1, reason: `Clock-out ${timeOut} is before clock-in ${timeIn}` }); continue; }
      const status = determineStatus(timeIn);
      parsed.push({ empId: match.empId, matchedBy: match.matchedBy, date, timeIn, timeOut, status });
    }

    if (parsed.length === 0) {
      throw createImportError('No valid attendance rows could be parsed.', {
        unmapped: [...unmapped],
        skipped,
      });
    }

    // ── 5. Insert into attendance table (skip duplicates) ────────────────
    let inserted = 0;
    let duplicates = 0;
    const errors = [];

    for (const rec of parsed) {
      try {
        // Check for existing record for this employee on this date
        const existing = await pool.query(
          'SELECT id FROM attendance WHERE emp_id = $1 AND date = $2 AND archived_at IS NULL',
          [rec.empId, rec.date]
        );

        if (existing.rows.length > 0) {
          duplicates++;
          continue;
        }

        const logId = `ATT${Date.now()}${Math.floor(Math.random() * 1000)}`;
        await pool.query(
          `INSERT INTO attendance (log_id, emp_id, date, time_in, time_out, status, source)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [logId, rec.empId, rec.date, rec.timeIn, rec.timeOut, rec.status, 'ZKTeco Biometrics (Imported)']
        );
        inserted++;
      } catch (err) {
        errors.push({ empId: rec.empId, date: rec.date, error: err.message });
      }
    }

    // ── 6. Audit log ─────────────────────────────────────────────────────
    try {
      await pool.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          performedBy,
          'BIOMETRIC_IMPORT',
          'attendance',
          fileName,
          JSON.stringify({ inserted, duplicates, skipped: skipped.length, unmapped: [...unmapped] }),
          performedBy,
        ]
      );
    } catch { /* non-fatal */ }

    return {
      success: true,
      summary: {
        total_rows: parsed.length + skipped.length,
        parsed: parsed.length,
        inserted,
        duplicates,
        skipped: skipped.length,
        errors: errors.length,
        unmapped: [...unmapped],
        matched_by_biometric_id: parsed.filter(rec => rec.matchedBy === 'biometric_id').length,
        matched_by_name: parsed.filter(rec => rec.matchedBy === 'name').length,
      },
      skipped,
      errors,
    };
  }

  function createTemplateBuffer() {
    const wb = xlsx.utils.book_new();
    const headers = [
      'Employee ID', 'First Name', 'Date (DD/MM/YYYY)', 'Weekday',
      'Timetable', 'Clock In (HH:MM:SS)', 'Clock Out (HH:MM:SS)',
      'Total Hours', 'Worked Hours',
    ];
    const sample = [
      ['1', 'Juan', '01/05/2026', 'Friday', 'Regular Day', '08:30:00', '17:15:00', '08:45', '08:00'],
      ['2', 'Maria', '01/05/2026', 'Friday', 'Regular Day', '09:00:00', '18:00:00', '09:00', '08:00'],
      ['3', 'Carlo', '01/05/2026', 'Friday', 'Regular Day', '', '', '', ''],
    ];
    const ws = xlsx.utils.aoa_to_sheet([headers, ...sample]);
    xlsx.utils.book_append_sheet(wb, ws, 'Attendance');
    return xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });
  }

  return { importBuffer, importRows, createTemplateBuffer };
}

module.exports = {
  parseDate,
  parseTime,
  determineStatus,
  normalizeName,
  parseBiometricId,
  createEmployeeMatcher,
  createBiometricImportService,
};
