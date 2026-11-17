const { initializeDatabaseWithRetry, isTransientDatabaseError } = require('./database-startup');

test('retries transient startup errors with capped exponential backoff then succeeds', async () => {
  const delays = [];
  const retries = [];
  let attempts = 0;
  const result = await initializeDatabaseWithRetry({
    initialize: async () => {
      attempts++;
      if (attempts < 4) throw Object.assign(new Error('connection timeout'), { code: 'ETIMEDOUT' });
      return 'ready';
    },
    sleep: async delay => delays.push(delay),
    onRetry: (error, delay) => retries.push([error.code, delay]),
    initialDelayMs: 100,
    maxDelayMs: 250,
  });

  expect(result).toBe('ready');
  expect(attempts).toBe(4);
  expect(delays).toEqual([100, 200, 250]);
  expect(retries).toEqual([['ETIMEDOUT', 100], ['ETIMEDOUT', 200], ['ETIMEDOUT', 250]]);
});

test('does not retry non-transient configuration errors', async () => {
  const initialize = jest.fn().mockRejectedValue(Object.assign(new Error('password authentication failed'), { code: '28P01' }));
  await expect(initializeDatabaseWithRetry({ initialize, sleep: async () => {} }))
    .rejects.toMatchObject({ code: '28P01' });
  expect(initialize).toHaveBeenCalledTimes(1);
});

test.each([
  Object.assign(new Error('connection timeout'), { code: 'ETIMEDOUT' }),
  Object.assign(new Error('server restarting'), { code: '57P03' }),
  Object.assign(new Error('connection reset'), { code: '08006' }),
])('classifies transient PostgreSQL connectivity error', error => {
  expect(isTransientDatabaseError(error)).toBe(true);
});
