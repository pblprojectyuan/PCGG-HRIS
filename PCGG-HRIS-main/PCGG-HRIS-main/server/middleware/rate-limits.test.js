const express = require('express');
const request = require('supertest');
const { createRateLimitRegistry } = require('./rate-limits');

const logger = { warn: jest.fn(), error: jest.fn() };

function redisDouble(counters = new Map()) {
  const client = {
    isOpen: false,
    isReady: false,
    on: jest.fn(),
    connect: jest.fn(async () => { client.isOpen = true; client.isReady = true; }),
    destroy: jest.fn(() => { client.isOpen = false; client.isReady = false; }),
    sendCommand: jest.fn(async args => {
      if (args[0] === 'SCRIPT') return args[2].includes('totalHits') ? 'increment-script' : 'get-script';
      if (args[0] === 'EVALSHA') {
        const key = args[3];
        const value = (counters.get(key) || 0) + (args.length > 4 ? 1 : 0);
        counters.set(key, value);
        return [value, 60000];
      }
      if (args[0] === 'DECR') {
        counters.set(args[1], (counters.get(args[1]) || 0) - 1);
        return counters.get(args[1]);
      }
      if (args[0] === 'DEL') return counters.delete(args[1]) ? 1 : 0;
      throw new Error('Unexpected mock Redis command.');
    }),
  };
  return client;
}

function appWith(limiter) {
  const app = express();
  app.get('/', limiter, (req, res) => res.json({ ok: true }));
  return app;
}

test('requires a shared store in production rather than falling back', () => {
  expect(() => createRateLimitRegistry({ env: { NODE_ENV: 'production' }, logger }))
    .toThrow('RATE_LIMIT_REDIS_URL is required');
  expect(() => createRateLimitRegistry({ env: { RATE_LIMIT_REDIS_URL: 'https://invalid' }, logger }))
    .toThrow('must be a Redis URL');
});

test('uses shared counters across independent application registries', async () => {
  const counters = new Map();
  const clients = [redisDouble(counters), redisDouble(counters)];
  const registries = clients.map(client => createRateLimitRegistry({
    env: { NODE_ENV: 'production', RATE_LIMIT_REDIS_URL: 'redis://test.invalid', JWT_SECRET: 'test-secret' },
    logger, clientFactory: () => client,
  }));
  const apps = registries.map(registry => appWith(registry.limiter('test', { limit: 2 })));
  await Promise.all(registries.map(registry => registry.ready()));
  expect((await request(apps[0]).get('/')).status).toBe(200);
  expect((await request(apps[1]).get('/')).status).toBe(200);
  const denied = await request(apps[0]).get('/');
  expect(denied.status).toBe(429);
  expect(denied.headers['retry-after']).toBeDefined();
  expect(counters.size).toBe(1);
  expect(clients[0].sendCommand.mock.calls[0][1].abortSignal).toBeInstanceOf(AbortSignal);
  registries.forEach(registry => registry.close());
});

test('fails closed with a generic 503 when the shared store becomes unavailable', async () => {
  const client = redisDouble();
  const registry = createRateLimitRegistry({
    env: { NODE_ENV: 'production', RATE_LIMIT_REDIS_URL: 'redis://test.invalid' },
    logger, clientFactory: () => client,
  });
  const app = appWith(registry.limiter('test', { limit: 2 }));
  await registry.ready();
  client.isReady = false;
  const response = await request(app).get('/');
  expect(response.status).toBe(503);
  expect(response.body.code).toBe('UNAVAILABLE');
  expect(response.headers['retry-after']).toBe('5');
  expect(JSON.stringify(response.body)).not.toContain('redis://');
  registry.close();
});

test('reports store initialization errors and rejects startup readiness', async () => {
  const client = redisDouble();
  client.sendCommand.mockRejectedValue(new Error('private backend details'));
  const registry = createRateLimitRegistry({
    env: { RATE_LIMIT_REDIS_URL: 'redis://test.invalid' },
    logger, clientFactory: () => client,
  });
  registry.limiter('test', {});
  await expect(registry.ready()).rejects.toThrow('private backend details');
  expect(logger.error).toHaveBeenCalled();
  registry.close();
});

test('logs a post-response refund failure without crashing or enabling a local fallback', async () => {
  const client = redisDouble();
  const registry = createRateLimitRegistry({
    env: { RATE_LIMIT_REDIS_URL: 'redis://test.invalid' },
    logger, clientFactory: () => client,
  });
  const app = express();
  app.get('/', registry.limiter('login', { limit: 10, skipSuccessfulRequests: true }), (req, res) => {
    client.isReady = false;
    res.json({ ok: true });
  });
  await registry.ready();
  expect((await request(app).get('/')).status).toBe(200);
  await new Promise(resolve => setImmediate(resolve));
  expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('Counter refund failed: login'));
  expect((await request(app).get('/')).status).toBe(503);
  registry.close();
});

test('rejects readiness after ten seconds even if connecting never settles', async () => {
  jest.useFakeTimers();
  try {
    const client = redisDouble();
    client.isOpen = true;
    client.connect.mockImplementation(() => new Promise(() => {}));
    const registry = createRateLimitRegistry({
      env: { RATE_LIMIT_REDIS_URL: 'redis://test.invalid' },
      logger, clientFactory: () => client,
    });
    const rejected = expect(registry.ready()).rejects.toThrow('initialization deadline exceeded');
    await jest.advanceTimersByTimeAsync(10000);
    await rejected;
    expect(client.destroy).toHaveBeenCalledTimes(1);
  } finally {
    jest.useRealTimers();
  }
});

test('hashes normalized account identifiers and isolates rate-limit namespaces', () => {
  const registry = createRateLimitRegistry({
    env: { NODE_ENV: 'test', JWT_SECRET: 'test-secret' }, logger,
  });
  expect(registry.subjectKey(' emp-1 ')).toBe(registry.subjectKey('EMP-1'));
  expect(registry.subjectKey('EMP-1')).toMatch(/^[0-9a-f]{64}$/);
  expect(registry.subjectKey('EMP-1')).not.toBe(registry.subjectKey('EMP-2'));
  expect(() => createRateLimitRegistry({ env: { RATE_LIMIT_NAMESPACE: 'bad namespace' }, logger }))
    .toThrow('RATE_LIMIT_NAMESPACE');
});
