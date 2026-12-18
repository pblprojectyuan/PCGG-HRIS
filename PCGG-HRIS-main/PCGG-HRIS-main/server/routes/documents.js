/**
 * Documents Routes
 *
 * Employee 201 files organised in subfolders, stored on private disk.
 * HTTP only: auth, role checks, multipart parsing and error mapping.
 * Business rules, SQL and audit live in modules/compliance-records.
 *
 * GET  /api/documents/employees                              — employee index (HR)
 * GET  /api/documents/employees/:emp_id/folders              — subfolders + file counts
 * GET  /api/documents/employees/:emp_id/folders/:slot/documents — files in a subfolder
 * GET  /api/documents/subfolders                             — subfolder names
 * POST /api/documents/upload                                 — HR upload or own PDS proof
 * GET  /api/documents/archive/:source/:request_id/:file_id/download — a leave or overtime document shown in folders 7 and 8 (HR or owner)
 * GET  /api/documents/:id/download                           — download (HR or owner)
 * PUT  /api/documents/:id                                    — rename (HR)
 * PUT  /api/documents/:id/archive                            — archive (HR); files are never deleted
 * GET  /api/documents/:id/access-log                         — "View Log" (HR)
 */
const express = require('express');
const router = express.Router();
const path = require('path');
const { randomBytes } = require('crypto');
const multer = require('multer');
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { HR_ROLES } = require('../middleware/access');
const { createDocumentService } = require('../modules/compliance-records/document-service');
const { createDocumentStorage } = require('../modules/compliance-records/document-storage');
const { createEmployeeDocumentFolderService } = require('../modules/compliance-records/employee-document-folder-service');
const { createPdsComplianceService } = require('../modules/compliance-records/pds-compliance-service');
const { createArchivedSourceDocuments } = require('../modules/compliance-records/archived-source-documents');
const { MAX_FILE_SIZE, ALLOWED_TYPES_LABEL, getFileType } = require('../modules/compliance-records/document-file-rules');

// Private storage root: never mounted as static content (see AGENTS.md §5).
const storage = createDocumentStorage({ rootDir: path.join(__dirname, '..', 'uploads', 'documents') });
const folderService = createEmployeeDocumentFolderService({ pool, storage });
// Leave documents and overtime memos stay where those modules store them; folders 7 and 8 only read them.
const archivedSources = createArchivedSourceDocuments({
  pool,
  directories: {
    leave: path.join(__dirname, '..', 'uploads', 'leave-applications'),
    overtime: path.join(__dirname, '..', 'uploads', 'overtime-memos'),
  },
});
const documentService = createDocumentService({ pool, folderService, storage, archivedSources });
const complianceService = createPdsComplianceService({ pool, storage });

// Uploads land in a private temp directory first; the service validates the
// content and moves the file into employees/<emp_id>/subfolder-<n>/.
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => storage.ensureIncomingDir().then(directory => cb(null, directory), cb),
    filename: (req, file, cb) => cb(null, randomBytes(16).toString('hex')),
  }),
  limits: { fileSize: MAX_FILE_SIZE, files: 1, fields: 12, fieldSize: 8 * 1024, parts: 16 },
  fileFilter: (req, file, cb) => {
    if (getFileType(file.originalname)) return cb(null, true);
    const error = new Error(`This file type is not allowed. Upload a ${ALLOWED_TYPES_LABEL} file.`);
    error.status = 400;
    error.code = 'INVALID_FILE_TYPE';
    cb(error);
  },
});

const CODE_BY_STATUS = { 400: 'VALIDATION_FAILED', 401: 'UNAUTHENTICATED', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 409: 'CONFLICT', 413: 'FILE_TOO_LARGE' };

// Forwards client-safe service errors (status < 500); everything else is a generic 500.
function sendError(res, err, label) {
  const status = Number.isInteger(err.status) ? err.status : 500;
  if (status < 500) {
    const code = /^[A-Z][A-Z0-9_]+$/.test(err.code || '') ? err.code : (CODE_BY_STATUS[status] || 'VALIDATION_FAILED');
    return res.status(status).json({ error: err.message, code });
  }
  console.error(`${label} error:`, err);
  return res.status(500).json({ error: 'An internal server error occurred.', code: 'INTERNAL' });
}

function receiveUpload(req, res, next) {
  upload.single('file')(req, res, err => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
      return sendError(res, Object.assign(new Error('The file is larger than 10 MB. Choose a smaller file.'), { status: 413, code: 'FILE_TOO_LARGE' }), 'POST /documents/upload');
    }
    if (err instanceof multer.MulterError) {
      return sendError(res, Object.assign(new Error('The upload could not be read. Check the file and try again.'), { status: 400, code: 'VALIDATION_FAILED' }), 'POST /documents/upload');
    }
    return sendError(res, err, 'POST /documents/upload');
  });
}

router.get('/compliance', authenticate, async (req, res) => {
  try {
    res.set('Cache-Control', 'private, no-store');
    res.json(await complianceService.getOwn(req.user));
  } catch (err) { sendError(res, err, 'GET /documents/compliance'); }
});

router.get('/compliance/overdue', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    res.set('Cache-Control', 'private, no-store');
    res.json(await complianceService.listOverdue(req.user, req.query));
  } catch (err) { sendError(res, err, 'GET /documents/compliance/overdue'); }
});

// GET /api/documents/employees - One row per employee (Document Repository)
router.get('/employees', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    res.json(await documentService.listEmployeeIndex(req.user, req.query));
  } catch (err) {
    sendError(res, err, 'GET /documents/employees');
  }
});

// GET /api/documents/employees/:emp_id/folders - Subfolders with file counts
router.get('/employees/:emp_id/folders', authenticate, async (req, res) => {
  try {
    res.json(await documentService.listEmployeeFolders(req.user, req.params.emp_id));
  } catch (err) {
    sendError(res, err, 'GET /documents/employees/:emp_id/folders');
  }
});

// GET /api/documents/employees/:emp_id/folders/:slot/documents - Files in one subfolder
router.get('/employees/:emp_id/folders/:slot/documents', authenticate, async (req, res) => {
  try {
    res.json(await documentService.listFolderDocuments(req.user, req.params.emp_id, req.params.slot, req.query));
  } catch (err) {
    sendError(res, err, 'GET /documents/employees/:emp_id/folders/:slot/documents');
  }
});

// GET /api/documents/subfolders - Subfolder names (configured in document_subfolders)
router.get('/subfolders', authenticate, async (req, res) => {
  try {
    res.json(await documentService.listSubfolders());
  } catch (err) {
    sendError(res, err, 'GET /documents/subfolders');
  }
});

// GET /api/documents - All documents (HR sees all, regular employees see their own)
router.get('/', authenticate, async (req, res) => {
  try {
    res.json(await documentService.listDocuments(req.user));
  } catch (err) {
    sendError(res, err, 'GET /documents');
  }
});

// GET /api/documents/employee/:emp_id - Employee's documents (flat list)
router.get('/employee/:emp_id', authenticate, async (req, res) => {
  try {
    res.json(await documentService.listEmployeeDocuments(req.user, req.params.emp_id, req.query));
  } catch (err) {
    sendError(res, err, 'GET /documents/employee/:emp_id');
  }
});

// POST /api/documents/upload - Upload a document into a subfolder
router.post('/upload', authenticate, receiveUpload, async (req, res) => {
  try {
    const document = await documentService.uploadDocument(req.user, req.body, req.file, req.ip);
    res.status(201).json(document);
  } catch (err) {
    sendError(res, err, 'POST /documents/upload');
  }
});

// GET /api/documents/types/all - Document type categories
router.get('/types/all', authenticate, async (req, res) => {
  res.json(documentService.listDocumentTypes());
});

// GET /api/documents/archive/:source/:request_id/:file_id/download - Leave / overtime document (folders 7, 8)
router.get('/archive/:source/:request_id/:file_id/download', authenticate, async (req, res) => {
  try {
    const { filename, filePath } = await documentService.getArchivedDownload(
      req.user, req.params.source, req.params.request_id, req.params.file_id
    );
    res.setHeader('Cache-Control', 'private, no-store');
    res.download(filePath, filename, err => {
      if (err && !res.headersSent) sendError(res, err, 'GET /documents/archive/:source/:request_id/:file_id/download');
    });
  } catch (err) {
    sendError(res, err, 'GET /documents/archive/:source/:request_id/:file_id/download');
  }
});

// GET /api/documents/:id/download - Download document (logged)
router.get('/:id/download', authenticate, async (req, res) => {
  try {
    const { document, filePath } = await documentService.getDocumentForDownload(req.user, req.params.id, req.ip);
    res.setHeader('Cache-Control', 'private, no-store');
    res.download(filePath, document.filename, err => {
      if (err && !res.headersSent) sendError(res, err, 'GET /documents/:id/download');
    });
  } catch (err) {
    sendError(res, err, 'GET /documents/:id/download');
  }
});

// GET /api/documents/:id/access-log - "View Log" (HR)
router.get('/:id/access-log', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    res.json(await documentService.getAccessLog(req.params.id));
  } catch (err) {
    sendError(res, err, 'GET /documents/:id/access-log');
  }
});

// GET /api/documents/:id - Document metadata (logged as VIEW)
router.get('/:id', authenticate, async (req, res) => {
  try {
    res.json(await documentService.getDocument(req.user, req.params.id, req.ip));
  } catch (err) {
    sendError(res, err, 'GET /documents/:id');
  }
});

// PUT /api/documents/:id/archive - Archive (never a hard delete; AGENTS.md §5)
router.put('/:id/archive', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    res.json(await documentService.archiveDocument(req.user, req.params.id, req.body, req.ip));
  } catch (err) {
    sendError(res, err, 'PUT /documents/:id/archive');
  }
});

// PUT /api/documents/:id - Rename a document
router.put('/:id', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    res.json(await documentService.renameDocument(req.user, req.params.id, req.body, req.ip));
  } catch (err) {
    sendError(res, err, 'PUT /documents/:id');
  }
});

module.exports = router;
