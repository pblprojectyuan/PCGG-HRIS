/**
 * ZKTeco Biometric Excel Import Route
 *
 * POST /api/biometric-import/upload
 *   Accepts a ZKTeco attendance report Excel file (.xlsx / .xls).
 *   Parses each row, maps employee names to emp_id via the employees table,
 *   and inserts attendance records into the attendance table.
 *
 * Expected Excel columns (ZKTeco export format):
 *   Col 0: Employee ID (device numeric ID — used as fallback)
 *   Col 1: First Name
 *   Col 2: Date (DD/MM/YYYY)
 *   Col 3: Weekday
 *   Col 4: Timetable (shift name, blank on rest days)
 *   Col 5: Clock In  (HH:MM:SS or blank)
 *   Col 6: Clock Out (HH:MM:SS or blank)
 *   Col 7: Total Hours
 *   Col 8: Worked Hours
 *   ... (remaining columns not used)
 */
const express  = require('express');
const router   = express.Router();
const multer   = require('multer');
const XLSX     = require('xlsx');
const pool     = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');

const HR_ROLES = ['Super Administrator', 'HR Administrator'];

// ── Multer: accept only Excel files, in memory ──────────────────────────────
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
  fileFilter: (req, file, cb) => {
    const allowed = [
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', // .xlsx
      'application/vnd.ms-excel',                                           // .xls
      'application/octet-stream',                                           // some browsers
    ];
    const ext = file.originalname.toLowerCase();
    if (allowed.includes(file.mimetype) || ext.endsWith('.xlsx') || ext.endsWith('.xls')) {
      cb(null, true);
    } else {
      cb(new Error('Only Excel files (.xlsx, .xls) are accepted.'));
    }
  },
});

// ── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Parse a ZKTeco date string (DD/MM/YYYY) to YYYY-MM-DD.
 * Also handles YYYY-MM-DD passthrough and Excel serial numbers.
 */
function parseDate(raw) {
  if (!raw) return null;

  // Excel serial number (number of days since 1900-01-01)
  if (typeof raw === 'number') {
    const date = XLSX.SSF.parse_date_code(raw);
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

/**
 * Determine attendance status using the flexi-time rule:
 *   - No clock-in → Absent
 *   - Clock-in after 10:00 → Late
 *   - Otherwise → Present
 *
 * The cutoff is configurable; defaults to 10:00 (PCGG flexi rule).
 */
function determineStatus(timeIn, cutoffHour = 10, cutoffMinute = 0) {
  if (!timeIn) return 'Absent';
  const [h, m] = timeIn.split(':').map(Number);
  const inMins = h * 60 + m;
  const cutoff = cutoffHour * 60 + cutoffMinute;
  return inMins > cutoff ? 'Late' : 'Present';
}

// ── POST /api/biometric-import/upload ────────────────────────────────────────
router.post(
  '/upload',
  authenticate,
  requireRole(...HR_ROLES),
  upload.single('file'),
  async (req, res) => {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded.' });
    }

    try {
      // ── 1. Parse the Excel file ──────────────────────────────────────────
      const workbook  = XLSX.read(req.file.buffer, { type: 'buffer', cellDates: false });
      const sheetName = workbook.SheetNames[0];
      const sheet     = workbook.Sheets[sheetName];

      // Convert to array-of-arrays (raw values, no header row assumed)
      const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });

      if (rows.length < 2) {
        return res.status(400).json({ error: 'File appears to be empty or has no data rows.' });
      }

      // ── 2. Detect header row ─────────────────────────────────────────────
      // Find the first row that looks like a header (contains "Date" or "First Name")
      let dataStartRow = 0;
      for (let i = 0; i < Math.min(5, rows.length); i++) {
        const rowStr = rows[i].join(' ').toLowerCase();
        if (rowStr.includes('date') || rowStr.includes('first name') || rowStr.includes('clock')) {
          dataStartRow = i + 1; // data starts after header
          break;
        }
      }

      // ── 3. Load all employees for name→emp_id mapping ───────────────────
      const empResult = await pool.query(
        `SELECT emp_id, first_name, last_name, biometric_id, status
         FROM employees
         WHERE status = 'Active'`
      );

      // Build lookup maps — priority: biometric_id > full name > first name
      const byBiometricId = {};  // device numeric ID → emp_id  (most reliable)
      const byFullName    = {};  // "firstname lastname" lowercase → emp_id
      const byLastFirst   = {};  // "lastname firstname" lowercase → emp_id (some devices store reversed)
      const byFirstName   = {};  // lowercase first name → emp_id (last match wins — least reliable)

      empResult.rows.forEach(e => {
        if (e.biometric_id) {
          byBiometricId[String(e.biometric_id).trim()] = e.emp_id;
        }
        const full     = `${e.first_name} ${e.last_name}`.toLowerCase().trim();
        const reversed = `${e.last_name} ${e.first_name}`.toLowerCase().trim();
        byFullName[full]       = e.emp_id;
        byLastFirst[reversed]  = e.emp_id;
        // First name only — only use if no collision
        const fn = e.first_name.toLowerCase().trim();
        if (!byFirstName[fn]) {
          byFirstName[fn] = e.emp_id;
        } else {
          // Mark as ambiguous — two employees share this first name
          byFirstName[fn] = '__AMBIGUOUS__';
        }
      });

      // ── 4. Parse rows ────────────────────────────────────────────────────
      const parsed    = [];
      const unmapped  = new Set(); // names we couldn't match
      const skipped   = [];

      for (let i = dataStartRow; i < rows.length; i++) {
        const row = rows[i];

        // Skip completely empty rows
        if (row.every(cell => cell === '' || cell === null || cell === undefined)) continue;

        const deviceId  = String(row[0] || '').trim();
        const firstName = String(row[1] || '').trim();
        const rawDate   = row[2];
        const rawTimeIn  = row[5];
        const rawTimeOut = row[6];

        // Must have at least a name and a date
        if (!firstName && !deviceId) { skipped.push({ row: i + 1, reason: 'No employee identifier' }); continue; }
        if (!rawDate)                 { skipped.push({ row: i + 1, reason: 'No date' }); continue; }

        const date = parseDate(rawDate);
        if (!date) { skipped.push({ row: i + 1, reason: `Unparseable date: ${rawDate}` }); continue; }

        // Resolve emp_id — priority order:
        // 1. Biometric device ID (most reliable — unique number assigned by device)
        // 2. Full name "First Last" match
        // 3. Full name "Last First" match (some devices store reversed)
        // 4. First name only (only if unambiguous — no two employees share it)
        const nameKey = firstName.toLowerCase().trim();
        let empId = byBiometricId[deviceId.trim()]
          || byFullName[nameKey]
          || byLastFirst[nameKey]
          || (byFirstName[nameKey] !== '__AMBIGUOUS__' ? byFirstName[nameKey] : null);

        if (!empId) {
          unmapped.add(firstName ? `${firstName} (device ID: ${deviceId})` : `Device ID: ${deviceId}`);
          skipped.push({ row: i + 1, reason: `No employee match for "${firstName || deviceId}" — set Biometric ID in Employee Profile` });
          continue;
        }

        const timeIn  = parseTime(rawTimeIn);
        const timeOut = parseTime(rawTimeOut);
        const status  = determineStatus(timeIn);

        parsed.push({ empId, date, timeIn, timeOut, status });
      }

      if (parsed.length === 0) {
        return res.status(400).json({
          error: 'No valid attendance rows could be parsed.',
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
            'SELECT id FROM attendance WHERE emp_id = $1 AND date = $2',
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
            req.user.emp_id,
            'BIOMETRIC_IMPORT',
            'attendance',
            req.file.originalname,
            JSON.stringify({ inserted, duplicates, skipped: skipped.length, unmapped: [...unmapped] }),
            req.user.emp_id,
          ]
        );
      } catch { /* non-fatal */ }

      res.json({
        success: true,
        summary: {
          total_rows:  parsed.length + skipped.length,
          parsed:      parsed.length,
          inserted,
          duplicates,
          skipped:     skipped.length,
          errors:      errors.length,
          unmapped:    [...unmapped],
        },
        skipped,
        errors,
      });

    } catch (err) {
      console.error('Biometric import error:', err);
      res.status(500).json({ error: 'Failed to process file: ' + err.message });
    }
  }
);

// ── GET /api/biometric-import/template ───────────────────────────────────────
// Returns a sample Excel template showing the expected column layout
router.get(
  '/template',
  authenticate,
  requireRole(...HR_ROLES),
  (req, res) => {
    const wb = XLSX.utils.book_new();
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
    const ws = XLSX.utils.aoa_to_sheet([headers, ...sample]);
    XLSX.utils.book_append_sheet(wb, ws, 'Attendance');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Disposition', 'attachment; filename="zkteco_template.xlsx"');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.send(buf);
  }
);

module.exports = router;
