/**
 * Documents Routes
 * 
 * Manages employee 201 files and document repository
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { createDocumentService } = require('../modules/compliance-records/document-service');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const documentService = createDocumentService(pool);

// Ensure uploads directory exists
const uploadsDir = path.join(__dirname, '..', 'uploads', 'documents');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// Strips path separators/traversal from a client-supplied filename so it can
// never escape the uploads directory (e.g. "../../x" or "C:\x" originals).
function safeFilename(originalname) {
  return path
    .basename(String(originalname || ''))
    .replace(/[^A-Za-z0-9._ -]/g, '_')
    .replace(/^\.+/, '_')           // no leading dots / hidden files
    .slice(-150) || 'file';
}

// Resolves a stored filename inside uploadsDir, returning null if it would
// escape the directory (defense-in-depth for legacy rows).
function resolveUpload(fileName) {
  if (!fileName) return null;
  const resolved = path.resolve(uploadsDir, fileName);
  return resolved.startsWith(path.resolve(uploadsDir) + path.sep) ? resolved : null;
}

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadsDir);
  },
  filename: (req, file, cb) => {
    const uniqueName = `${Date.now()}-${Math.random().toString(36).substring(7)}-${safeFilename(file.originalname)}`;
    cb(null, uniqueName);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },  // 10MB limit
  fileFilter: (req, file, cb) => {
    const allowedTypes = /pdf|doc|docx|jpg|jpeg|png/;
    const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
    const mimetype = allowedTypes.test(file.mimetype);
    
    if (extname && mimetype) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type. Only PDF, DOC, DOCX, JPG, and PNG are allowed.'));
    }
  }
});

// Forwards client-safe service errors (status < 500); everything else is a generic 500.
function sendError(res, err, label) {
  if (err.status && err.status < 500) {
    return res.status(err.status).json({ error: err.message });
  }
  console.error(`${label} error:`, err);
  return res.status(500).json({ error: 'An internal server error occurred.' });
}

// GET /api/documents - Get all documents (HR sees all, regular employees see their own)
router.get('/', authenticate, async (req, res) => {
  try {
    res.json(await documentService.listDocuments(req.user));
  } catch (err) {
    sendError(res, err, 'GET /documents');
  }
});

// GET /api/documents/employee/:emp_id - Get employee's documents
router.get('/employee/:emp_id', authenticate, async (req, res) => {
  try {
    res.json(await documentService.listEmployeeDocuments(req.user, req.params.emp_id, req.query));
  } catch (err) {
    sendError(res, err, 'GET /documents/employee/:emp_id');
  }
});

// POST /api/documents/upload - Upload document
router.post('/upload', authenticate, upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded.' });
  }

  try {
    const document = await documentService.uploadDocument(req.user, req.body, req.file, req.ip);
    res.status(201).json(document);
  } catch (err) {
    // Delete uploaded file if access check or database insert fails
    fs.unlinkSync(req.file.path);
    sendError(res, err, 'POST /documents/upload');
  }
});

// GET /api/documents/:id/download - Download document
router.get('/:id/download', authenticate, async (req, res) => {
  try {
    const document = await documentService.getDocumentForDownload(req.user, req.params.id, req.ip);

    const filePath = resolveUpload(document.file_path);

    if (!filePath || !fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'File not found on server.' });
    }

    res.download(filePath, document.filename);
  } catch (err) {
    sendError(res, err, 'GET /documents/:id/download');
  }
});

// GET /api/documents/:id - Get document metadata
router.get('/:id', authenticate, async (req, res) => {
  try {
    res.json(await documentService.getDocument(req.user, req.params.id, req.ip));
  } catch (err) {
    sendError(res, err, 'GET /documents/:id');
  }
});

// DELETE /api/documents/:id - Delete document
router.delete('/:id', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    const document = await documentService.deleteDocument(req.user, req.params.id, req.ip);

    // Delete physical file
    const filePath = resolveUpload(document.file_path);
    if (filePath && fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }

    res.json({ message: 'Document deleted successfully.' });
  } catch (err) {
    sendError(res, err, 'DELETE /documents/:id');
  }
});

// GET /api/documents/:id/access-log - Get document access log
router.get('/:id/access-log', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    res.json(await documentService.getAccessLog(req.params.id));
  } catch (err) {
    sendError(res, err, 'GET /documents/:id/access-log');
  }
});

// GET /api/documents/types - Get document type categories
router.get('/types/all', authenticate, async (req, res) => {
  res.json(documentService.listDocumentTypes());
});

module.exports = router;
