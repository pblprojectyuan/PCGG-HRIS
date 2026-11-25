function createOutboxService() {
  async function enqueue(client, event) {
    if (!event?.event_id || !event.event_type || !event.event_version || !event.aggregate_type || !event.aggregate_id || !event.occurred_at || !event.payload) {
      throw new Error('A complete versioned domain event is required.');
    }

    await client.query(
      `INSERT INTO domain_outbox
         (event_id, event_type, event_version, aggregate_type, aggregate_id, payload, occurred_at)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
      [
        event.event_id,
        event.event_type,
        event.event_version,
        event.aggregate_type,
        event.aggregate_id,
        JSON.stringify(event.payload),
        event.occurred_at,
      ]
    );
    return event;
  }

  return { enqueue };
}

module.exports = { createOutboxService };
