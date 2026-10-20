/**
 * DTR Correction Module Routes
 *
 * GET  /api/dtr-corrections              — List DTR corrections (scoped by role)
 * POST /api/dtr-corrections              — File a new DTR correction request
 * POST /api/dtr-corrections/:id/upload   — Upload supporting document
 * PUT  /api/dtr-corrections/:id/approve  — Approve or reject a DTR correction
 * GET  /api/dtr-corrections/:id/document — Download supporting document
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { createDtrCorrectionService } = require('../modules/attendance/dtr-correction-service');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const dtrCorrectionService = createDtrCorrectionService(pool);

// Ensure uploads directory exists
const uploadsDir = path.join(__dirname, '..', 'uploads', 'dtr-corrections');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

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

// Maps service errors (with a 4xx .status) to { error }; everything else is a generic 500.
function handleError(res, err, label) {
  if (err.status && err.status < 500) {
    return res.status(err.status).json({ error: err.message });
  }
  console.error(`${label} error:`, err);
  return res.status(500).json({ error: 'An internal server error occurred.' });
}

// GET /api/dtr-corrections?status=...&correction_date_from=...&correction_date_to=...
router.get('/', authenticate, async (req, res) => {
  try {
    res.json(await dtrCorrectionService.listCorrections(req.user, req.query));
  } catch (err) {
    handleError(res, err, 'GET /dtr-corrections');
  }
});

// POST /api/dtr-corrections
router.post('/', authenticate, async (req, res) => {
  try {
    const correction = await dtrCorrectionService.createCorrection(req.user, req.body);
    res.status(201).json(correction);
  } catch (err) {
    handleError(res, err, 'POST /dtr-corrections');
  }
});

// POST /api/dtr-corrections/:id/upload — Upload supporting document
router.post('/:id/upload', authenticate, upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded.' });
  }

  try {
    const result = await dtrCorrectionService.attachSupportingDocument(
      req.user,
      req.params.id,
      req.file.filename
    );
    res.json(result);
  } catch (err) {
    // Clean up uploaded file on any failure
    if (req.file && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }
    handleError(res, err, 'POST /dtr-corrections/:id/upload');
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
    try {
      res.json(await dtrCorrectionService.reviewCorrection(req.user, req.params.id, req.body));
    } catch (err) {
      handleError(res, err, 'PUT /dtr-corrections/:id/approve');
    }
  }
);

// GET /api/dtr-corrections/:id/document — Download supporting document
router.get('/:id/document', authenticate, async (req, res) => {
  try {
    const correction = await dtrCorrectionService.getDocumentCorrection(req.user, req.params.id);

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
    handleError(res, err, 'GET /dtr-corrections/:id/document');
  }
});

module.exports = router;
