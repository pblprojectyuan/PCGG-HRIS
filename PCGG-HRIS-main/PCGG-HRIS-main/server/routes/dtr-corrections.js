/**
 * DTR Correction Module Routes
 *
 * GET  /api/dtr-corrections              — List DTR corrections (scoped by role)
 * POST /api/dtr-corrections              — File a new DTR correction request
 * POST /api/dtr-corrections/:id/upload   — Upload supporting document
 * PUT  /api/dtr-corrections/:id/approve  — Approve or reject a DTR correction
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

// Ensure uploads directory exists
const uploadsDir = path.join(__dirname, '..', 'uploads', 'dtr-corrections');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// Safe column whitelist for dynamic attendance UPDATE (prevents SQL injection)
// Only columns that actually exist in the attendance table
const ALLOWED_ATTENDANCE_FIELDS = [
  'time_in',
  'time_out',
  'status',
];

// Strips path separators/traversal from a client-supplied filename so it can
// never escape the uploads directory.
function safeFilename(originalname) {
  return path
    .basename(String(originalname || ''))
    .replace(/[^A-Za-z0-9._ -]/g, '_')
    .replace(/^\.+/, '_')
    .slice(-150) || 'file';
}

// Configure multer for DTR correction file uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadsDir);
  },
  filename: (req, file, cb) => {
    const uniqueName = `${Date.now()}-${Math.random().toString(36).substring(7)}-${safeFilename(file.originalname)}`;
    cb(null, uniqueName);
  },
});

const ALLOWED_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB limit
  fileFilter: (req, file, cb) => {
    if (ALLOWED_MIME_TYPES.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type. Only PDF, JPG, and PNG are allowed.'));
    }
  },
});

// GET /api/dtr-corrections?status=...&correction_date_from=...&correction_date_to=...
router.get('/', authenticate, async (req, res) => {
  try {
    let query = `
      SELECT
        dc.*,
        e.first_name || ' ' || e.last_name AS employee_name,
        e.department,
        a.first_name || ' ' || a.last_name AS approver_name
      FROM dtr_corrections dc
      JOIN employees e ON dc.emp_id = e.emp_id
      LEFT JOIN employees a ON dc.approved_by = a.emp_id
    `;
    const params = [];
    let paramCount = 0;

    // Scope by role
    if (req.user.role === 'Department Supervisor') {
      paramCount++;
      query += ` WHERE e.department = $${paramCount}`;
      params.push(req.user.department);
    } else if (!['Super Administrator', 'HR Administrator'].includes(req.user.role)) {
      // Regular employee: see only own requests
      paramCount++;
      query += ` WHERE dc.emp_id = $${paramCount}`;
      params.push(req.user.emp_id);
    } else {
      query += ' WHERE 1=1';
    }

    query += ' AND dc.archived_at IS NULL';

    if (req.query.status) {
      paramCount++;
      query += ` AND dc.status = $${paramCount}`;
      params.push(req.query.status);
    }

    if (req.query.correction_date_from) {
      paramCount++;
      query += ` AND dc.correction_date >= $${paramCount}`;
      params.push(req.query.correction_date_from);
    }

    if (req.query.correction_date_to) {
      paramCount++;
      query += ` AND dc.correction_date <= $${paramCount}`;
      params.push(req.query.correction_date_to);
    }

    query += ' ORDER BY dc.created_at DESC';

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error('GET /dtr-corrections error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/dtr-corrections
router.post('/', authenticate, async (req, res) => {
  const {
    emp_id,
    attendance_id,
    correction_date,
    field_to_correct,
    current_value,
    corrected_value,
    reason,
    remarks,
  } = req.body;

  // Ownership check: non-admin cannot file for another employee
  if (
    req.user.emp_id !== emp_id &&
    !['Super Administrator', 'HR Administrator'].includes(req.user.role)
  ) {
    return res.status(403).json({ error: 'Access denied.' });
  }

  // Validate required fields
  if (!attendance_id) {
    return res.status(400).json({ error: 'attendance_id is required.' });
  }
  if (!correction_date) {
    return res.status(400).json({ error: 'correction_date is required.' });
  }
  if (!field_to_correct) {
    return res.status(400).json({ error: 'field_to_correct is required.' });
  }
  if (!corrected_value) {
    return res.status(400).json({ error: 'corrected_value is required.' });
  }
  if (!reason) {
    return res.status(400).json({ error: 'reason is required.' });
  }

  try {
    // Verify attendance_id exists AND belongs to the requesting employee
    const attendanceCheck = await pool.query(
      'SELECT id, emp_id FROM attendance WHERE id = $1 AND archived_at IS NULL',
      [attendance_id]
    );

    if (attendanceCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Attendance record not found.' });
    }

    const attendanceRecord = attendanceCheck.rows[0];

    // Ownership check: attendance record must belong to the requesting employee
    // HR/Super Admin can file for any employee, but the attendance must still belong to emp_id in body
    if (attendanceRecord.emp_id !== emp_id) {
      return res.status(403).json({ error: 'Access denied. Attendance record does not belong to this employee.' });
    }

    // Generate correction_id: DTRC{empNum}{timestamp}
    const timestamp = Date.now().toString().slice(-8);
    const empNum = emp_id.split('-').pop();
    const correction_id = `DTRC${empNum}${timestamp}`;

    const result = await pool.query(
      `INSERT INTO dtr_corrections
         (correction_id, emp_id, attendance_id, correction_date, field_to_correct,
          current_value, corrected_value, reason, remarks, status, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'Pending', NOW())
       RETURNING *`,
      [
        correction_id,
        emp_id,
        attendance_id,
        correction_date,
        field_to_correct,
        current_value || null,
        corrected_value,
        reason,
        remarks || null,
      ]
    );

    // Audit logging
    try {
      await pool.query(
        `INSERT INTO audit_trail
           (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          emp_id,
          'DTR_CORRECTION_SUBMITTED',
          'dtr_correction',
          correction_id,
          JSON.stringify({ correction_date, field_to_correct, corrected_value }),
          req.user.emp_id,
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error('POST /dtr-corrections error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/dtr-corrections/:id/upload — Upload supporting document
router.post('/:id/upload', authenticate, upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded.' });
  }

  try {
    // Verify the DTR correction exists and belongs to the requesting user (or HR)
    const fetchResult = await pool.query(
      'SELECT * FROM dtr_corrections WHERE id = $1 AND archived_at IS NULL',
      [req.params.id]
    );

    if (fetchResult.rows.length === 0) {
      // Clean up uploaded file
      fs.unlinkSync(req.file.path);
      return res.status(404).json({ error: 'DTR correction not found.' });
    }

    const correction = fetchResult.rows[0];

    // Ownership check
    if (
      correction.emp_id !== req.user.emp_id &&
      !['Super Administrator', 'HR Administrator'].includes(req.user.role)
    ) {
      fs.unlinkSync(req.file.path);
      return res.status(403).json({ error: 'Access denied.' });
    }

    // UPDATE supporting_document field with the uploaded file path
    const updateResult = await pool.query(
      `UPDATE dtr_corrections
       SET supporting_document = $2
       WHERE id = $1
       RETURNING *`,
      [req.params.id, req.file.filename]
    );

    res.json({
      message: 'Supporting document uploaded successfully.',
      filename: req.file.filename,
      correction: updateResult.rows[0],
    });
  } catch (err) {
    // Clean up uploaded file on error
    if (req.file && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }
    console.error('POST /dtr-corrections/:id/upload error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// Multer error handler for the upload route
router.use((err, req, res, next) => {
  if (err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: 'File size must not exceed 5 MB.' });
  }
  if (err.message && err.message.includes('Invalid file type')) {
    return res.status(400).json({ error: err.message });
  }
  next(err);
});

// PUT /api/dtr-corrections/:id/approve
router.put(
  '/:id/approve',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator', 'Department Supervisor'),
  async (req, res) => {
    const { status, remarks } = req.body;

    try {
      // Fetch the DTR correction record
      const fetchResult = await pool.query(
        'SELECT * FROM dtr_corrections WHERE id = $1 AND archived_at IS NULL',
        [req.params.id]
      );

      if (fetchResult.rows.length === 0) {
        return res.status(404).json({ error: 'DTR correction not found.' });
      }

      const correction = fetchResult.rows[0];

      // UPDATE status, approved_by, approved_date
      const updateResult = await pool.query(
        `UPDATE dtr_corrections
         SET status = $2,
             approved_by = $3,
             approved_date = CURRENT_DATE,
             remarks = COALESCE($4, remarks)
         WHERE id = $1
         RETURNING *`,
        [req.params.id, status, req.user.emp_id, remarks || null]
      );

      // On Approved: UPDATE the attendance record's field_to_correct column
      if (status === 'Approved') {
        const fieldName = correction.field_to_correct;

        // Validate field against whitelist to prevent SQL injection
        if (!ALLOWED_ATTENDANCE_FIELDS.includes(fieldName)) {
          return res.status(400).json({
            error: `Invalid field_to_correct: "${fieldName}". Allowed fields: ${ALLOWED_ATTENDANCE_FIELDS.join(', ')}`,
          });
        }

        // Safe dynamic UPDATE using whitelisted column name
        await pool.query(
          `UPDATE attendance SET ${fieldName} = $2 WHERE id = $1`,
          [correction.attendance_id, correction.corrected_value]
        );
      }

      // Audit logging
      try {
        await pool.query(
          `INSERT INTO audit_trail
             (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
          [
            correction.emp_id,
            status === 'Approved' ? 'DTR_CORRECTION_APPROVED' : 'DTR_CORRECTION_REJECTED',
            'dtr_correction',
            correction.correction_id,
            JSON.stringify({
              status,
              remarks,
              field_to_correct: correction.field_to_correct,
              current_value: correction.current_value,
              corrected_value: correction.corrected_value,
              approved_by: req.user.emp_id,
            }),
            req.user.emp_id,
          ]
        );
      } catch (auditError) {
        console.error('Error logging audit trail:', auditError);
      }

      res.json(updateResult.rows[0]);
    } catch (err) {
      console.error('PUT /dtr-corrections/:id/approve error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// GET /api/dtr-corrections/:id/document — Download supporting document
router.get('/:id/document', authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM dtr_corrections WHERE id = $1 AND archived_at IS NULL',
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'DTR correction not found.' });
    }

    const correction = result.rows[0];

    // Ownership check: employees can only view their own documents; HR can view all
    if (
      correction.emp_id !== req.user.emp_id &&
      !['Super Administrator', 'HR Administrator', 'Department Supervisor'].includes(req.user.role)
    ) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    if (!correction.supporting_document) {
      return res.status(404).json({ error: 'No supporting document attached.' });
    }

    const resolvedDir = path.resolve(uploadsDir);
    const filePath = path.resolve(resolvedDir, correction.supporting_document);
    if (!filePath.startsWith(resolvedDir + path.sep)) {
      return res.status(400).json({ error: 'Invalid document path.' });
    }

    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'File not found on server.' });
    }

    res.download(filePath, correction.supporting_document);
  } catch (err) {
    console.error('GET /dtr-corrections/:id/document error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

module.exports = router;
