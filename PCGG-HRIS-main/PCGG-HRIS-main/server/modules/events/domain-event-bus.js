function createDomainEventBus() {
  const handlersByType = new Map();

  function subscribe(eventType, handler) {
    if (!eventType || typeof handler !== 'function') {
      throw new Error('An event type and handler function are required.');
    }
    const handlers = handlersByType.get(eventType) || new Set();
    handlers.add(handler);
    handlersByType.set(eventType, handlers);
    return () => {
      handlers.delete(handler);
      if (handlers.size === 0) handlersByType.delete(eventType);
    };
  }

  function eventTypes() {
    return [...handlersByType.keys()];
  }

  async function dispatch(event) {
    const handlers = [...(handlersByType.get(event.event_type) || [])];
    if (handlers.length === 0) return false;
    for (const handler of handlers) await handler(event);
    return true;
  }

  return { subscribe, eventTypes, dispatch };
}

const domainEventBus = createDomainEventBus();

module.exports = { createDomainEventBus, domainEventBus };
