const { createDomainEventBus } = require('../events/domain-event-bus');
const { createOutboxRelay } = require('./outbox-relay');

function makePool(rows = []) {
  const client = { query: jest.fn() };
  client.query.mockImplementation((sql) => {
    if (/SELECT id, event_id, event_type/.test(sql)) return Promise.resolve({ rows });
    return Promise.resolve({ rows: [], rowCount: 1 });
  });
  client.release = jest.fn();
  const pool = {
    connect: jest.fn().mockResolvedValue(client),
    query: jest.fn().mockResolvedValue({ rowCount: 1, rows: [] }),
  };
  return { pool, client };
}

const queuedEvent = {
  id: 5,
  event_id: '0c10b3a4-d233-4abc-8f7c-123456789abc',
  event_type: 'core_hr.employee.created',
  event_version: 1,
  aggregate_type: 'employee',
  aggregate_id: 'EMP-1',
  payload: { emp_id: 'EMP-1' },
  occurred_at: '2026-10-05 12:00:00',
  delivery_attempts: 0,
};

describe('outbox relay', () => {
  test('does not poll storage when no event handlers are registered', async () => {
    const bus = createDomainEventBus();
    const { pool } = makePool();
    const relay = createOutboxRelay(pool, bus);

    await expect(relay.drainOnce()).resolves.toEqual({ claimed: 0, published: 0, failed: 0 });
    expect(pool.connect).not.toHaveBeenCalled();
  });

  test('leases an event, dispatches it, and marks it published', async () => {
    const bus = createDomainEventBus();
    const handler = jest.fn().mockResolvedValue(undefined);
    bus.subscribe('core_hr.employee.created', handler);
    const { pool, client } = makePool([queuedEvent]);
    const relay = createOutboxRelay(pool, bus);

    await expect(relay.drainOnce()).resolves.toEqual({ claimed: 1, published: 1, failed: 0 });

    expect(client.query.mock.calls[0][0]).toBe('BEGIN');
    expect(client.query.mock.calls.find(([sql]) => /SKIP LOCKED/.test(sql))).toBeTruthy();
    expect(client.query.mock.calls.at(-1)[0]).toBe('COMMIT');
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({
      event_id: queuedEvent.event_id,
      event_type: queuedEvent.event_type,
      aggregate_id: 'EMP-1',
      payload: { emp_id: 'EMP-1' },
    }));
    expect(pool.query.mock.calls[0][0]).toContain('published_at = NOW()');
    expect(pool.query.mock.calls[0][1]).toEqual([queuedEvent.id, expect.any(String)]);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  test('backs off and persists an error for a failing consumer', async () => {
    const bus = createDomainEventBus();
    bus.subscribe('core_hr.employee.created', async () => { throw new Error('consumer unavailable'); });
    const { pool } = makePool([queuedEvent]);
    const relay = createOutboxRelay(pool, bus, { retryBaseMs: 100, retryMaxMs: 1000 });

    await expect(relay.drainOnce()).resolves.toEqual({ claimed: 1, published: 0, failed: 1 });

    const retryCall = pool.query.mock.calls[0];
    expect(retryCall[0]).toContain('available_at = $3');
    expect(retryCall[0]).toContain('last_error = $4');
    expect(retryCall[1][3]).toBe('consumer unavailable');
    expect(retryCall[1][2]).toBeInstanceOf(Date);
  });
});
