const { randomBytes } = require('crypto');
const { isHR, isSelf } = require('../../middleware/access');
const {
  MAX_FILE_SIZE,
  SIGNATURE_BYTES,
  ALLOWED_TYPES_LABEL,
  safeFilename,
  sanitizeDisplayName,
  getFileType,
  matchesSignature,
  withExtension,
} = require('./document-file-rules');
const { EMP_ID_PATTERN } = require('./document-storage');
const { proofEntries, proofSummary } = require('./pds-proof-rules');
const { ARCHIVE_ONLY_SLOTS, SLOT_SOURCE } = require('./archived-source-documents');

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

// file_path (the internal storage location) is never returned to clients.
const PUBLIC_COLUMNS = [
  'id', 'emp_id', 'subfolder_slot', 'document_type', 'title', 'description',
  'filename', 'file_size', 'mime_type', 'uploaded_by', 'upload_date',
  'updated_at', 'is_confidential',
  'pds_entry_key',
];
const SELECT_COLUMNS = PUBLIC_COLUMNS.map(column => `ed.${column}`).join(', ');
const RETURNING_COLUMNS = PUBLIC_COLUMNS.join(', ');

const DEFAULT_PER_PAGE = 25;
const MAX_PER_PAGE = 200;
const MAX_PAGE = 100000;

// archivedSources (optional): reads the leave/overtime documents shown in folders 7 and 8.
function createDocumentService({ pool, folderService, storage, archivedSources = null }) {
  const canRead = (user, empId) => isHR(user) || isSelf(user, empId);

  function requireHR(user) {
    if (!isHR(user)) {
      throw createError('Only HR staff can manage employee documents.', 403, 'FORBIDDEN');
    }
  }

  function requireReader(user, empId) {
    if (!canRead(user, empId)) {
      throw createError('Access denied. You can only open your own documents.', 403, 'FORBIDDEN');
    }
  }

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

  // The "View Log" source. Failure to record an action fails the action.
  async function logAccess(db, documentId, user, action, ip) {
    await db.query(
      `INSERT INTO document_access_log (document_id, accessed_by, action, ip_address)
       VALUES ($1, $2, $3, $4)`,
      [documentId, user.emp_id, action, ip]
    );
  }

  async function withTransaction(work) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('Document transaction rollback error:', rollbackError.message);
      }
      throw err;
    } finally {
      client.release();
    }
  }

  async function requireEmployee(empId, db = pool) {
    if (!EMP_ID_PATTERN.test(String(empId || ''))) {
      throw createError('Employee not found.', 404, 'NOT_FOUND');
    }
    const result = await db.query('SELECT emp_id, pds FROM employees WHERE emp_id = $1', [empId]);
    if (result.rows.length === 0) throw createError('Employee not found.', 404, 'NOT_FOUND');
    return result.rows[0];
  }

  // One row per employee for the Document Repository (HR only).
  async function listEmployeeIndex(user, query = {}) {
    requireHR(user);
    const { page, perPage, offset } = parsePaging(query);
    const search = sanitizeDisplayName(query.search, 100);

    const params = [];
    let where = '';
    if (search) {
      params.push(`%${escapeLike(search)}%`);
      where = `WHERE (e.emp_id ILIKE $1
        OR e.first_name ILIKE $1 OR e.last_name ILIKE $1
        OR (e.first_name || ' ' || e.last_name) ILIKE $1
        OR (e.last_name || ', ' || e.first_name) ILIKE $1
        OR (e.last_name || ' ' || e.first_name) ILIKE $1)`;
    }

    const totalResult = await pool.query(
      `SELECT COUNT(*)::int AS total FROM employees e ${where}`,
      params
    );
    const total = totalResult.rows[0].total;

    const rows = await pool.query(
      `SELECT e.emp_id, e.first_name, e.last_name, e."position" AS position,
              COALESCE(d.name, e.department) AS office, e.status,
              COALESCE(agg.document_count, 0) AS document_count,
              agg.last_updated
       FROM employees e
       LEFT JOIN departments d ON d.id = e.deployed_department_id
       LEFT JOIN (
         SELECT emp_id,
                COUNT(*) FILTER (WHERE archived_at IS NULL)::int AS document_count,
                MAX(updated_at) AS last_updated
         FROM employee_documents
         GROUP BY emp_id
       ) agg ON agg.emp_id = e.emp_id
       ${where}
       ORDER BY e.last_name, e.first_name, e.emp_id
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, perPage, offset]
    );

    return pageOf(rows.rows, page, perPage, total);
  }

  async function listSubfolders() {
    return folderService.listSubfolders();
  }

  // The employee's subfolders with file counts. Counts exclude archived files.
  async function listEmployeeFolders(user, empId) {
    requireReader(user, empId);
    const employee = await requireEmployee(empId);

    const result = await pool.query(
      `SELECT s.slot, s.name,
              COALESCE(c.document_count, 0) AS document_count,
              c.last_updated
       FROM document_subfolders s
       LEFT JOIN (
         SELECT subfolder_slot,
                COUNT(*)::int AS document_count,
                MAX(updated_at) AS last_updated
         FROM employee_documents
         WHERE emp_id = $1 AND archived_at IS NULL
         GROUP BY subfolder_slot
       ) c ON c.subfolder_slot = s.slot
       ORDER BY s.slot`,
      [empId]
    );

    const proofDocuments = await pool.query(
      `SELECT subfolder_slot, pds_entry_key, file_path FROM employee_documents
       WHERE emp_id = $1 AND archived_at IS NULL AND pds_entry_key IS NOT NULL`,
      [empId]
    );
    const available = [];
    for (const document of proofDocuments.rows) {
      if (await storage.exists(document.file_path)) available.push(document);
    }
    // Folders 7 and 8 are filled from the Leave and Overtime modules: add what those hold.
    const archived = archivedSources ? await archivedSources.counts(empId) : {};
    const folders = result.rows.map(folder => {
      const extra = archived[folder.slot];
      return {
        ...folder,
        ...(extra ? {
          document_count: Number(folder.document_count) + extra.count,
          last_updated: [folder.last_updated, extra.last_updated].filter(Boolean).sort().pop() || null,
          read_only: true,
        } : {}),
        proof: proofSummary(employee.pds, folder.slot, available),
      };
    });
    return {
      emp_id: employee.emp_id,
      folders,
      total_documents: folders.reduce((sum, folder) => sum + Number(folder.document_count), 0),
    };
  }

  async function listFolderDocuments(user, empId, slot, query = {}) {
    requireReader(user, empId);
    await requireEmployee(empId);
    const folder = await folderService.getSubfolder(slot);
    const { page, perPage, offset } = parsePaging(query);

    if (archivedSources && SLOT_SOURCE[folder.slot]) {
      const items = await archivedSources.list(empId, folder.slot);
      return { folder: { ...folder, read_only: true }, ...pageOf(items.slice(offset, offset + perPage), page, perPage, items.length) };
    }

    const params = [empId, folder.slot];
    let filter = '';
    if (query.document_type) {
      params.push(String(query.document_type).slice(0, 50));
      filter = ` AND ed.document_type = $${params.length}`;
    }

    const totalResult = await pool.query(
      `SELECT COUNT(*)::int AS total FROM employee_documents ed
       WHERE ed.emp_id = $1 AND ed.subfolder_slot = $2 AND ed.archived_at IS NULL${filter}`,
      params
    );

    const rows = await pool.query(
      `SELECT ${SELECT_COLUMNS},
              u.first_name AS uploader_first_name, u.last_name AS uploader_last_name
       FROM employee_documents ed
       LEFT JOIN employees u ON ed.uploaded_by = u.emp_id
       WHERE ed.emp_id = $1 AND ed.subfolder_slot = $2 AND ed.archived_at IS NULL${filter}
       ORDER BY ed.upload_date DESC, ed.id DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, perPage, offset]
    );

    return {
      folder,
      ...pageOf(rows.rows, page, perPage, totalResult.rows[0].total),
    };
  }

  // Legacy flat listings (kept for existing callers; archived files excluded).
  // HR sees all documents, regular employees see their own.
  async function listDocuments(user) {
    let query = `
      SELECT ${SELECT_COLUMNS},
             u.first_name as uploader_first_name,
             u.last_name as uploader_last_name
      FROM employee_documents ed
      LEFT JOIN employees u ON ed.uploaded_by = u.emp_id
      WHERE ed.archived_at IS NULL
    `;
    const params = [];

    if (!isHR(user)) {
      query += ' AND ed.emp_id = $1';
      params.push(user.emp_id);
    }

    query += ' ORDER BY ed.upload_date DESC';

    const result = await pool.query(query, params);
    return result.rows;
  }

  async function listEmployeeDocuments(user, empId, filters = {}) {
    if (!canRead(user, empId)) {
      throw createError('Access denied.', 403, 'FORBIDDEN');
    }

    let query = `
      SELECT ${SELECT_COLUMNS},
             u.first_name as uploader_first_name,
             u.last_name as uploader_last_name
      FROM employee_documents ed
      LEFT JOIN employees u ON ed.uploaded_by = u.emp_id
      WHERE ed.emp_id = $1 AND ed.archived_at IS NULL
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

  // file: { originalname, path, size } as produced by multer disk storage. The
  // temp file is always removed or moved before this returns or throws.
  async function uploadDocument(user, body = {}, file, ip) {
    let storedPath = null;
    try {
      if (!file) throw createError('Choose a file to upload.', 400, 'VALIDATION_FAILED');
      const empId = String(body.emp_id || '').trim();
      const entryKey = body.pds_entry_key || null;
      if (entryKey) requireReader(user, empId);
      else requireHR(user);
      if (entryKey && !/^[a-f0-9]{64}$/.test(entryKey)) {
        throw createError('Choose a valid saved PDS entry.', 400, 'VALIDATION_FAILED');
      }
      const documentType = sanitizeDisplayName(body.document_type, 50);
      if (!documentType) {
        throw createError('Select a document type before uploading.', 400, 'VALIDATION_FAILED');
      }
      const fileName = safeFilename(file.originalname);
      const title = sanitizeDisplayName(body.title) || sanitizeDisplayName(file.originalname);
      if (!title) throw createError('Enter a title for the document.', 400, 'VALIDATION_FAILED');
      const description = sanitizeDisplayName(body.description, 1000) || null;

      const type = getFileType(fileName);
      if (!type) {
        throw createError(`This file type is not allowed. Upload a ${ALLOWED_TYPES_LABEL} file.`, 400, 'INVALID_FILE_TYPE');
      }
      if (!Number.isFinite(file.size) || file.size <= 0) {
        throw createError('The file is empty. Choose a file with content.', 400, 'VALIDATION_FAILED');
      }
      if (file.size > MAX_FILE_SIZE) {
        throw createError('The file is larger than 10 MB. Choose a smaller file.', 413, 'FILE_TOO_LARGE');
      }
      const header = await storage.readHeader(file.path, SIGNATURE_BYTES);
      if (!matchesSignature(type.extension, header)) {
        throw createError(`The file content does not match its ${type.extension} extension. Upload a valid ${ALLOWED_TYPES_LABEL} file.`, 400, 'INVALID_FILE_TYPE');
      }

      const subfolder = await folderService.getSubfolder(body.subfolder ?? body.subfolder_slot);
      if (ARCHIVE_ONLY_SLOTS.includes(Number(subfolder.slot))) {
        throw createError(
          `"${subfolder.name}" is filled automatically from the ${SLOT_SOURCE[Number(subfolder.slot)] === 'leave' ? 'Leave' : 'Overtime'} module. Upload other documents to "Other Supporting Documents (Archive)".`,
          400,
          'VALIDATION_FAILED'
        );
      }
      await requireEmployee(empId);

      const storedName = `${randomBytes(6).toString('hex')}-${fileName}`;

      const document = await withTransaction(async client => {
        if (entryKey) {
          const current = await client.query('SELECT pds FROM employees WHERE emp_id = $1 FOR SHARE', [empId]);
          if (!proofEntries(current.rows[0]?.pds, subfolder.slot).some(entry => entry.key === entryKey)) {
            throw createError('This PDS entry has changed. Reload the profile and select a saved entry.', 409, 'CONFLICT');
          }
        }
        await folderService.ensureEmployeeFolder(client, empId, subfolder.slot);
        storedPath = await storage.save(file.path, empId, subfolder.slot, storedName);
        const result = await client.query(
          `INSERT INTO employee_documents
           (emp_id, subfolder_slot, document_type, title, description, filename, file_path,
            file_size, mime_type, uploaded_by, is_confidential, pds_entry_key)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           RETURNING ${RETURNING_COLUMNS}`,
          [
            empId, subfolder.slot, documentType, title, description, fileName, storedPath,
            file.size, type.mime, user.emp_id, body.is_confidential !== 'false',
            entryKey,
          ]
        );
        await logAccess(client, result.rows[0].id, user, 'UPLOAD', ip);
        return result.rows[0];
      });

      await audit([
        empId,
        'DOCUMENT_UPLOADED',
        'document',
        document.id.toString(),
        JSON.stringify({
          document_type: documentType,
          title,
          filename: fileName,
          file_size: file.size,
          subfolder: subfolder.slot,
        }),
        user.emp_id
      ]);

      return document;
    } catch (err) {
      if (storedPath) await storage.discardStored(storedPath);
      throw err;
    } finally {
      if (file) await storage.discard(file.path);
    }
  }

  async function loadActiveDocument(db, id, { forUpdate = false } = {}) {
    const result = await db.query(
      `SELECT * FROM employee_documents WHERE id = $1 AND archived_at IS NULL${forUpdate ? ' FOR UPDATE' : ''}`,
      [parseId(id)]
    );
    if (result.rows.length === 0) throw createError('Document not found.', 404, 'NOT_FOUND');
    return result.rows[0];
  }

  // Returns the document row and its absolute path after the access check and
  // download log; the caller streams the file.
  async function getDocumentForDownload(user, id, ip) {
    const document = await loadActiveDocument(pool, id);
    requireReader(user, document.emp_id);

    const filePath = storage.resolve(document.file_path);
    if (!filePath || !(await storage.exists(document.file_path))) {
      throw createError('This file is missing from storage. Contact ICT or the Records Officer.', 404, 'FILE_MISSING');
    }

    await logAccess(pool, document.id, user, 'DOWNLOAD', ip);
    return { document: publicDocument(document), filePath };
  }

  // A leave or overtime document shown in folder 7 or 8. Same access rule as any employee document:
  // HR, or the employee it belongs to. The download is recorded in the audit trail.
  async function getArchivedDownload(user, source, requestId, fileId) {
    if (!archivedSources) throw createError('Document not found.', 404, 'NOT_FOUND');
    const found = await archivedSources.resolve(source, requestId, fileId);
    if (!found) throw createError('Document not found.', 404, 'NOT_FOUND');
    requireReader(user, found.emp_id);
    if (!(await archivedSources.exists(found.filePath))) {
      throw createError('This file is missing from storage. Contact ICT or the Records Officer.', 404, 'FILE_MISSING');
    }
    await audit([
      found.emp_id,
      'ARCHIVED_DOCUMENT_DOWNLOADED',
      'document',
      found.reference,
      JSON.stringify({ source, filename: found.filename }),
      user.emp_id,
    ]);
    return { filename: found.filename, filePath: found.filePath };
  }

  async function getDocument(user, id, ip) {
    const parsedId = parseId(id);
    const result = await pool.query(
      `SELECT ${SELECT_COLUMNS},
              u.first_name as uploader_first_name,
              u.last_name as uploader_last_name,
              e.first_name as employee_first_name,
              e.last_name as employee_last_name
       FROM employee_documents ed
       LEFT JOIN employees u ON ed.uploaded_by = u.emp_id
       LEFT JOIN employees e ON ed.emp_id = e.emp_id
       WHERE ed.id = $1 AND ed.archived_at IS NULL`,
      [parsedId]
    );

    if (result.rows.length === 0) {
      throw createError('Document not found.', 404, 'NOT_FOUND');
    }

    const document = result.rows[0];
    requireReader(user, document.emp_id);

    await logAccess(pool, parsedId, user, 'VIEW', ip);
    return document;
  }

  async function renameDocument(user, id, body = {}, ip) {
    requireHR(user);
    const title = sanitizeDisplayName(body.title);
    if (!title) throw createError('Enter a new name for the file.', 400, 'VALIDATION_FAILED');

    const { previous, updated } = await withTransaction(async client => {
      const current = await loadActiveDocument(client, id, { forUpdate: true });
      const extension = getFileType(current.filename)?.extension;
      const filename = extension ? withExtension(safeFilename(title), extension) : safeFilename(title);
      const result = await client.query(
        `UPDATE employee_documents
         SET title = $1, filename = $2, updated_at = NOW()
         WHERE id = $3
         RETURNING ${RETURNING_COLUMNS}`,
        [title, filename, current.id]
      );
      await logAccess(client, current.id, user, 'RENAME', ip);
      return { previous: current, updated: result.rows[0] };
    });

    await audit([
      previous.emp_id,
      'DOCUMENT_RENAMED',
      'document',
      previous.id.toString(),
      JSON.stringify({
        old_title: previous.title,
        new_title: updated.title,
        old_filename: previous.filename,
        new_filename: updated.filename,
      }),
      user.emp_id
    ]);

    return updated;
  }

  // Records retention (AGENTS.md §5): a document is archived, never deleted;
  // the stored file stays on disk until NAP-authorised disposal.
  async function archiveDocument(user, id, body = {}, ip) {
    requireHR(user);
    const reason = sanitizeDisplayName(body.reason, 255) || null;

    const archived = await withTransaction(async client => {
      const current = await loadActiveDocument(client, id, { forUpdate: true });
      const result = await client.query(
        `UPDATE employee_documents
         SET archived_at = NOW(), archived_by = $2, archive_reason = $3, updated_at = NOW()
         WHERE id = $1
         RETURNING ${RETURNING_COLUMNS}`,
        [current.id, user.emp_id, reason]
      );
      await logAccess(client, current.id, user, 'ARCHIVE', ip);
      return result.rows[0];
    });

    await audit([
      archived.emp_id,
      'DOCUMENT_ARCHIVED',
      'document',
      archived.id.toString(),
      JSON.stringify({
        document_type: archived.document_type,
        title: archived.title,
        filename: archived.filename,
        subfolder: archived.subfolder_slot,
        reason,
      }),
      user.emp_id
    ]);

    return archived;
  }

  async function getAccessLog(id) {
    const result = await pool.query(
      `SELECT dal.*, e.first_name, e.last_name, e.position
       FROM document_access_log dal
       LEFT JOIN employees e ON dal.accessed_by = e.emp_id
       WHERE dal.document_id = $1
       ORDER BY dal.timestamp DESC, dal.id DESC`,
      [parseId(id)]
    );
    return result.rows;
  }

  function listDocumentTypes() {
    return DOCUMENT_TYPES;
  }

  return {
    listEmployeeIndex,
    listSubfolders,
    listEmployeeFolders,
    listFolderDocuments,
    listDocuments,
    listEmployeeDocuments,
    uploadDocument,
    getDocumentForDownload,
    getArchivedDownload,
    getDocument,
    renameDocument,
    archiveDocument,
    getAccessLog,
    listDocumentTypes,
  };
}

function publicDocument(row) {
  const copy = { ...row };
  delete copy.file_path;
  return copy;
}

function parseId(value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) {
    throw createError('Document not found.', 404, 'NOT_FOUND');
  }
  return id;
}

function parsePaging(query) {
  const page = Math.min(MAX_PAGE, Math.max(1, Math.floor(Number(query.page)) || 1));
  const requested = Math.floor(Number(query.per_page)) || DEFAULT_PER_PAGE;
  const perPage = Math.min(MAX_PER_PAGE, Math.max(1, requested));
  return { page, perPage, offset: (page - 1) * perPage };
}

function pageOf(data, page, perPage, total) {
  return { data, page, per_page: perPage, total, total_pages: Math.max(1, Math.ceil(total / perPage)) };
}

// Search text is user input: wildcard characters are matched literally.
function escapeLike(value) {
  return String(value).replace(/[\\%_]/g, character => `\\${character}`);
}

function createError(message, status = 400, code) {
  const error = new Error(message);
  error.status = status;
  if (code) error.code = code;
  return error;
}

module.exports = { createDocumentService, DOCUMENT_TYPES };
