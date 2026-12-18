// Publishes workflow events to the domain outbox from route handlers, after the
// business change has succeeded. Failure to publish never fails the request:
// notifications are an optional effect (AGENTS.md section on outbox usage).
const { randomUUID } = require('crypto');
const { createOutboxService } = require('../modules/outbox/outbox-service');

function createRequestEventPublisher(pool, { outbox = createOutboxService(), logger = console } = {}) {
  async function publish(eventType, aggregateType, aggregateId, payload) {
    try {
      await outbox.enqueue(pool, {
        event_id: randomUUID(),
        event_type: eventType,
        event_version: 1,
        aggregate_type: aggregateType,
        aggregate_id: String(aggregateId),
        occurred_at: new Date().toISOString(),
        payload,
      });
    } catch (error) {
      logger.error(`[Notifications] Could not queue ${eventType}:`, error.message);
    }
  }

  // kind: leave | overtime | pass_slip | dtr_correction; action: filed | reviewed | cancelled
  function request(kind, action, row, user, remarks) {
    if (!row || row.id == null) return Promise.resolve();
    return publish(`request.${kind}.${action}`, kind, row.id, {
      request_id: row.id,
      emp_id: row.emp_id,
      status: row.status || null,
      filed_by: row.filed_by || null,
      filed_by_role: row.filed_by_role || null,
      actor_emp_id: user?.emp_id || null,
      actor_role: user?.role || null,
      label: row.leave_type || null,
      remarks: remarks || row.review_remarks || row.cancel_reason || null,
    });
  }

  function announcement(row, user) {
    if (!row || !row.is_published) return Promise.resolve();
    return publish('announcement.published', 'announcement', row.announcement_id || row.id, {
      announcement_id: row.announcement_id || String(row.id),
      title: row.title,
      announcement_type: row.announcement_type,
      priority: row.priority,
      target_audience: row.target_audience,
      department: row.department || null,
      actor_emp_id: user?.emp_id || null,
    });
  }

  return { publish, request, announcement };
}

module.exports = { createRequestEventPublisher };
