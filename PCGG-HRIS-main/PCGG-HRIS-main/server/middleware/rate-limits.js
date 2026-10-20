const { createHmac } = require('crypto');
const { rateLimit } = require('express-rate-limit');
const { RedisStore } = require('rate-limit-redis');
const { createClient } = require('redis');

function createRateLimitRegistry({
  env = process.env,
  logger = console,
  clientFactory = createClient,
  Store = RedisStore,
} = {}) {
  const redisUrl = env.RATE_LIMIT_REDIS_URL;
  if (env.NODE_ENV === 'production' && !redisUrl) {
    throw new Error('RATE_LIMIT_REDIS_URL is required in production.');
  }
  const namespace = env.RATE_LIMIT_NAMESPACE || 'pcgg-hris';
  if (!/^[a-zA-Z0-9:_-]{1,64}$/.test(namespace)) {
    throw new Error('RATE_LIMIT_NAMESPACE must be 1-64 letters, digits, colons, underscores or hyphens.');
  }
  if (redisUrl && !/^rediss?:\/\//.test(redisUrl)) {
    throw new Error('RATE_LIMIT_REDIS_URL must be a Redis URL.');
  }
  if (!redisUrl && env.NODE_ENV !== 'test') {
    logger.warn('[RateLimit] Development-only in-memory counters; production requires Redis.');
  }

  const client = redisUrl ? clientFactory({
    url: redisUrl,
    disableOfflineQueue: true,
    commandsQueueMaxLength: 128,
    socket: { connectTimeout: 3000, reconnectStrategy: retries => Math.min(100 * (retries + 1), 2000) },
  }) : null;
  let connection;
  const storeInitializations = [];
  if (client) client.on('error', () => logger.error('[RateLimit] Redis connection unavailable.'));

  function connect() {
    if (!connection) {
      connection = client.connect();
      connection.catch(() => logger.error('[RateLimit] Redis initialization failed.'));
    }
    return connection;
  }

  async function sendCommand(...args) {
    await connect();
    if (!client.isReady) throw new Error('Rate-limit store unavailable.');
    return client.sendCommand(args, { abortSignal: AbortSignal.timeout(1000) });
  }

  function limiter(scope, options) {
    let store;
    if (client) {
      store = new Store({ sendCommand, prefix: `${namespace}:${scope}:` });
      const decrement = store.decrement.bind(store);
      store.decrement = async key => {
        try {
          await decrement(key);
        } catch {
          // A post-response refund cannot reject a response already sent.
          logger.error(`[RateLimit] Counter refund failed: ${scope}; no local refund or retry was applied.`);
        }
      };
      // RedisStore loads scripts eagerly; startup observes both promises.
      const initialized = Promise.all([store.incrementScriptSha, store.getScriptSha]);
      initialized.catch(() => logger.error(`[RateLimit] Store initialization failed: ${scope}.`));
      storeInitializations.push(initialized);
    }
    const middleware = rateLimit({
      windowMs: 60 * 1000,
      limit: 100,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: 'Too many requests. Please try again later.', code: 'RATE_LIMITED' },
      ...options,
      ...(store ? { store } : {}),
      passOnStoreError: false,
    });
    return (req, res, next) => middleware(req, res, error => {
      if (!error) return next();
      logger.error(`[RateLimit] Request rejected because the limiter failed: ${scope}.`);
      res.set('Retry-After', '5');
      return res.status(503).json({
        error: 'Request protection is temporarily unavailable. Please try again.',
        code: 'UNAVAILABLE',
      });
    });
  }

  function subjectKey(subject) {
    if (!env.JWT_SECRET) throw new Error('JWT_SECRET is required for private rate-limit keys.');
    return createHmac('sha256', env.JWT_SECRET).update(String(subject).trim().toUpperCase()).digest('hex');
  }

  async function ready() {
    if (!client) return;
    let timer;
    const deadline = new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Rate-limit initialization deadline exceeded.')), 10000);
    });
    try {
      await Promise.race([
        connect().then(() => Promise.all(storeInitializations)),
        deadline,
      ]);
    } catch (error) {
      close();
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  function close() {
    if (client && client.isOpen) client.destroy();
  }

  return { limiter, subjectKey, ready, close };
}

let registry;
function getRateLimitRegistry() {
  if (!registry) registry = createRateLimitRegistry();
  return registry;
}

module.exports = { createRateLimitRegistry, getRateLimitRegistry };
