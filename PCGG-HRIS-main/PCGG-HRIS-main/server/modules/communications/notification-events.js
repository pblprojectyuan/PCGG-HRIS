// Turns domain events (outbox) into notifications. This file is the
// Event -> Recipient -> Priority -> Message matrix in code; the same matrix
// is written out for people in docs/system/NOTIFICATIONS.md.
//
// Events are delivered at least once, so every insert carries a dedupe key
// built from the event id (see uq_notifications_dedupe).

const REQUEST_KINDS = {
  leave:          { category: 'leave',          noun: 'leave application',  url: '/leave',            supervisors: false },
  overtime:       { category: 'overtime',       noun: 'overtime request',   url: '/overtime',         supervisors: false },
  pass_slip:      { category: 'pass_slip',      noun: 'pass slip',          url: '/pass-slips',       supervisors: true },
  dtr_correction: { category: 'dtr_correction', noun: 'DTR correction',     url: '/dtr-corrections',  supervisors: false },
};
const REQUEST_ACTIONS = ['filed', 'reviewed', 'cancelled'];

// Event type -> { kind, action } for the workflow requests above.
const REQUEST_EVENT_TYPES = Object.fromEntries(
  Object.keys(REQUEST_KINDS).flatMap(kind =>
    REQUEST_ACTIONS.map(action => [`request.${kind}.${action}`, { kind, action }])));

const ANNOUNCEMENT_PUBLISHED = 'announcement.published';

function shorten(value, max) {
  const clean = String(value ?? '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function announcementPriority(value) {
  const priority = String(value || '').toLowerCase();
  if (priority === 'urgent') return 'urgent';
  if (priority === 'high' || priority === 'important') return 'high';
  if (priority === 'low') return 'low';
  return 'normal';
}

function createNotificationEventHandlers({ pool, service }) {
  async function employee(empId) {
    if (!empId) return null;
    const { rows } = await pool.query(
      `SELECT emp_id, first_name, last_name, department FROM employees WHERE emp_id = $1`, [empId]);
    return rows[0] || null;
  }

  const fullName = person => (person ? `${person.first_name} ${person.last_name}` : 'An employee');

  // Who may review the request, mirroring request-review-policy.js (never the owner or filer).
  async function notifyReviewers(event, config, owner, input) {
    const p = event.payload;
    const hrOnly = !p.filed_by_role || p.filed_by_role === 'Super Administrator';
    const roles = hrOnly ? ['HR Administrator'] : ['HR Administrator', 'Super Administrator'];
    return service.notifyRole(pool, roles, input, {
      exclude: [p.emp_id, p.filed_by, p.actor_emp_id].filter(Boolean),
      supervisorsOf: config.supervisors && !hrOnly ? owner?.department || null : null,
    });
  }

  async function onRequest(event) {
    const { kind, action } = REQUEST_EVENT_TYPES[event.event_type];
    const config = REQUEST_KINDS[kind];
    const p = event.payload || {};
    const owner = await employee(p.emp_id);
    const base = {
      category: config.category,
      action_url: config.url,
      actor_emp_id: p.actor_emp_id || null,
      metadata: { kind, request_id: p.request_id, status: p.status },
    };
    const key = purpose => `${event.event_id}:${purpose}`;
    const label = p.label ? ` (${shorten(p.label, 60)})` : '';

    if (action === 'filed') {
      await notifyReviewers(event, config, owner, {
        ...base, priority: 'normal', dedupe_key: key('review'),
        title: `New ${config.noun} to review`,
        message: `${fullName(owner)} filed a ${config.noun}${label}. It is waiting for your review.`,
      });
      if (p.filed_by && p.filed_by !== p.emp_id) {
        await service.notifyUser(pool, p.emp_id, {
          ...base, priority: 'normal', dedupe_key: key('owner'),
          title: `A ${config.noun} was filed for you`,
          message: `${config.noun[0].toUpperCase()}${config.noun.slice(1)}${label} was filed on your behalf. Check the details.`,
        });
      }
      return;
    }

    // Reviewed or cancelled: the pending-review notices for this request are done.
    await service.resolveRequestReviews(pool, kind, p.request_id);

    if (action === 'reviewed') {
      const status = String(p.status || 'updated').toLowerCase();
      const rejected = status === 'rejected' || status === 'denied' || status === 'disapproved';
      const remarks = p.remarks ? ` Remarks: ${shorten(p.remarks, 200)}` : '';
      await service.notifyUser(pool, p.emp_id, {
        ...base, priority: rejected ? 'high' : 'normal', dedupe_key: key('owner'),
        title: `Your ${config.noun} was ${status}`,
        message: `Your ${config.noun}${label} was ${status}.${remarks}`,
      });
      return;
    }

    // cancelled: the owner cancelling informs reviewers; anyone else cancelling informs the owner.
    if (p.actor_emp_id && p.actor_emp_id === p.emp_id) {
      await notifyReviewers(event, config, owner, {
        ...base, priority: 'low', dedupe_key: key('review'),
        title: `${config.noun[0].toUpperCase()}${config.noun.slice(1)} cancelled`,
        message: `${fullName(owner)} cancelled a ${config.noun}${label}. No action is needed.`,
      });
    } else {
      await service.notifyUser(pool, p.emp_id, {
        ...base, priority: 'high', dedupe_key: key('owner'),
        title: `Your ${config.noun} was cancelled`,
        message: `Your ${config.noun}${label} was cancelled.${p.remarks ? ` Reason: ${shorten(p.remarks, 200)}` : ''}`,
      });
    }
  }

  async function onAnnouncementPublished(event) {
    const p = event.payload || {};
    const input = {
      category: 'announcement',
      priority: announcementPriority(p.priority),
      title: shorten(p.title || 'New announcement', 150),
      message: `${shorten(p.announcement_type || 'Announcement', 40)} posted: ${shorten(p.title, 200)}`,
      action_url: '/announcements',
      actor_emp_id: p.actor_emp_id || null,
      // One notification per recipient per announcement, however often it is edited and re-saved.
      dedupe_key: `announcement:${p.announcement_id}`,
      metadata: { announcement_id: p.announcement_id, audience: p.target_audience },
    };
    const exclude = p.actor_emp_id ? [p.actor_emp_id] : [];
    if (p.target_audience === 'Department' && p.department) {
      return service.notifyDepartment(pool, p.department, input, { exclude });
    }
    return service.notifyAll(pool, input, { exclude });
  }

  return {
    eventTypes: [...Object.keys(REQUEST_EVENT_TYPES), ANNOUNCEMENT_PUBLISHED],
    handle(event) {
      if (REQUEST_EVENT_TYPES[event.event_type]) return onRequest(event);
      if (event.event_type === ANNOUNCEMENT_PUBLISHED) return onAnnouncementPublished(event);
      return undefined;
    },
  };
}

function registerNotificationHandlers(eventBus, deps) {
  const handlers = createNotificationEventHandlers(deps);
  const unsubscribe = handlers.eventTypes.map(type => eventBus.subscribe(type, event => handlers.handle(event)));
  return () => unsubscribe.forEach(off => off());
}

module.exports = {
  REQUEST_KINDS, REQUEST_EVENT_TYPES, ANNOUNCEMENT_PUBLISHED,
  createNotificationEventHandlers, registerNotificationHandlers,
};
