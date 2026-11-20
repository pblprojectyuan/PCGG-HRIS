const { integerSetting, capacityError } = require('./resource-config');

function databasePoolOptions(env = process.env) {
  const statementTimeout = integerSetting(env, 'DB_STATEMENT_TIMEOUT_MS', 15000, 1000, 120000);
  return {
    max: integerSetting(env, 'DB_POOL_MAX', 10, 1, 50),
    connectionTimeoutMillis: integerSetting(env, 'DB_ACQUIRE_TIMEOUT_MS', 2000, 100, 10000),
    idleTimeoutMillis: 30000,
    statement_timeout: statementTimeout,
    query_timeout: statementTimeout + 5000,
    lock_timeout: Math.min(statementTimeout, 5000),
    idle_in_transaction_session_timeout: integerSetting(env, 'DB_IDLE_TRANSACTION_TIMEOUT_MS', 15000, 1000, 120000),
  };
}

function createBoundedPool(Pool, options, maxWaiting = 20) {
  class BoundedPool extends Pool {
    connect(callback) {
      if (this.waitingCount >= maxWaiting) {
        const error = capacityError();
        console.warn('[DB] Connection wait queue is full.');
        if (callback) {
          process.nextTick(callback, error);
          return;
        }
        return Promise.reject(error);
      }
      return super.connect(callback);
    }
  }
  return new BoundedPool(options);
}

module.exports = { databasePoolOptions, createBoundedPool };
