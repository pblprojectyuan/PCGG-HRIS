const { createDomainEventBus } = require('./domain-event-bus');

describe('domain event bus', () => {
  test('dispatches to every registered handler in order', async () => {
    const bus = createDomainEventBus();
    const received = [];
    bus.subscribe('core_hr.employee.created', async event => received.push(`first:${event.aggregate_id}`));
    bus.subscribe('core_hr.employee.created', async event => received.push(`second:${event.aggregate_id}`));

    const dispatched = await bus.dispatch({ event_type: 'core_hr.employee.created', aggregate_id: 'EMP-1' });

    expect(dispatched).toBe(true);
    expect(received).toEqual(['first:EMP-1', 'second:EMP-1']);
    expect(bus.eventTypes()).toEqual(['core_hr.employee.created']);
  });

  test('returns false for an event with no subscribed handlers', async () => {
    const bus = createDomainEventBus();

    await expect(bus.dispatch({ event_type: 'unhandled.event' })).resolves.toBe(false);
    expect(bus.eventTypes()).toEqual([]);
  });

  test('unsubscribe removes the handler and its event type', async () => {
    const bus = createDomainEventBus();
    const unsubscribe = bus.subscribe('core_hr.employee.created', jest.fn());

    unsubscribe();

    expect(bus.eventTypes()).toEqual([]);
  });
});
