const TRANSIENT_CODES = new Set([
  'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH',
  'EPIPE', '57P03', '08000', '08001', '08003', '08004', '08006', '08007', '08P01',
]);

function isTransientDatabaseError(error) {
  if (!error) return false;
  if (TRANSIENT_CODES.has(error.code)) return true;
  if (typeof error.code === 'string' && error.code.startsWith('08')) return true;
  return /connection (?:terminated|timeout|refused|reset)|timeout expired|server closed the connection|socket hang up/i
    .test(String(error.message || ''));
}

async function initializeDatabaseWithRetry({
  initialize,
  sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds)),
  onRetry = () => {},
  initialDelayMs = 1000,
  maxDelayMs = 30000,
}) {
  if (typeof initialize !== 'function') throw new TypeError('initialize must be a function.');
  let delay = initialDelayMs;
  for (;;) {
    try {
      return await initialize();
    } catch (error) {
      if (!isTransientDatabaseError(error)) throw error;
      onRetry(error, delay);
      await sleep(delay);
      delay = Math.min(delay * 2, maxDelayMs);
    }
  }
}

module.exports = { initializeDatabaseWithRetry, isTransientDatabaseError };
