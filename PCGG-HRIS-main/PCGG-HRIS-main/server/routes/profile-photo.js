const express = require('express');
const path = require('path');
const multer = require('multer');
const pool = require('../db');
const { authenticate } = require('../middleware/auth');
const { createConcurrencyGate } = require('../middleware/request-budgets');
const { getRateLimitRegistry } = require('../middleware/rate-limits');
const { createDocumentStorage } = require('../modules/compliance-records/document-storage');
const { getFileType } = require('../modules/compliance-records/document-file-rules');
const { createProfilePhotoService, MAX_PHOTO_BYTES, PHOTO_FILE_TYPES } = require('../modules/identity/profile-photo-service');

const router = express.Router();
const service = createProfilePhotoService({
  pool,
  storage: createDocumentStorage({ rootDir: path.join(__dirname, '..', 'uploads', 'profile-photos') }),
});
const upload = multer({
  storage: multer.memoryStorage(),
  // Allow the inclusive boundary; validate buffered bytes after parsing too.
  limits: { fileSize: MAX_PHOTO_BYTES + 1, files: 1, fields: 0 },
  fileFilter: (req, file, callback) => {
    if (getFileType(file.originalname, PHOTO_FILE_TYPES)) return callback(null, true);
    callback(Object.assign(new Error('Choose a JPEG or PNG photo.'), { status: 400, code: 'INVALID_FILE_TYPE' }));
  },
}).single('file');
const uploadLimiter = getRateLimitRegistry().limiter('profile-photo-upload', {
  limit: 10,
  windowMs: 15 * 60 * 1000,
  keyGenerator: req => req.user.emp_id,
  message: { error: 'Too many photo uploads. Please try again later.', code: 'RATE_LIMITED' },
});

function sendError(res, err) {
  if (err.code === 'ENOENT') {
    return res.status(404).json({ error: 'Your stored photo is unavailable. Upload a new photo.', code: 'FILE_MISSING' });
  }
  const status = err.status || 500;
  if (status === 500) console.error('Profile photo request failed:', err);
  res.status(status).json({
    error: status === 500 ? 'An internal server error occurred.' : err.message,
    code: status === 500 ? 'INTERNAL' : err.code,
  });
}

router.get('/', authenticate, async (req, res) => {
  try {
    res.set('Cache-Control', 'private, no-store');
    res.json(await service.getMetadata(req.user.emp_id));
  } catch (err) { sendError(res, err); }
});

router.get('/image', authenticate, async (req, res) => {
  try {
    const filePath = await service.getImage(req.user.emp_id);
    res.set({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
    res.type('image/jpeg').sendFile(filePath, err => {
      if (!err) return;
      if (!res.headersSent) sendError(res, err);
      else console.error('Profile photo response failed:', err);
    });
  } catch (err) { sendError(res, err); }
});

router.put('/', authenticate, uploadLimiter, createConcurrencyGate(2), (req, res) => {
  upload(req, res, async err => {
    if (err) {
      if (err instanceof multer.MulterError) {
        return sendError(res, Object.assign(new Error(err.code === 'LIMIT_FILE_SIZE'
          ? 'Choose a photo no larger than 2 MB.' : 'Upload one photo only, without other fields.'), {
          status: err.code === 'LIMIT_FILE_SIZE' ? 413 : 400,
          code: err.code === 'LIMIT_FILE_SIZE' ? 'RESOURCE_LIMIT' : 'VALIDATION_FAILED',
        }));
      }
      return sendError(res, err);
    }
    try {
      if (req.file && req.file.buffer.length > MAX_PHOTO_BYTES) {
        throw Object.assign(new Error('Choose a photo no larger than 2 MB.'), {
          status: 413, code: 'RESOURCE_LIMIT',
        });
      }
      res.set('Cache-Control', 'private, no-store');
      res.json(await service.save(req.user.emp_id, req.file));
    } catch (saveError) { sendError(res, saveError); }
  });
});

module.exports = router;
