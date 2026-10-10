const { randomUUID } = require('crypto');

function createOutboxRelay(pool, eventBus, options = {}) {
  const batchSize = Math.max(1, parseInt(options.batchSize, 10) || 25);
  const leaseMs = Math.max(1000, parseInt(options.leaseMs, 10) || 30000);
  const retryBaseMs = Math.max(100, parseInt(options.retryBaseMs, 10) || 1000);
  const retryMaxMs = Math.max(retryBaseMs, parseInt(options.retryMaxMs, 10) || 300000);
  let timer = null;
  let draining = false;

  async function claimBatch(eventTypes) {
    if (!eventTypes.length) return [];
    const client = await pool.connect();
    const lockToken = randomUUID();
    try {
      await client.query('BEGIN');
      const result = await client.query(
        `SELECT id, event_id, event_type, event_version, aggregate_type, aggregate_id,
                payload, occurred_at, delivery_attempts
         FROM domain_outbox
         WHERE published_at IS NULL
           AND available_at <= NOW()
           AND (locked_until IS NULL OR locked_until < NOW())
           AND event_type::text = ANY($1::text[])
         ORDER BY id
         LIMIT $2
         FOR UPDATE SKIP LOCKED`,
        [eventTypes, batchSize]
      );

      if (result.rows.length === 0) {
        await client.query('COMMIT');
        return [];
      }

      const ids = result.rows.map(row => row.id);
      await client.query(
        `UPDATE domain_outbox
         SET lock_token = $2,
             locked_until = NOW() + ($1 * INTERVAL '1 millisecond'),
             delivery_attempts = delivery_attempts + 1
         WHERE id = ANY($3::bigint[])`,
        [leaseMs, lockToken, ids]
      );
      await client.query('COMMIT');
      return result.rows.map(row => ({ ...row, lock_token: lockToken, delivery_attempts: row.delivery_attempts + 1 }));
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch (rollbackError) {
        console.error('Outbox claim rollback error:', rollbackError.message);
      }
      throw err;
    } finally {
      client.release();
    }
  }

  async function markPublished(row) {
    const result = await pool.query(
      `UPDATE domain_outbox
       SET published_at = NOW(), locked_until = NULL, lock_token = NULL, last_error = NULL
       WHERE id = $1 AND lock_token = $2 AND published_at IS NULL`,
      [row.id, row.lock_token]
    );
    return result.rowCount;
  }

  async function retryLater(row, error) {
    const exponent = Math.max(0, row.delivery_attempts - 1);
    const delay = Math.min(retryMaxMs, retryBaseMs * (2 ** Math.min(exponent, 20)));
    const availableAt = new Date(Date.now() + delay);
    await pool.query(
      `UPDATE domain_outbox
       SET available_at = $3, locked_until = NULL, lock_token = NULL, last_error = $4
       WHERE id = $1 AND lock_token = $2 AND published_at IS NULL`,
      [row.id, row.lock_token, availableAt, String(error?.message || error).slice(0, 1000)]
    );
  }

  async function drainOnce() {
    if (draining) return { claimed: 0, published: 0, failed: 0 };
    const eventTypes = eventBus.eventTypes();
    if (eventTypes.length === 0) return { claimed: 0, published: 0, failed: 0 };

    draining = true;
    try {
      const rows = await claimBatch(eventTypes);
      let published = 0;
      let failed = 0;

      for (const row of rows) {
        try {
          const delivered = await eventBus.dispatch({
            event_id: row.event_id,
            event_type: row.event_type,
            event_version: row.event_version,
            aggregate_type: row.aggregate_type,
            aggregate_id: row.aggregate_id,
            payload: row.payload,
            occurred_at: row.occurred_at,
          });
          if (!delivered) throw new Error(`No handlers registered for ${row.event_type}.`);
          if (await markPublished(row)) published++;
        } catch (err) {
          await retryLater(row, err);
          failed++;
        }
      }

      return { claimed: rows.length, published, failed };
    } finally {
      draining = false;
    }
  }

  function start(intervalMs = 1000) {
    if (timer) return timer;
    const cadence = Math.max(250, parseInt(intervalMs, 10) || 1000);
    timer = setInterval(() => {
      drainOnce().catch(err => console.error('[Outbox] Relay cycle failed:', err.message));
    }, cadence);
    timer.unref?.();
    drainOnce().catch(err => console.error('[Outbox] Initial relay cycle failed:', err.message));
    return timer;
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  return { drainOnce, start, stop };
}

module.exports = { createOutboxRelay };
