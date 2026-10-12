/**
 * Documents Routes
 * 
 * Manages employee 201 files and document repository
 */
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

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

// GET /api/documents - Get all documents (HR sees all, regular employees see their own)
router.get('/', authenticate, async (req, res) => {
  try {
    const isAdmin = ['Super Administrator', 'HR Administrator'].includes(req.user.role);

    let query = `
      SELECT ed.*, 
             u.first_name as uploader_first_name, 
             u.last_name as uploader_last_name
      FROM employee_documents ed
      LEFT JOIN employees u ON ed.uploaded_by = u.emp_id
    `;
    const params = [];

    if (!isAdmin) {
      query += ' WHERE ed.emp_id = $1';
      params.push(req.user.emp_id);
    }

    query += ' ORDER BY ed.upload_date DESC';

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error('GET /documents error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/documents/employee/:emp_id - Get employee's documents
router.get('/employee/:emp_id', authenticate, async (req, res) => {
  const { document_type } = req.query;
  const isAdmin = ['Super Administrator', 'HR Administrator'].includes(req.user.role);
  const isOwner = req.params.emp_id === req.user.emp_id;

  if (!isAdmin && !isOwner) {
    return res.status(403).json({ error: 'Access denied.' });
  }

  try {
    let query = `
      SELECT ed.*, 
             u.first_name as uploader_first_name, 
             u.last_name as uploader_last_name
      FROM employee_documents ed
      LEFT JOIN employees u ON ed.uploaded_by = u.emp_id
      WHERE ed.emp_id = $1
    `;
    const params = [req.params.emp_id];

    if (document_type) {
      query += ' AND ed.document_type = $2';
      params.push(document_type);
    }

    query += ' ORDER BY ed.upload_date DESC';

    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error('GET /documents/employee/:emp_id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// POST /api/documents/upload - Upload document
router.post('/upload', authenticate, upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded.' });
  }

  const { emp_id, document_type, title, description, is_confidential } = req.body;

  // Access control: employees may only file documents under their own record;
  // HR may file for anyone.
  const isUploaderHR = ['Super Administrator', 'HR Administrator'].includes(req.user.role);
  if (!isUploaderHR && emp_id !== req.user.emp_id) {
    fs.unlinkSync(req.file.path);
    return res.status(403).json({ error: 'Access denied. You can only upload documents to your own record.' });
  }

  try {
    const result = await pool.query(
      `INSERT INTO employee_documents 
       (emp_id, document_type, title, description, filename, file_path, file_size, mime_type, uploaded_by, is_confidential)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [
        emp_id,
        document_type,
        title,
        description,
        req.file.originalname,
        req.file.filename,
        req.file.size,
        req.file.mimetype,
        req.user.emp_id,
        is_confidential !== 'false'
      ]
    );

    // Log the upload action
    await pool.query(
      `INSERT INTO document_access_log (document_id, accessed_by, action, ip_address)
       VALUES ($1, $2, $3, $4)`,
      [result.rows[0].id, req.user.emp_id, 'UPLOAD', req.ip]
    );

    // Log to audit trail
    try {
      await pool.query(
        `INSERT INTO audit_trail 
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          emp_id,
          'DOCUMENT_UPLOADED',
          'document',
          result.rows[0].id.toString(),
          JSON.stringify({
            document_type,
            title,
            filename: req.file.originalname,
            file_size: req.file.size
          }),
          req.user.emp_id
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    res.status(201).json(result.rows[0]);
  } catch (err) {
    // Delete uploaded file if database insert fails
    fs.unlinkSync(req.file.path);
    console.error('POST /documents/upload error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/documents/:id/download - Download document
router.get('/:id/download', authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM employee_documents WHERE id = $1',
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Document not found.' });
    }

    const document = result.rows[0];

    // Check access permissions (only HR, owner, or Super Admin)
    const isOwner = document.emp_id === req.user.emp_id;
    const isHR = ['Super Administrator', 'HR Administrator'].includes(req.user.role);
    
    if (!isOwner && !isHR) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    // Log the download action
    await pool.query(
      `INSERT INTO document_access_log (document_id, accessed_by, action, ip_address)
       VALUES ($1, $2, $3, $4)`,
      [document.id, req.user.emp_id, 'DOWNLOAD', req.ip]
    );

    const filePath = resolveUpload(document.file_path);

    if (!filePath || !fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'File not found on server.' });
    }

    res.download(filePath, document.filename);
  } catch (err) {
    console.error('GET /documents/:id/download error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/documents/:id - Get document metadata
router.get('/:id', authenticate, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT ed.*, 
              u.first_name as uploader_first_name, 
              u.last_name as uploader_last_name,
              e.first_name as employee_first_name,
              e.last_name as employee_last_name
       FROM employee_documents ed
       LEFT JOIN employees u ON ed.uploaded_by = u.emp_id
       LEFT JOIN employees e ON ed.emp_id = e.emp_id
       WHERE ed.id = $1`,
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Document not found.' });
    }

    // Access permissions — same rule as /download (only owner or HR)
    const document = result.rows[0];
    const isOwner = document.emp_id === req.user.emp_id;
    const isHR = ['Super Administrator', 'HR Administrator'].includes(req.user.role);
    if (!isOwner && !isHR) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    // Log the view action
    await pool.query(
      `INSERT INTO document_access_log (document_id, accessed_by, action, ip_address)
       VALUES ($1, $2, $3, $4)`,
      [req.params.id, req.user.emp_id, 'VIEW', req.ip]
    );

    res.json(document);
  } catch (err) {
    console.error('GET /documents/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// DELETE /api/documents/:id - Delete document
router.delete('/:id', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM employee_documents WHERE id = $1',
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Document not found.' });
    }

    const document = result.rows[0];

    // Log to audit trail BEFORE deleting
    try {
      await pool.query(
        `INSERT INTO audit_trail 
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          document.emp_id,
          'DOCUMENT_DELETED',
          'document',
          document.id.toString(),
          JSON.stringify({
            document_type: document.document_type,
            title: document.title,
            filename: document.filename
          }),
          req.user.emp_id
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    // Log the delete action
    await pool.query(
      `INSERT INTO document_access_log (document_id, accessed_by, action, ip_address)
       VALUES ($1, $2, $3, $4)`,
      [document.id, req.user.emp_id, 'DELETE', req.ip]
    );

    // Delete from database
    await pool.query('DELETE FROM employee_documents WHERE id = $1', [req.params.id]);

    // Delete physical file
    const filePath = resolveUpload(document.file_path);
    if (filePath && fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }

    res.json({ message: 'Document deleted successfully.' });
  } catch (err) {
    console.error('DELETE /documents/:id error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/documents/:id/access-log - Get document access log
router.get('/:id/access-log', authenticate, requireRole('Super Administrator', 'HR Administrator'), async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT dal.*, e.first_name, e.last_name, e.position
       FROM document_access_log dal
       LEFT JOIN employees e ON dal.accessed_by = e.emp_id
       WHERE dal.document_id = $1
       ORDER BY dal.timestamp DESC`,
      [req.params.id]
    );

    res.json(result.rows);
  } catch (err) {
    console.error('GET /documents/:id/access-log error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

// GET /api/documents/types - Get document type categories
router.get('/types/all', authenticate, async (req, res) => {
  const documentTypes = [
    { value: 'NOSA', label: 'Notice of Salary Adjustment' },
    { value: 'PROMOTION', label: 'Promotion Document' },
    { value: 'EVALUATION', label: 'Performance Evaluation' },
    { value: 'TRAINING', label: 'Training Certificate' },
    { value: 'DISCIPLINARY', label: 'Disciplinary Action' },
    { value: 'CONTRACT', label: 'Employment Contract' },
    { value: 'CLEARANCE', label: 'Clearance Document' },
    { value: 'MEDICAL', label: 'Medical Certificate' },
    { value: 'OTHER', label: 'Other Document' }
  ];

  res.json(documentTypes);
});

module.exports = router;
