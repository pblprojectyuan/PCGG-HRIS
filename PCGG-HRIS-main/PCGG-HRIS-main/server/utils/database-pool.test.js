const { databasePoolOptions, createBoundedPool } = require('./database-pool');
const { integerSetting } = require('./resource-config');

test('configures finite pool, acquisition, execution, lock and idle-transaction budgets', () => {
  expect(databasePoolOptions({})).toEqual({
    max: 10, connectionTimeoutMillis: 2000, idleTimeoutMillis: 30000,
    statement_timeout: 15000, query_timeout: 20000, lock_timeout: 5000,
    idle_in_transaction_session_timeout: 15000,
  });
  expect(databasePoolOptions({ DB_POOL_MAX: '5', DB_STATEMENT_TIMEOUT_MS: '2000' }))
    .toMatchObject({ max: 5, statement_timeout: 2000, query_timeout: 7000, lock_timeout: 2000 });
});

test.each(['0', '-1', '1.5', 'Infinity', '20junk', '1000'])('rejects invalid DB pool limits: %s', value => {
  expect(() => databasePoolOptions({ DB_POOL_MAX: value })).toThrow('DB_POOL_MAX');
});

test('bounds checkout waiting for both Promise and callback APIs', async () => {
  class Pool {
    constructor(options) { this.options = options; this.waitingCount = 0; }
    connect(callback) {
      this.waitingCount++;
      if (callback) return callback(null, 'client');
      return Promise.resolve('client');
    }
  }
  const pool = createBoundedPool(Pool, { max: 1 }, 1);
  await expect(pool.connect()).resolves.toBe('client');
  const warning = jest.spyOn(console, 'warn').mockImplementation(() => {});
  await expect(pool.connect()).rejects.toMatchObject({ status: 503, code: 'UNAVAILABLE' });
  await new Promise(resolve => pool.connect(error => {
    expect(error.status).toBe(503);
    resolve();
  }));
  expect(pool.waitingCount).toBe(1);
  warning.mockRestore();
});

test('applies defaults only when absent, never to malformed resource configuration', () => {
  expect(integerSetting({}, 'LIMIT', 5, 1, 10)).toBe(5);
  expect(integerSetting({ LIMIT: '' }, 'LIMIT', 5, 1, 10)).toBe(5);
  expect(integerSetting({ LIMIT: '10' }, 'LIMIT', 5, 1, 10)).toBe(10);
  expect(() => integerSetting({ LIMIT: 'NaN' }, 'LIMIT', 5, 1, 10)).toThrow();
});
