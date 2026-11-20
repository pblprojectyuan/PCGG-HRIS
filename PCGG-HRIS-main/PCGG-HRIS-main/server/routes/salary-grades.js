/**
 * Salary Grades Routes
 * 
 * Manages salary grade schedules, positions, and CSV import/export
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { createSalaryGradeService } = require('../modules/compensation/salary-grade-service');
const multer = require('multer');
const { SALARY_CSV_MAX_BYTES, resourceLimitError } = require('../utils/resource-limits');

const salaryGradeService = createSalaryGradeService(pool);

// Configure multer for CSV file uploads
const upload = multer({ 
  storage: multer.memoryStorage(),
  limits: {
    fileSize: SALARY_CSV_MAX_BYTES,
    files: 1,
    fields: 0,
    parts: 1,
    fieldNameSize: 100,
    fieldSize: 0,
  },
  fileFilter: (req, file, cb) => {
    if (file.mimetype === 'text/csv' || file.originalname.toLowerCase().endsWith('.csv')) {
      cb(null, true);
    } else {
      const err = new Error('Only CSV files are allowed');
      err.status = 400;
      cb(err);
    }
  }
});

// Maps service errors (with a 4xx .status) to { error }; everything else is a generic 500.
function handleError(res, err, label) {
  if (Number.isInteger(err.status) && err.status >= 400 && err.status < 500) {
    const body = { error: err.message };
    if (err.status === 413 && err.code === 'RESOURCE_LIMIT') body.code = 'RESOURCE_LIMIT';
    if (err.errors) body.errors = err.errors;
    return res.status(err.status).json(body);
  }
  console.error(`${label} error:`, err);
  return res.status(500).json({ error: 'An internal server error occurred.' });
}

// GET /api/salary-grades - List all salary grades
router.get('/', authenticate, requireRole('Super Administrator', 'HR Administrator', 'Payroll Officer'), async (req, res) => {
  try {
    res.json(await salaryGradeService.listSalaryGrades());
  } catch (err) {
    handleError(res, err, 'GET /salary-grades');
  }
});

// GET /api/salary-grades/export - Export CSV (HR Admin only) - MUST BE BEFORE /:id
router.get('/export', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    const csv = await salaryGradeService.exportCsv();
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename=salary-schedule.csv');
    res.send(csv);
  } catch (err) {
    handleError(res, err, 'GET /salary-grades/export');
  }
});

// GET /api/salary-grades/by-grade/:grade - Get all steps for a grade - MUST BE BEFORE /:id
router.get('/by-grade/:grade', authenticate, async (req, res) => {
  try {
    res.json(await salaryGradeService.listByGrade(req.params.grade));
  } catch (err) {
    handleError(res, err, 'GET /salary-grades/by-grade/:grade');
  }
});

// GET /api/salary-grades/positions/:gradeId - Get positions for a grade - MUST BE BEFORE /:id
router.get('/positions/:gradeId', authenticate, async (req, res) => {
  try {
    res.json(await salaryGradeService.listPositionsByGrade(req.params.gradeId));
  } catch (err) {
    handleError(res, err, 'GET /salary-grades/positions/:gradeId');
  }
});

// GET /api/salary-grades/:id - Get single salary grade
router.get('/:id', authenticate, async (req, res) => {
  try {
    res.json(await salaryGradeService.getSalaryGrade(req.params.id));
  } catch (err) {
    handleError(res, err, 'GET /salary-grades/:id');
  }
});

// PUT /api/salary-grades/:id - Update salary amount (HR Admin only)
router.put('/:id', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    res.json(await salaryGradeService.updateSalary(req.user, req.params.id, req.body.monthly_salary));
  } catch (err) {
    handleError(res, err, 'PUT /salary-grades/:id');
  }
});

// DELETE /api/salary-grades/:id - Delete salary grade (HR Admin only)
router.delete('/:id', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    res.json(await salaryGradeService.deleteSalaryGrade(req.user, req.params.id));
  } catch (err) {
    handleError(res, err, 'DELETE /salary-grades/:id');
  }
});

// POST /api/salary-grades/import - Import CSV (HR Admin only)
const uploadCsv = upload.single('file');
function receiveCsv(req, res, next) {
  uploadCsv(req, res, err => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      const resourceCodes = [
        'LIMIT_FILE_SIZE', 'LIMIT_FILE_COUNT', 'LIMIT_PART_COUNT', 'LIMIT_FIELD_COUNT',
        'LIMIT_FIELD_KEY', 'LIMIT_FIELD_VALUE', 'LIMIT_UNEXPECTED_FILE',
      ];
      if (resourceCodes.includes(err.code)) {
        return handleError(res, resourceLimitError('CSV uploads allow one file up to 1 MiB and no additional fields.'), 'POST /salary-grades/import');
      }
      err.status = 400;
    } else if (err.message === 'Unexpected end of form' || err.message === 'Multipart: Boundary not found') {
      err = Object.assign(new Error('Invalid multipart upload.'), { status: 400 });
    }
    return handleError(res, err, 'POST /salary-grades/import');
  });
}

router.post('/import', authenticate, requireRole('Super Administrator', 'HR Administrator'), receiveCsv, async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded.' });
  }

  try {
    res.json(await salaryGradeService.importCsv(req.user, req.file.buffer));
  } catch (err) {
    handleError(res, err, 'POST /salary-grades/import');
  }
});

module.exports = router;
