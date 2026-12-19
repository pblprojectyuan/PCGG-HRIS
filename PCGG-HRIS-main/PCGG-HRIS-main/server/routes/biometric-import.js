/**
 * ZKTeco Biometric Excel Import Route
 *
 * POST /api/biometric-import/upload
 *   Accepts a ZKTeco attendance report Excel file (.xlsx / .xls).
 *   Parses each row, maps employee names to emp_id via the employees table,
 *   and inserts attendance records into the attendance table.
 *
 * Expected Excel columns (ZKTeco export format):
 *   Col 0: Employee ID (the device's number; matched to employees.biometric_id)
 *   Col 1: Name ("First Last" or "Last, First"; matched when no ID is given or the ID is unknown)
 *   Col 2: Date (DD/MM/YYYY)
 *   Col 3: Weekday
 *   Col 4: Timetable (shift name, blank on rest days)
 *   Col 5: Clock In  (HH:MM:SS or blank)
 *   Col 6: Clock Out (HH:MM:SS or blank)
 *   Col 7: Total Hours
 *   Col 8: Worked Hours
 *   ... (remaining columns not used)
 */
const express = require('express');
const router = express.Router();
const multer = require('multer');
const XLSX = require('xlsx');
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { createBiometricImportService } = require('../modules/attendance/biometric-import-service');

const HR_ROLES = ['Super Administrator', 'HR Administrator'];
const biometricImportService = createBiometricImportService(pool, XLSX);

// ── Multer: accept only Excel files, in memory ──────────────────────────────
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 4, fieldSize: 8 * 1024, parts: 6 }, // 10 MB, one workbook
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
      const result = await biometricImportService.importBuffer(
        req.file.buffer,
        req.user.emp_id,
        req.file.originalname
      );
      res.json(result);
    } catch (err) {
      if (err.status === 400) {
        return res.status(400).json(err.payload);
      }
      console.error('Biometric import error:', err);
      res.status(500).json({ error: 'Failed to process the uploaded file.' });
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
    const buf = biometricImportService.createTemplateBuffer();
    res.setHeader('Content-Disposition', 'attachment; filename="zkteco_template.xlsx"');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.send(buf);
  }
);

module.exports = router;
