// Communications context: in-app notifications.
//
// One row per recipient. Every read or write of a user's inbox is scoped by
// emp_id taken from the authenticated token, never from the request, so an
// id guessed from another account finds nothing (404), not someone else's row.
// "Dismiss" is soft (dismissed_at): notifications are never deleted.

const HR_ROLES = ['Super Administrator', 'HR Administrator'];
const PRIORITIES = ['low', 'normal', 'high', 'urgent'];
const CATEGORIES = ['leave', 'overtime', 'pass_slip', 'dtr_correction', 'announcement', 'security', 'system'];
const ROLES = ['Super Administrator', 'HR Administrator', 'Payroll Officer',
  'Finance / Auditor', 'Department Supervisor', 'Regular Employee'];
const MAX_PER_PAGE = 50;

function createError(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function text(value, max) {
  // eslint-disable-next-line no-control-regex -- strips control characters on purpose
  return String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max);
}

// Only same-site paths: no scheme, no protocol-relative URL.
function safeActionUrl(value) {
  if (value == null || value === '') return null;
  const url = String(value).trim();
  if (!url.startsWith('/') || url.startsWith('//') || url.includes('\\') || url.length > 300) {
    throw createError('The link must be a page inside this system.');
  }
  return url;
}

function normalise(input = {}) {
  const category = CATEGORIES.includes(input.category) ? input.category : 'system';
  const priority = PRIORITIES.includes(input.priority) ? input.priority : 'normal';
  const title = text(input.title, 160);
  const message = text(input.message, 600);
  if (!title || !message) throw createError('A notification needs a title and a message.');
  return {
    category, priority, title, message,
    action_url: safeActionUrl(input.action_url),
    metadata: input.metadata && typeof input.metadata === 'object' ? input.metadata : {},
    actor_emp_id: input.actor_emp_id || null,
    dedupe_key: input.dedupe_key ? text(input.dedupe_key, 200) : null,
  };
}

const ACTIVE_USERS = `
  FROM users u JOIN employees e ON e.emp_id = u.emp_id
  WHERE u.is_active = TRUE AND e.status IS DISTINCT FROM 'Inactive'`;

function createNotificationService(pool) {
  // ---------------------------------------------------------------- sending
  async function insertFor(db, recipientsSql, recipientParams, input) {
    const n = normalise(input);
    const base = recipientParams.length;
    const { rows } = await db.query(
      `INSERT INTO notifications
         (emp_id, actor_emp_id, category, priority, title, message, action_url, metadata, dedupe_key)
       SELECT r.emp_id, $${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6},
              $${base + 7}::jsonb, CASE WHEN $${base + 8}::text IS NULL THEN NULL ELSE $${base + 8}::text END
       FROM (${recipientsSql}) r
       ON CONFLICT DO NOTHING
       RETURNING id`,
      [...recipientParams, n.actor_emp_id, n.category, n.priority, n.title, n.message, n.action_url,
        JSON.stringify(n.metadata), n.dedupe_key]
    );
    return rows.length;
  }

  // Specific people (active accounts only).
  async function notifyUsers(db, empIds, input, { exclude = [] } = {}) {
    const ids = [...new Set((empIds || []).filter(Boolean))].filter(id => !exclude.includes(id));
    if (!ids.length) return 0;
    return insertFor(db,
      `SELECT u.emp_id ${ACTIVE_USERS} AND u.emp_id = ANY($1::text[]) AND u.emp_id <> ALL($2::text[])`,
      [ids, exclude], input);
  }

  const notifyUser = (db, empId, input) => notifyUsers(db, [empId], input);

  // Everyone holding one of the roles; optionally also the supervisors of one department.
  async function notifyRole(db, roles, input, { exclude = [], supervisorsOf = null } = {}) {
    const list = (Array.isArray(roles) ? roles : [roles]).filter(role => ROLES.includes(role));
    if (!list.length && !supervisorsOf) return 0;
    return insertFor(db,
      `SELECT u.emp_id ${ACTIVE_USERS}
         AND u.emp_id <> ALL($3::text[])
         AND (u.role = ANY($1::text[])
              OR ($2::text IS NOT NULL AND u.role = 'Department Supervisor' AND e.department = $2::text))`,
      [list, supervisorsOf, exclude], input);
  }

  async function notifyDepartment(db, department, input, { exclude = [] } = {}) {
    return insertFor(db,
      `SELECT u.emp_id ${ACTIVE_USERS} AND e.department = $1 AND u.emp_id <> ALL($2::text[])`,
      [department, exclude], input);
  }

  async function notifyAll(db, input, { exclude = [] } = {}) {
    return insertFor(db,
      `SELECT u.emp_id ${ACTIVE_USERS} AND u.emp_id <> ALL($1::text[])`, [exclude], input);
  }

  // ---------------------------------------------------------------- reading
  function publicRow(row) {
    return {
      id: row.id,
      category: row.category,
      priority: row.priority,
      title: row.title,
      message: row.message,
      action_url: row.action_url,
      metadata: row.metadata || {},
      is_read: row.is_read,
      read_at: row.read_at,
      created_at: row.created_at,
      actor_name: row.actor_name || null,
    };
  }

  async function unreadCount(user) {
    const { rows } = await pool.query(
      `SELECT COUNT(*)::int AS count FROM notifications
       WHERE emp_id = $1 AND is_read = FALSE AND dismissed_at IS NULL`, [user.emp_id]);
    return rows[0].count;
  }

  // Unread counts grouped by category and link, for the sidebar's per-module
  // dots. Bounded: categories x distinct links is small; capped all the same.
  async function unreadModules(user) {
    const { rows } = await pool.query(
      `SELECT category, COALESCE(action_url, '') AS action_url, COUNT(*)::int AS count
       FROM notifications
       WHERE emp_id = $1 AND is_read = FALSE AND dismissed_at IS NULL
       GROUP BY category, action_url
       ORDER BY count DESC
       LIMIT 50`, [user.emp_id]);
    return rows.map(row => ({ category: row.category, action_url: row.action_url || null, count: row.count }));
  }

  // A request was reviewed or cancelled: its "waiting for your review" notices
  // are resolved for every reviewer, so they stop counting as unread.
  async function resolveRequestReviews(db, kind, requestId) {
    if (!kind || requestId === undefined || requestId === null || requestId === '') return 0;
    const { rowCount } = await db.query(
      `UPDATE notifications SET is_read = TRUE, read_at = NOW()
       WHERE is_read = FALSE AND dedupe_key LIKE '%:review'
         AND metadata->>'kind' = $1 AND metadata->>'request_id' = $2`,
      [String(kind), String(requestId)]);
    return rowCount;
  }

  async function list(user, query = {}) {
    const page = Math.max(1, parseInt(query.page, 10) || 1);
    const perPage = Math.min(MAX_PER_PAGE, Math.max(1, parseInt(query.per_page, 10) || 10));
    const params = [user.emp_id];
    let where = 'n.emp_id = $1 AND n.dismissed_at IS NULL';
    if (query.status === 'unread') where += ' AND n.is_read = FALSE';
    else if (query.status && query.status !== 'all') throw createError('Status must be all or unread.');
    if (query.category) {
      if (!CATEGORIES.includes(query.category)) throw createError('Unknown notification category.');
      params.push(query.category);
      where += ` AND n.category = $${params.length}`;
    }
    if (query.priority) {
      if (!PRIORITIES.includes(query.priority)) throw createError('Unknown notification priority.');
      params.push(query.priority);
      where += ` AND n.priority = $${params.length}`;
    }
    const total = (await pool.query(`SELECT COUNT(*)::int AS count FROM notifications n WHERE ${where}`, params)).rows[0].count;
    const { rows } = await pool.query(
      `SELECT n.id, n.category, n.priority, n.title, n.message, n.action_url, n.metadata,
              n.is_read, n.read_at, n.created_at,
              a.first_name || ' ' || a.last_name AS actor_name
       FROM notifications n LEFT JOIN employees a ON a.emp_id = n.actor_emp_id
       WHERE ${where}
       ORDER BY n.created_at DESC, n.id DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, perPage, (page - 1) * perPage]);
    return {
      data: rows.map(publicRow),
      page, per_page: perPage, total,
      total_pages: Math.max(1, Math.ceil(total / perPage)),
      unread_count: await unreadCount(user),
      unread_modules: await unreadModules(user),
    };
  }

  function parseId(id) {
    if (!/^\d{1,18}$/.test(String(id))) throw createError('Notification not found.', 404);
    return String(id);
  }

  async function setRead(user, id, read) {
    const { rows } = await pool.query(
      `UPDATE notifications
          SET is_read = $3::boolean,
              read_at = CASE WHEN $3::boolean THEN COALESCE(read_at, NOW()) ELSE NULL END
        WHERE id = $1 AND emp_id = $2 AND dismissed_at IS NULL
        RETURNING id, category, priority, title, message, action_url, metadata, is_read, read_at, created_at`,
      [parseId(id), user.emp_id, Boolean(read)]);
    if (!rows.length) throw createError('Notification not found.', 404);
    return { ...publicRow(rows[0]), unread_count: await unreadCount(user) };
  }

  async function markAllRead(user, query = {}) {
    const params = [user.emp_id];
    let extra = '';
    if (query.category) {
      if (!CATEGORIES.includes(query.category)) throw createError('Unknown notification category.');
      params.push(query.category);
      extra = ` AND category = $2`;
    }
    const { rowCount } = await pool.query(
      `UPDATE notifications SET is_read = TRUE, read_at = COALESCE(read_at, NOW())
        WHERE emp_id = $1 AND is_read = FALSE AND dismissed_at IS NULL${extra}`, params);
    return { updated: rowCount, unread_count: await unreadCount(user) };
  }

  async function dismiss(user, id) {
    const { rowCount } = await pool.query(
      `UPDATE notifications SET dismissed_at = NOW(), is_read = TRUE, read_at = COALESCE(read_at, NOW())
        WHERE id = $1 AND emp_id = $2 AND dismissed_at IS NULL`,
      [parseId(id), user.emp_id]);
    if (!rowCount) throw createError('Notification not found.', 404);
    return { dismissed: true, unread_count: await unreadCount(user) };
  }

  // -------------------------------------------------------------- broadcast
  async function broadcast(user, body = {}) {
    if (!HR_ROLES.includes(user.role)) throw createError('Access denied.', 403);
    const audience = body.audience || 'all';
    const input = {
      category: 'announcement',
      priority: body.priority || 'normal',
      title: body.title,
      message: body.message,
      action_url: body.action_url,
      actor_emp_id: user.emp_id,
      metadata: { audience, broadcast: true },
    };
    if (!PRIORITIES.includes(input.priority)) throw createError('Unknown notification priority.');
    normalise(input); // validates before anything is written
    let sent;
    if (audience === 'all') {
      sent = await notifyAll(pool, input);
    } else if (audience === 'roles') {
      const roles = Array.isArray(body.roles) ? body.roles : [];
      if (!roles.length || roles.some(role => !ROLES.includes(role))) throw createError('Select at least one valid role.');
      input.metadata.roles = roles;
      sent = await notifyRole(pool, roles, input);
    } else if (audience === 'department') {
      const department = text(body.department, 120);
      if (!department) throw createError('Select a department.');
      input.metadata.department = department;
      sent = await notifyDepartment(pool, department, input);
    } else {
      throw createError('Audience must be all, roles or department.');
    }
    try {
      await pool.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, 'NOTIFICATION_BROADCAST', 'notification', $2, $3, $1, NOW())`,
        [user.emp_id, audience, JSON.stringify({ title: input.title, audience, recipients: sent, priority: input.priority })]);
    } catch (error) {
      console.error('Audit log error:', error.message);
    }
    return { sent };
  }

  return {
    list, unreadCount, unreadModules, resolveRequestReviews, setRead, markAllRead, dismiss, broadcast,
    notifyUser, notifyUsers, notifyRole, notifyDepartment, notifyAll,
  };
}

module.exports = { createNotificationService, CATEGORIES, PRIORITIES, ROLES, HR_ROLES };
