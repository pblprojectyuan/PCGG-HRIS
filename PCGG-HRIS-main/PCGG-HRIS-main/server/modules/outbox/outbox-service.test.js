const { createOutboxService } = require('./outbox-service');

describe('transactional outbox service', () => {
  test('inserts a versioned event through the caller transaction client', async () => {
    const client = { query: jest.fn().mockResolvedValue({ rows: [], rowCount: 1 }) };
    const service = createOutboxService();
    const event = {
      event_id: '0c10b3a4-d233-4abc-8f7c-123456789abc',
      event_type: 'core_hr.employee.created',
      event_version: 1,
      aggregate_type: 'employee',
      aggregate_id: 'EMP-1',
      occurred_at: '2026-10-05T12:00:00.000Z',
      payload: { emp_id: 'EMP-1', status: 'Active' },
    };

    await expect(service.enqueue(client, event)).resolves.toBe(event);

    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO domain_outbox'),
      [event.event_id, event.event_type, event.event_version, event.aggregate_type, event.aggregate_id, JSON.stringify(event.payload), event.occurred_at]
    );
  });

  test('rejects incomplete events before writing', async () => {
    const client = { query: jest.fn() };
    const service = createOutboxService();

    await expect(service.enqueue(client, { event_type: 'bad.event' }))
      .rejects.toThrow('A complete versioned domain event is required.');
    expect(client.query).not.toHaveBeenCalled();
  });
});
