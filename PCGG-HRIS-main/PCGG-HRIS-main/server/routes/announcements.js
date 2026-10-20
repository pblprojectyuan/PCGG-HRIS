/**
 * Announcements, Memorandums, Circulars & Orders Routes
 *
 * GET    /api/announcements                    — List (HR sees all/drafts; employees see published only)
 * POST   /api/announcements                    — Create (HR only)
 * PUT    /api/announcements/:id                — Update (HR only)
 * DELETE /api/announcements/:id                — Delete (HR only)
 * POST   /api/announcements/:id/upload         — Upload attachment (HR only)
 * DELETE /api/announcements/:id/attachment/:idx — Delete attachment (HR only)
 * GET    /api/announcements/:id/download/:idx  — Download attachment
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { createAnnouncementService } = require('../modules/communications/announcement-service');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

// Create uploads directory if it doesn't exist
const uploadsDir = path.join(__dirname, '../uploads/announcements');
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

// Resolves a stored attachment filename inside uploadsDir, or null if it
// would escape the directory.
function resolveUpload(fileName) {
  if (!fileName) return null;
  const resolved = path.resolve(uploadsDir, fileName);
  return resolved.startsWith(path.resolve(uploadsDir) + path.sep) ? resolved : null;
}

const announcementService = createAnnouncementService(pool, {
  deleteStoredFile: (filename) => {
    const filePath = resolveUpload(filename);
    if (filePath && fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  },
});

// Forwards client-safe service errors (status < 500); everything else is a generic 500.
function sendError(res, err, label) {
  if (err.status && err.status < 500) {
    return res.status(err.status).json({ error: err.message });
  }
  console.error(`${label} error:`, err);
  return res.status(500).json({ error: 'An internal server error occurred.' });
}

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadsDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.random().toString(36).substring(2, 8);
    cb(null, uniqueSuffix + '-' + safeFilename(file.originalname));
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB limit
  fileFilter: (req, file, cb) => {
    const allowedTypes = [
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'image/jpeg',
      'image/png'
    ];
    if (allowedTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type. Only PDF, Word, Excel, and images are allowed.'));
    }
  }
});

// GET /api/announcements
router.get('/', authenticate, async (req, res) => {
  try {
    res.json(await announcementService.listAnnouncements(req.user, req.query));
  } catch (err) {
    sendError(res, err, 'GET /announcements');
  }
});

// POST /api/announcements/:id/mark-read
router.post('/:id/mark-read', authenticate, async (req, res) => {
  try {
    await announcementService.markRead(req.user, req.params.id);
    res.json({ message: 'Marked as read.' });
  } catch (err) {
    sendError(res, err, 'POST /announcements/:id/mark-read');
  }
});

// POST /api/announcements
router.post(
  '/',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    try {
      res.status(201).json(await announcementService.createAnnouncement(req.user, req.body));
    } catch (err) {
      sendError(res, err, 'POST /announcements');
    }
  }
);

// PUT /api/announcements/:id
router.put(
  '/:id',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    try {
      res.json(await announcementService.updateAnnouncement(req.params.id, req.body));
    } catch (err) {
      sendError(res, err, 'PUT /announcements/:id');
    }
  }
);

// DELETE /api/announcements/:id
router.delete(
  '/:id',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    try {
      await announcementService.deleteAnnouncement(req.params.id);
      res.json({ message: 'Announcement deleted.' });
    } catch (err) {
      sendError(res, err, 'DELETE /announcements/:id');
    }
  }
);

// POST /api/announcements/:id/upload  (HR only)
router.post(
  '/:id/upload',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  (req, res, next) => {
    upload.single('file')(req, res, (err) => {
      if (err) {
        console.error('Multer error:', err);
        if (err.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({ error: 'File size exceeds 10MB limit.' });
        }
        if (err.message && err.message.includes('Invalid file type')) {
          return res.status(400).json({ error: err.message });
        }
        return res.status(400).json({ error: err.message || 'File upload failed.' });
      }
      next();
    });
  },
  async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: 'No file uploaded.' });
      }

      console.log('File uploaded:', req.file);

      const attachments = await announcementService.addAttachment(req.user, req.params.id, req.file);

      res.json({ message: 'File uploaded successfully.', attachments });
    } catch (err) {
      // Clean up the stored file if the announcement was missing or anything failed
      if (req.file && fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }
      sendError(res, err, 'POST /announcements/:id/upload');
    }
  }
);

// DELETE /api/announcements/:id/attachment/:idx  (HR only)
router.delete(
  '/:id/attachment/:idx',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    try {
      const attachments = await announcementService.removeAttachment(req.params.id, req.params.idx);
      res.json({ message: 'Attachment deleted successfully.', attachments });
    } catch (err) {
      sendError(res, err, 'DELETE /announcements/:id/attachment/:idx');
    }
  }
);

// GET /api/announcements/:id/download/:idx
router.get('/:id/download/:idx', authenticate, async (req, res) => {
  try {
    const attachment = await announcementService.getAttachment(req.params.id, req.params.idx);
    const filePath = resolveUpload(attachment.filename);

    if (!filePath || !fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'File not found on server.' });
    }

    res.download(filePath, attachment.originalName);
  } catch (err) {
    sendError(res, err, 'GET /announcements/:id/download/:idx');
  }
});

module.exports = router;
