const HR_ROLES = ['Super Administrator', 'HR Administrator'];

const ID_PREFIX_MAP = {
  Announcement: 'ANN',
  Memorandum:   'MEMO',
  Circular:     'CIRC',
  Order:        'ORD',
};

const { manilaToday, parseIsoDate: normalizeDate } = require('../../utils/manila-date');
const { safeFilename } = require('../compliance-records/document-file-rules');

const ANNOUNCEMENT_TYPES = Object.keys(ID_PREFIX_MAP);
const PRIORITIES = ['Low', 'Normal', 'High', 'Urgent'];
const TARGET_AUDIENCES = ['All Employees', 'Department'];

// `existing` holds the stored dates when editing, so an untouched legacy date
// is not rejected as "past" while any changed date must be today or later.
function validateAnnouncementInput(data, existing = null, now = new Date()) {
  const { announcement_type, priority, target_audience, department } = data;

  if (!ANNOUNCEMENT_TYPES.includes(announcement_type)) {
    throw createError(`Type must be one of: ${ANNOUNCEMENT_TYPES.join(', ')}.`, 400);
  }
  if (!PRIORITIES.includes(priority)) {
    throw createError(`Priority must be one of: ${PRIORITIES.join(', ')}.`, 400);
  }
  if (!TARGET_AUDIENCES.includes(target_audience)) {
    throw createError(`Target audience must be one of: ${TARGET_AUDIENCES.join(', ')}.`, 400);
  }

  const departmentName = typeof department === 'string' ? department.trim() : '';
  if (target_audience === 'Department' && !departmentName) {
    throw createError('Department is required when the target audience is a specific department.', 400);
  }

  const effective = normalizeDate(data.effective_date, 'Effective date');
  const expiry = normalizeDate(data.expiry_date, 'Expiry date');
  const today = manilaToday(now);

  if (effective && effective < today && effective !== existing?.effective_date) {
    throw createError('Effective date cannot be in the past.', 400);
  }
  if (expiry && expiry < today && expiry !== existing?.expiry_date) {
    throw createError('Expiry date cannot be in the past.', 400);
  }
  if (effective && expiry && expiry < effective) {
    throw createError('Expiry date cannot be earlier than the effective date.', 400);
  }

  return {
    effective_date: effective,
    expiry_date: expiry,
    department: target_audience === 'Department' ? departmentName : null,
  };
}

/**
 * @param {object} pool
 * @param {object} [deps]
 * @param {(filename: string) => void} [deps.deleteStoredFile] - removes an attachment file
 *   from disk (file-system concerns stay with the route layer)
 */
function createAnnouncementService(pool, { deleteStoredFile = () => {} } = {}) {
  // HR sees everything (with optional filters); employees see only published,
  // non-expired, targeted announcements.
  async function listAnnouncements(user, filters = {}) {
    const { type, published, department } = filters;
    const isHR = HR_ROLES.includes(user.role);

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
      WHERE a.archived_at IS NULL
    `;
    const params = [user.emp_id];
    let idx = 2;

    if (!isHR) {
      query += ` AND a.is_published = TRUE`;
      query += ` AND (a.expiry_date IS NULL OR a.expiry_date >= CURRENT_DATE)`;
      query += ` AND (a.target_audience = 'All Employees' OR a.department = $${idx++})`;
      params.push(user.department);
    } else {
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
    return result.rows;
  }

  async function markRead(user, id) {
    await pool.query(
      `INSERT INTO announcement_reads (announcement_id, emp_id, read_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (announcement_id, emp_id) DO NOTHING`,
      [id, user.emp_id]
    );
  }

  async function createAnnouncement(user, data = {}) {
    const {
      title, content, announcement_type, priority,
      target_audience, is_published,
    } = data;

    const validated = validateAnnouncementInput(data);

    const prefix = ID_PREFIX_MAP[announcement_type];
    const announcement_id = `${prefix}${Date.now().toString().slice(-8)}`;

    const result = await pool.query(
      `INSERT INTO announcements
         (announcement_id, title, content, announcement_type, priority,
          effective_date, expiry_date, target_audience, department,
          is_published, published_date, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       RETURNING *`,
      [
        announcement_id, title, content, announcement_type, priority,
        validated.effective_date, validated.expiry_date,
        target_audience, validated.department,
        !!is_published, is_published ? new Date() : null,
        user.emp_id,
      ]
    );

    try {
      await pool.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,NOW())`,
        [
          user.emp_id, 'ANNOUNCEMENT_CREATED', 'announcement', announcement_id,
          JSON.stringify({ title, type: announcement_type, published: !!is_published }),
          user.emp_id,
        ]
      );
    } catch (auditErr) {
      console.error('Audit log error:', auditErr);
    }

    return result.rows[0];
  }

  async function updateAnnouncement(id, data = {}) {
    const {
      title, content, announcement_type, priority,
      target_audience, is_published,
    } = data;

    const current = await pool.query(
      'SELECT effective_date::text AS effective_date, expiry_date::text AS expiry_date FROM announcements WHERE id = $1 AND archived_at IS NULL',
      [id]
    );
    if (current.rows.length === 0) {
      throw createError('Announcement not found.', 404);
    }
    const validated = validateAnnouncementInput(data, current.rows[0]);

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
       WHERE id = $10 AND archived_at IS NULL
       RETURNING *`,
      [
        title, content, announcement_type, priority,
        validated.effective_date, validated.expiry_date,
        target_audience, validated.department,
        !!is_published, id,
      ]
    );

    if (result.rows.length === 0) {
      throw createError('Announcement not found.', 404);
    }

    return result.rows[0];
  }

  // "Delete" archives the announcement (records retention): the row and its
  // attachments are kept, and it disappears from every list and download.
  async function deleteAnnouncement(id, user = null) {
    const result = await pool.query(
      `UPDATE announcements SET archived_at = NOW(), archived_by = $2, updated_at = NOW()
       WHERE id = $1 AND archived_at IS NULL RETURNING *`,
      [id, user?.emp_id || null]
    );
    if (result.rows.length === 0) {
      throw createError('Announcement not found.', 404);
    }
  }

  async function loadAttachments(id) {
    const result = await pool.query(
      'SELECT attachments FROM announcements WHERE id = $1 AND archived_at IS NULL',
      [id]
    );

    if (result.rows.length === 0) {
      throw createError('Announcement not found.', 404);
    }

    return result.rows[0].attachments || [];
  }

  async function saveAttachments(id, attachments) {
    await pool.query(
      'UPDATE announcements SET attachments = $1, updated_at = NOW() WHERE id = $2 AND archived_at IS NULL',
      [JSON.stringify(attachments), id]
    );
  }

  // file: { filename, originalname, size, mimetype } as produced by multer.
  // The caller is responsible for removing the stored file if this throws.
  async function addAttachment(user, id, file) {
    const attachments = await loadAttachments(id);

    attachments.push({
      filename: file.filename,
      originalName: safeFilename(file.originalname),
      size: file.size,
      mimetype: file.mimetype,
      uploadedAt: new Date().toISOString(),
      uploadedBy: user.emp_id
    });

    await saveAttachments(id, attachments);
    return attachments;
  }

  // Removing an attachment archives it (records retention): the file stays on
  // disk and the entry moves to archived_attachments with who/when, so it is
  // no longer listed or downloadable but can be recovered.
  async function removeAttachment(id, idxParam, user = null) {
    const idx = parseInt(idxParam);
    const attachments = await loadAttachments(id);

    if (!Number.isInteger(idx) || idx < 0 || idx >= attachments.length) {
      throw createError('Attachment not found.', 404);
    }

    const [removed] = attachments.splice(idx, 1);
    const archivedEntry = { ...removed, archived_at: new Date().toISOString(), archived_by: user?.emp_id || null };
    await pool.query(
      `UPDATE announcements
       SET attachments = $1,
           archived_attachments = COALESCE(archived_attachments, '[]'::jsonb) || $2::jsonb,
           updated_at = NOW()
       WHERE id = $3 AND archived_at IS NULL`,
      [JSON.stringify(attachments), JSON.stringify([archivedEntry]), id]
    );
    return attachments;
  }

  async function getAttachment(user, id, idxParam) {
    const idx = Number(idxParam);
    const result = await pool.query(
      `SELECT attachments FROM announcements a WHERE a.id = $1 AND a.archived_at IS NULL
       AND ($2::boolean OR (a.is_published = TRUE
         AND (a.expiry_date IS NULL OR a.expiry_date >= CURRENT_DATE)
         AND (a.target_audience = 'All Employees' OR a.department = $3)))`,
      [id, HR_ROLES.includes(user.role), user.department || null]
    );
    if (!result.rows.length) throw createError('Announcement not found.', 404);
    const attachments = result.rows[0].attachments || [];

    if (!Number.isInteger(idx) || idx < 0 || idx >= attachments.length) {
      throw createError('Attachment not found.', 404);
    }

    return { ...attachments[idx], originalName: safeFilename(attachments[idx].originalName) };
  }

  return {
    listAnnouncements,
    markRead,
    createAnnouncement,
    updateAnnouncement,
    deleteAnnouncement,
    addAttachment,
    removeAttachment,
    getAttachment,
  };
}

function createError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

module.exports = { createAnnouncementService };
