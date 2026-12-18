/**
 * Overtime Filing Routes
 *
 * GET  /api/overtime                  — List overtime requests (scoped by role)
 * POST /api/overtime                  — File a new overtime request (multipart; supporting memo required)
 * GET  /api/overtime/:id/memo         — Download the supporting memo
 * GET  /api/overtime/payroll-pending  — Approved unpaid Pay records (HR/Payroll only)
 * PUT  /api/overtime/:id/approve      — Approve or reject an overtime request
 * PUT  /api/overtime/:id/actual-hours — HR records actual hours for unpaid approved requests
 *
 * IMPORTANT: payroll-pending is registered BEFORE /:id/approve so Express does
 * not treat the literal string "payroll-pending" as an :id parameter.
 */
const express = require('express');
const fs = require('fs');
const path = require('path');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { createRequestEventPublisher } = require('../utils/request-events');
const events = createRequestEventPublisher(require('../db'));
const { createOvertimeService } = require('../modules/attendance/overtime-service');
const { createAttachmentUpload } = require('../modules/compliance-records/attachment-upload');
const { FILE_TYPES, MAX_FILE_SIZE, ALLOWED_TYPES_LABEL } = require('../modules/compliance-records/document-file-rules');

const overtimeService = createOvertimeService(pool);

const uploadsDir = path.join(__dirname, '..', 'uploads', 'overtime-memos');
const upload = createAttachmentUpload({
  directory: uploadsDir,
  maxFileSize: MAX_FILE_SIZE,
  fileTypes: FILE_TYPES,
  invalidTypeMessage: `Invalid file type. Only ${ALLOWED_TYPES_LABEL} are allowed.`,
});

function removeUpload(file) {
  if (!file) return;
  fs.promises.unlink(file.path).catch(error => {
    if (error.code !== 'ENOENT') console.error('Overtime memo cleanup failed:', error.code);
  });
}

// ---------------------------------------------------------------------------
// GET /api/overtime
// Scope by role: employees see own, Department Supervisors see department,
// HR/Super Admin see all.
// Supports query params: status, overtime_date_from, overtime_date_to,
// compensation_type
// ---------------------------------------------------------------------------
router.get('/', authenticate, async (req, res) => {
  try {
    res.json(await overtimeService.listRequests(req.user, req.query));
  } catch (err) {
    console.error('GET /overtime error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// POST /api/overtime
// File a new overtime request.
// ---------------------------------------------------------------------------
router.post('/', authenticate, upload.single('memo'), async (req, res) => {
  try {
    const request = await overtimeService.createRequest(req.user, req.body, req.file);
    await events.request('overtime', 'filed', request, req.user);
    res.status(201).json(request);
  } catch (err) {
    removeUpload(req.file);
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('POST /overtime error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// GET /api/overtime/payroll-pending
// Returns approved, unpaid Pay records with actual hours for payroll processing.
// Registered BEFORE /:id/approve to avoid Express treating "payroll-pending"
// as an :id parameter.
// ---------------------------------------------------------------------------
router.get(
  '/payroll-pending',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator', 'Payroll Officer'),
  async (req, res) => {
    try {
      res.json(await overtimeService.listPayrollPending());
    } catch (err) {
      console.error('GET /overtime/payroll-pending error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// ---------------------------------------------------------------------------
// GET /api/overtime/:id/memo
// Download the supporting memo (employee, filer, HR, or department supervisor).
// ---------------------------------------------------------------------------
router.get('/:id/memo', authenticate, async (req, res) => {
  try {
    if (!/^\d+$/.test(req.params.id)) return res.status(404).json({ error: 'Overtime request not found.' });
    const memo = await overtimeService.getMemo(req.user, req.params.id);
    const resolvedDir = path.resolve(uploadsDir);
    const filePath = path.resolve(resolvedDir, memo.stored_name);
    if (!filePath.startsWith(resolvedDir + path.sep)) {
      return res.status(400).json({ error: 'Invalid document path.' });
    }
    if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'File not found on server.' });
    res.download(filePath, memo.original_name);
  } catch (err) {
    if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
    console.error('GET /overtime/:id/memo error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// PUT /api/overtime/:id/approve
// HR approves with actual hours or rejects an overtime request.
// ---------------------------------------------------------------------------
router.put(
  '/:id/approve',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    try {
      const request = await overtimeService.reviewRequest(req.params.id, req.user, req.body);
      if (!request) return res.status(404).json({ error: 'Overtime request not found.' });
      await events.request('overtime', 'reviewed', request, req.user, req.body?.remarks);
      res.json(request);
    } catch (err) {
      if (err.status) return res.status(err.status).json({ error: err.message });
      console.error('PUT /overtime/:id/approve error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// ---------------------------------------------------------------------------
// PUT /api/overtime/:id/actual-hours
// HR can record actual hours for unpaid approved records, including legacy records.
// ---------------------------------------------------------------------------
router.put('/:id/actual-hours', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    const record = await overtimeService.recordActualHours(req.params.id, req.user, req.body.actual_hours);
    if (!record) return res.status(404).json({ error: 'Overtime request not found.' });
    res.json(record);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('PUT /overtime/:id/actual-hours error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// Multer errors (size/type) from the memo upload on POST /.
router.use((err, req, res, next) => {
  removeUpload(req.file);
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: 'File size must not exceed 10 MB.' });
  if (err.status === 400) return res.status(400).json({ error: err.message });
  next(err);
});

module.exports = router;
