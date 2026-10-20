const HR_ROLES = ['Super Administrator', 'HR Administrator'];

const ID_PREFIX_MAP = {
  Announcement: 'ANN',
  Memorandum:   'MEMO',
  Circular:     'CIRC',
  Order:        'ORD',
};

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
      WHERE 1=1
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
      effective_date, expiry_date, target_audience,
      department, is_published,
    } = data;

    const prefix = ID_PREFIX_MAP[announcement_type] || 'ANN';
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
      effective_date, expiry_date, target_audience,
      department, is_published,
    } = data;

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
        !!is_published, id,
      ]
    );

    if (result.rows.length === 0) {
      throw createError('Announcement not found.', 404);
    }

    return result.rows[0];
  }

  // NOTE: hard delete preserved from the original route (out of scope to convert)
  async function deleteAnnouncement(id) {
    const result = await pool.query(
      'DELETE FROM announcements WHERE id = $1 RETURNING *',
      [id]
    );
    if (result.rows.length === 0) {
      throw createError('Announcement not found.', 404);
    }
  }

  async function loadAttachments(id) {
    const result = await pool.query(
      'SELECT attachments FROM announcements WHERE id = $1',
      [id]
    );

    if (result.rows.length === 0) {
      throw createError('Announcement not found.', 404);
    }

    return result.rows[0].attachments || [];
  }

  async function saveAttachments(id, attachments) {
    await pool.query(
      'UPDATE announcements SET attachments = $1, updated_at = NOW() WHERE id = $2',
      [JSON.stringify(attachments), id]
    );
  }

  // file: { filename, originalname, size, mimetype } as produced by multer.
  // The caller is responsible for removing the stored file if this throws.
  async function addAttachment(user, id, file) {
    const attachments = await loadAttachments(id);

    attachments.push({
      filename: file.filename,
      originalName: file.originalname,
      size: file.size,
      mimetype: file.mimetype,
      uploadedAt: new Date().toISOString(),
      uploadedBy: user.emp_id
    });

    await saveAttachments(id, attachments);
    return attachments;
  }

  async function removeAttachment(id, idxParam) {
    const idx = parseInt(idxParam);
    const attachments = await loadAttachments(id);

    if (idx < 0 || idx >= attachments.length) {
      throw createError('Attachment not found.', 404);
    }

    deleteStoredFile(attachments[idx].filename);

    attachments.splice(idx, 1);
    await saveAttachments(id, attachments);
    return attachments;
  }

  async function getAttachment(id, idxParam) {
    const idx = parseInt(idxParam);
    const attachments = await loadAttachments(id);

    if (idx < 0 || idx >= attachments.length) {
      throw createError('Attachment not found.', 404);
    }

    return attachments[idx];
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
