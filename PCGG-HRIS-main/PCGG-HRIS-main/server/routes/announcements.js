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

// ---------------------------------------------------------------------------
// GET /api/announcements
// ---------------------------------------------------------------------------
router.get('/', authenticate, async (req, res) => {
  try {
    const { type, published, department } = req.query;
    const isHR = ['Super Administrator', 'HR Administrator'].includes(req.user.role);

    let query = `
      SELECT
        a.*,
        e.first_name  AS author_first_name,
        e.last_name   AS author_last_name,
        ar.read_at    AS user_read_at,
        (SELECT COUNT(*) FROM announcement_reads WHERE announcement_id = a.id) AS read_count,
        (SELECT COUNT(DISTINCT emp_id) FROM employees WHERE status = 'Active' 
         AND (a.target_audience = 'All Employees' OR department = a.department)) AS target_count
      FROM announcements a
      LEFT JOIN employees e ON a.created_by = e.emp_id
      LEFT JOIN announcement_reads ar ON a.id = ar.announcement_id AND ar.emp_id = $1
      WHERE 1=1
    `;
    const params = [req.user.emp_id];
    let idx = 2;

    if (!isHR) {
      // Employees only see published, non-expired, targeted announcements
      query += ` AND a.is_published = TRUE`;
      query += ` AND (a.expiry_date IS NULL OR a.expiry_date >= CURRENT_DATE)`;
      query += ` AND (a.target_audience = 'All Employees' OR a.department = $${idx++})`;
      params.push(req.user.department);
    } else {
      // HR can filter by published status
      if (published !== undefined && published !== '') {
        query += ` AND a.is_published = $${idx++}`;
        params.push(published === 'true');
      }
      if (department) {
        query += ` AND a.department = $${idx++}`;
        params.push(department);
      }
    }

    if (type) {
      query += ` AND a.announcement_type = $${idx++}`;
      params.push(type);
    }

    query += ' ORDER BY a.created_at DESC';

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error('GET /announcements error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// POST /api/announcements/:id/mark-read
// ---------------------------------------------------------------------------
router.post('/:id/mark-read', authenticate, async (req, res) => {
  try {
    await pool.query(
      `INSERT INTO announcement_reads (announcement_id, emp_id, read_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (announcement_id, emp_id) DO NOTHING`,
      [req.params.id, req.user.emp_id]
    );
    res.json({ message: 'Marked as read.' });
  } catch (err) {
    console.error('POST /announcements/:id/mark-read error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// ---------------------------------------------------------------------------
// POST /api/announcements
// ---------------------------------------------------------------------------
router.post(
  '/',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    const {
      title, content, announcement_type, priority,
      effective_date, expiry_date, target_audience,
      department, is_published,
    } = req.body;

    try {
      const prefixMap = {
        Announcement: 'ANN',
        Memorandum:   'MEMO',
        Circular:     'CIRC',
        Order:        'ORD',
      };
      const prefix = prefixMap[announcement_type] || 'ANN';
      const announcement_id = `${prefix}${Date.now().toString().slice(-8)}`;

      const result = await pool.query(
        `INSERT INTO announcements
           (announcement_id, title, content, announcement_type, priority,
            effective_date, expiry_date, target_audience, department,
            is_published, published_date, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         RETURNING *`,
        [
          announcement_id, title, content, announcement_type, priority || 'Normal',
          effective_date || null, expiry_date || null,
          target_audience || 'All Employees', department || null,
          !!is_published, is_published ? new Date() : null,
          req.user.emp_id,
        ]
      );

      try {
        await pool.query(
          `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,NOW())`,
          [
            req.user.emp_id, 'ANNOUNCEMENT_CREATED', 'announcement', announcement_id,
            JSON.stringify({ title, type: announcement_type, published: !!is_published }),
            req.user.emp_id,
          ]
        );
      } catch (auditErr) {
        console.error('Audit log error:', auditErr);
      }

      res.status(201).json(result.rows[0]);
    } catch (err) {
      console.error('POST /announcements error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// ---------------------------------------------------------------------------
// PUT /api/announcements/:id
// ---------------------------------------------------------------------------
router.put(
  '/:id',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    const {
      title, content, announcement_type, priority,
      effective_date, expiry_date, target_audience,
      department, is_published,
    } = req.body;

    try {
      const result = await pool.query(
        `UPDATE announcements
         SET title            = $1,
             content          = $2,
             announcement_type = $3,
             priority         = $4,
             effective_date   = $5,
             expiry_date      = $6,
             target_audience  = $7,
             department       = $8,
             is_published     = $9,
             published_date   = CASE
               WHEN $9 = TRUE AND published_date IS NULL THEN NOW()
               ELSE published_date
             END,
             updated_at       = NOW()
         WHERE id = $10
         RETURNING *`,
        [
          title, content, announcement_type, priority || 'Normal',
          effective_date || null, expiry_date || null,
          target_audience || 'All Employees', department || null,
          !!is_published, req.params.id,
        ]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({ error: 'Announcement not found.' });
      }

      res.json(result.rows[0]);
    } catch (err) {
      console.error('PUT /announcements/:id error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// ---------------------------------------------------------------------------
// DELETE /api/announcements/:id
// ---------------------------------------------------------------------------
router.delete(
  '/:id',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    try {
      const result = await pool.query(
        'DELETE FROM announcements WHERE id = $1 RETURNING *',
        [req.params.id]
      );
      if (result.rows.length === 0) {
        return res.status(404).json({ error: 'Announcement not found.' });
      }
      res.json({ message: 'Announcement deleted.' });
    } catch (err) {
      console.error('DELETE /announcements/:id error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// ---------------------------------------------------------------------------
// POST /api/announcements/:id/upload  (HR only)
// ---------------------------------------------------------------------------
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

      // Get current attachments
      const result = await pool.query(
        'SELECT attachments FROM announcements WHERE id = $1',
        [req.params.id]
      );

      if (result.rows.length === 0) {
        // Clean up uploaded file
        fs.unlinkSync(req.file.path);
        return res.status(404).json({ error: 'Announcement not found.' });
      }

      const attachments = result.rows[0].attachments || [];
      
      // Add new attachment
      attachments.push({
        filename: req.file.filename,
        originalName: req.file.originalname,
        size: req.file.size,
        mimetype: req.file.mimetype,
        uploadedAt: new Date().toISOString(),
        uploadedBy: req.user.emp_id
      });

      // Update database
      await pool.query(
        'UPDATE announcements SET attachments = $1, updated_at = NOW() WHERE id = $2',
        [JSON.stringify(attachments), req.params.id]
      );

      res.json({ message: 'File uploaded successfully.', attachments });
    } catch (err) {
      // Clean up file if there was an error
      if (req.file && fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }
      console.error('POST /announcements/:id/upload error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// ---------------------------------------------------------------------------
// DELETE /api/announcements/:id/attachment/:idx  (HR only)
// ---------------------------------------------------------------------------
router.delete(
  '/:id/attachment/:idx',
  authenticate,
  requireRole('Super Administrator', 'HR Administrator'),
  async (req, res) => {
    try {
      const idx = parseInt(req.params.idx);
      
      // Get current attachments
      const result = await pool.query(
        'SELECT attachments FROM announcements WHERE id = $1',
        [req.params.id]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({ error: 'Announcement not found.' });
      }

      const attachments = result.rows[0].attachments || [];
      
      if (idx < 0 || idx >= attachments.length) {
        return res.status(404).json({ error: 'Attachment not found.' });
      }

      // Delete file from disk
      const attachment = attachments[idx];
      const filePath = resolveUpload(attachment.filename);
      if (filePath && fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }

      // Remove from array
      attachments.splice(idx, 1);

      // Update database
      await pool.query(
        'UPDATE announcements SET attachments = $1, updated_at = NOW() WHERE id = $2',
        [JSON.stringify(attachments), req.params.id]
      );

      res.json({ message: 'Attachment deleted successfully.', attachments });
    } catch (err) {
      console.error('DELETE /announcements/:id/attachment/:idx error:', err);
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  }
);

// ---------------------------------------------------------------------------
// GET /api/announcements/:id/download/:idx
// ---------------------------------------------------------------------------
router.get('/:id/download/:idx', authenticate, async (req, res) => {
  try {
    const idx = parseInt(req.params.idx);
    
    // Get attachments
    const result = await pool.query(
      'SELECT attachments FROM announcements WHERE id = $1',
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Announcement not found.' });
    }

    const attachments = result.rows[0].attachments || [];
    
    if (idx < 0 || idx >= attachments.length) {
      return res.status(404).json({ error: 'Attachment not found.' });
    }

    const attachment = attachments[idx];
    const filePath = resolveUpload(attachment.filename);

    if (!filePath || !fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'File not found on server.' });
    }

    res.download(filePath, attachment.originalName);
  } catch (err) {
    console.error('GET /announcements/:id/download/:idx error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

module.exports = router;
