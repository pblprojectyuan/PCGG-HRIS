/**
 * Leave Application Routes — CS Form No. 6 (Revised 2020)
 *
 * GET  /api/leave/policy                    — Leave types, details, documents and rules
 * GET  /api/leave/summary                   — VL/SL balances and yearly usage
 * GET  /api/leave/ledger                    — VL/SL credit history (paged, newest first)
 * POST /api/leave/validate                  — Dry-run an application (days, pay split, documents)
 * GET  /api/leave/payroll-records           — Approved leave in payroll's LWOP shape
 * GET  /api/leave                           — List applications (scoped by role)
 * POST /api/leave                           — File an application
 * GET  /api/leave/:id                       — One application
 * POST /api/leave/:id/documents             — Attach a supporting document
 * GET  /api/leave/:id/documents/:documentId — Download a supporting document
 * PUT  /api/leave/:id/review                — HR approves (7.A–7.C) or disapproves (7.D)
 * PUT  /api/leave/:id/cancel                — Cancel pending, or HR-cancel approved leave
 */
const express = require('express');
const path = require('path');
const fs = require('fs');
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { HR_ROLES, PAYROLL_ROLES } = require('../middleware/access');
const { createRequestEventPublisher } = require('../utils/request-events');
const events = createRequestEventPublisher(require('../db'));
const { createLeaveApplicationService } = require('../modules/leave/leave-application-service');
const { createAttachmentUpload } = require('../modules/compliance-records/attachment-upload');
const { DTR_FILE_TYPES, MAX_FILE_SIZE } = require('../modules/compliance-records/document-file-rules');

const router = express.Router();
const leaveService = createLeaveApplicationService({
  pool,
  roles: { hr: HR_ROLES, viewAll: PAYROLL_ROLES },
});

const uploadsDir = path.join(__dirname, '..', 'uploads', 'leave-applications');
const upload = createAttachmentUpload({
  directory: uploadsDir,
  maxFileSize: MAX_FILE_SIZE,
  fileTypes: DTR_FILE_TYPES,
  invalidTypeMessage: 'Invalid file type. Only PDF, JPG, and PNG are allowed.',
});

function handleError(res, err, label) {
  if (err.status && err.status < 500) {
    const body = { error: err.message };
    if (err.errors) body.errors = err.errors;
    if (err.missing_documents) body.missing_documents = err.missing_documents;
    return res.status(err.status).json(body);
  }
  console.error(`${label} error:`, err);
  return res.status(500).json({ error: 'An internal server error occurred.' });
}

function removeUpload(file) {
  if (!file) return;
  fs.promises.unlink(file.path).catch(error => {
    if (error.code !== 'ENOENT') console.error('Leave document cleanup failed:', error.code);
  });
}

function removeUploads(req) {
  removeUpload(req.file);
  (req.files || []).forEach(removeUpload);
}

router.get('/policy', authenticate, (req, res) => {
  res.json(leaveService.policy());
});

router.get('/summary', authenticate, async (req, res) => {
  try {
    res.json(await leaveService.getSummary(req.user, req.query));
  } catch (err) {
    handleError(res, err, 'GET /leave/summary');
  }
});

router.get('/ledger', authenticate, async (req, res) => {
  try {
    res.json(await leaveService.listLedger(req.user, req.query));
  } catch (err) {
    handleError(res, err, 'GET /leave/ledger');
  }
});

router.post('/validate', authenticate, async (req, res) => {
  try {
    res.json(await leaveService.validate(req.user, req.body));
  } catch (err) {
    handleError(res, err, 'POST /leave/validate');
  }
});

router.get('/payroll-records', authenticate, requireRole(...PAYROLL_ROLES), async (req, res) => {
  try {
    res.json(await leaveService.listPayrollRecords(req.query));
  } catch (err) {
    handleError(res, err, 'GET /leave/payroll-records');
  }
});

router.get('/', authenticate, async (req, res) => {
  try {
    res.json(await leaveService.listApplications(req.user, req.query));
  } catch (err) {
    handleError(res, err, 'GET /leave');
  }
});

// JSON for leave that needs no documents; multipart (`payload` JSON text + one file part per
// document, named by its kind) when documents come with the application.
router.post('/', authenticate, upload.many({ maxFiles: 10 }), async (req, res) => {
  try {
    let body = req.body;
    if (req.is('multipart/form-data')) {
      try {
        body = JSON.parse(req.body?.payload);
      } catch {
        body = null;
      }
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        removeUploads(req);
        return res.status(400).json({ error: 'The application could not be read. Send the application as JSON in the "payload" field.' });
      }
    }
    const files = (req.files || []).map(file => ({
      kind: file.fieldname, filename: file.filename, originalname: file.originalname, size: file.size, mimetype: file.mimetype,
    }));
    const filed = await leaveService.fileApplication(req.user, body, files);
    await events.request('leave', 'filed', filed, req.user);
    res.status(201).json(filed);
  } catch (err) {
    removeUploads(req);
    handleError(res, err, 'POST /leave');
  }
});

router.get('/:id', authenticate, async (req, res) => {
  try {
    res.json(await leaveService.getApplication(req.user, req.params.id));
  } catch (err) {
    handleError(res, err, 'GET /leave/:id');
  }
});

router.post('/:id/documents', authenticate, upload.single('file'), async (req, res) => {
  try {
    res.status(201).json(await leaveService.attachDocument(req.user, req.params.id, req.file, req.body?.kind));
  } catch (err) {
    removeUpload(req.file);
    handleError(res, err, 'POST /leave/:id/documents');
  }
});

router.get('/:id/documents/:documentId', authenticate, async (req, res) => {
  try {
    const document = await leaveService.getDocument(req.user, req.params.id, req.params.documentId);
    const resolvedDir = path.resolve(uploadsDir);
    const filePath = path.resolve(resolvedDir, document.stored_name);
    if (!filePath.startsWith(resolvedDir + path.sep)) {
      return res.status(400).json({ error: 'Invalid document path.' });
    }
    if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'File not found on server.' });
    res.download(filePath, document.original_name);
  } catch (err) {
    handleError(res, err, 'GET /leave/:id/documents/:documentId');
  }
});

router.put('/:id/review', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    const reviewed = await leaveService.reviewApplication(req.user, req.params.id, req.body);
    await events.request('leave', 'reviewed', reviewed, req.user, req.body?.remarks);
    res.json(reviewed);
  } catch (err) {
    handleError(res, err, 'PUT /leave/:id/review');
  }
});

router.put('/:id/cancel', authenticate, async (req, res) => {
  try {
    const cancelled = await leaveService.cancelApplication(req.user, req.params.id, req.body);
    await events.request('leave', 'cancelled', cancelled, req.user, req.body?.reason);
    res.json(cancelled);
  } catch (err) {
    handleError(res, err, 'PUT /leave/:id/cancel');
  }
});

// Multer errors (size/type) from the document upload route.
router.use((err, req, res, next) => {
  removeUploads(req);
  if (err.code === 'LIMIT_FILE_COUNT') return res.status(400).json({ error: 'At most 10 documents can be attached.' });
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(400).json({ error: 'File size must not exceed 10 MB.' });
  if (err.status === 400) return res.status(400).json({ error: err.message });
  next(err);
});

module.exports = router;
