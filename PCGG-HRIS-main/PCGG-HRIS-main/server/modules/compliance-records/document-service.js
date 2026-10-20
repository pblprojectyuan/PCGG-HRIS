const HR_ROLES = ['Super Administrator', 'HR Administrator'];

const DOCUMENT_TYPES = [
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

function createDocumentService(pool) {
  const isHR = (user) => HR_ROLES.includes(user.role);

  async function audit(values) {
    try {
      await pool.query(
        `INSERT INTO audit_trail 
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        values
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }
  }

  async function logAccess(documentId, user, action, ip) {
    await pool.query(
      `INSERT INTO document_access_log (document_id, accessed_by, action, ip_address)
       VALUES ($1, $2, $3, $4)`,
      [documentId, user.emp_id, action, ip]
    );
  }

  // HR sees all documents, regular employees see their own
  async function listDocuments(user) {
    let query = `
      SELECT ed.*, 
             u.first_name as uploader_first_name, 
             u.last_name as uploader_last_name
      FROM employee_documents ed
      LEFT JOIN employees u ON ed.uploaded_by = u.emp_id
    `;
    const params = [];

    if (!isHR(user)) {
      query += ' WHERE ed.emp_id = $1';
      params.push(user.emp_id);
    }

    query += ' ORDER BY ed.upload_date DESC';

    const result = await pool.query(query, params);
    return result.rows;
  }

  async function listEmployeeDocuments(user, empId, filters = {}) {
    const isOwner = empId === user.emp_id;
    if (!isHR(user) && !isOwner) {
      throw createError('Access denied.', 403);
    }

    let query = `
      SELECT ed.*, 
             u.first_name as uploader_first_name, 
             u.last_name as uploader_last_name
      FROM employee_documents ed
      LEFT JOIN employees u ON ed.uploaded_by = u.emp_id
      WHERE ed.emp_id = $1
    `;
    const params = [empId];

    if (filters.document_type) {
      query += ' AND ed.document_type = $2';
      params.push(filters.document_type);
    }

    query += ' ORDER BY ed.upload_date DESC';

    const result = await pool.query(query, params);
    return result.rows;
  }

  // file: { originalname, filename, size, mimetype } as produced by multer
  async function uploadDocument(user, body, file, ip) {
    if (!file) {
      throw createError('No file uploaded.', 400);
    }

    const { emp_id, document_type, title, description, is_confidential } = body;

    // Employees may only file documents under their own record; HR may file for anyone.
    if (!isHR(user) && emp_id !== user.emp_id) {
      throw createError('Access denied. You can only upload documents to your own record.', 403);
    }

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
        file.originalname,
        file.filename,
        file.size,
        file.mimetype,
        user.emp_id,
        is_confidential !== 'false'
      ]
    );

    await logAccess(result.rows[0].id, user, 'UPLOAD', ip);

    await audit([
      emp_id,
      'DOCUMENT_UPLOADED',
      'document',
      result.rows[0].id.toString(),
      JSON.stringify({
        document_type,
        title,
        filename: file.originalname,
        file_size: file.size
      }),
      user.emp_id
    ]);

    return result.rows[0];
  }

  // Returns the document row after the access check and download log; the
  // caller resolves and streams the physical file.
  async function getDocumentForDownload(user, id, ip) {
    const result = await pool.query(
      'SELECT * FROM employee_documents WHERE id = $1',
      [id]
    );

    if (result.rows.length === 0) {
      throw createError('Document not found.', 404);
    }

    const document = result.rows[0];

    // Only HR or the owner
    if (document.emp_id !== user.emp_id && !isHR(user)) {
      throw createError('Access denied.', 403);
    }

    await logAccess(document.id, user, 'DOWNLOAD', ip);
    return document;
  }

  async function getDocument(user, id, ip) {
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
      [id]
    );

    if (result.rows.length === 0) {
      throw createError('Document not found.', 404);
    }

    // Same rule as download: only owner or HR
    const document = result.rows[0];
    if (document.emp_id !== user.emp_id && !isHR(user)) {
      throw createError('Access denied.', 403);
    }

    await logAccess(id, user, 'VIEW', ip);
    return document;
  }

  // Removes the DB row and returns it so the caller can delete the physical file.
  async function deleteDocument(user, id, ip) {
    const result = await pool.query(
      'SELECT * FROM employee_documents WHERE id = $1',
      [id]
    );

    if (result.rows.length === 0) {
      throw createError('Document not found.', 404);
    }

    const document = result.rows[0];

    // Audit BEFORE deleting
    await audit([
      document.emp_id,
      'DOCUMENT_DELETED',
      'document',
      document.id.toString(),
      JSON.stringify({
        document_type: document.document_type,
        title: document.title,
        filename: document.filename
      }),
      user.emp_id
    ]);

    await logAccess(document.id, user, 'DELETE', ip);
    await pool.query('DELETE FROM employee_documents WHERE id = $1', [id]);

    return document;
  }

  async function getAccessLog(id) {
    const result = await pool.query(
      `SELECT dal.*, e.first_name, e.last_name, e.position
       FROM document_access_log dal
       LEFT JOIN employees e ON dal.accessed_by = e.emp_id
       WHERE dal.document_id = $1
       ORDER BY dal.timestamp DESC`,
      [id]
    );
    return result.rows;
  }

  function listDocumentTypes() {
    return DOCUMENT_TYPES;
  }

  return {
    listDocuments,
    listEmployeeDocuments,
    uploadDocument,
    getDocumentForDownload,
    getDocument,
    deleteDocument,
    getAccessLog,
    listDocumentTypes,
  };
}

function createError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createDocumentService, DOCUMENT_TYPES };
