const { integerSetting, capacityError } = require('../utils/resource-config');
const { getRateLimitRegistry } = require('./rate-limits');

function createConcurrencyGate(limit) {
  let active = 0;
  return (req, res, next) => {
    if (active >= limit) {
      res.set('Retry-After', '5');
      return res.status(503).json({ error: capacityError().message, code: 'UNAVAILABLE' });
    }
    active++;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      active--;
    };
    res.once('finish', release);
    res.once('close', release);
    next();
  };
}

function createTaskGate(limit) {
  let active = 0;
  return async task => {
    if (active >= limit) throw capacityError();
    active++;
    try {
      return await task();
    } finally {
      active--;
    }
  };
}

const passwordWork = createTaskGate(4);

function createAuthenticatedBudgets(registry = getRateLimitRegistry()) {
  const keyGenerator = req => registry.subjectKey(req.user.emp_id);
  const account = registry.limiter('account', { limit: 300, keyGenerator });
  const expensive = registry.limiter('expensive-account', { limit: 10, keyGenerator });
  const expensiveGlobal = registry.limiter('expensive-global', { limit: 60, keyGenerator: () => 'all' });
  const uploads = registry.limiter('upload-account', { limit: 5, keyGenerator });
  const uploadsGlobal = registry.limiter('upload-global', { limit: 30, keyGenerator: () => 'all' });
  const heavyGate = createConcurrencyGate(2);
  const applied = Symbol('requestBudgetApplied');

  return (req, res, next) => {
    if (req[applied]) return next();
    req[applied] = true;
    const pathname = req.originalUrl.split('?')[0].replace(/\/+$/, '').toLowerCase();
    const upload = req.is('multipart/form-data');
    const heavy = /^\/api\/reports(?:\/|$)/.test(pathname) ||
      /\/(?:export|sync|step-increment-report|batch-increment-step|batch-by-type|archive-period|bulk-archive)$/.test(pathname);
    account(req, res, () => {
      if (upload) return uploads(req, res, () => uploadsGlobal(req, res, () => heavyGate(req, res, next)));
      if (heavy) return expensive(req, res, () => expensiveGlobal(req, res, () => heavyGate(req, res, next)));
      next();
    });
  };
}

const HRDD_WRITES = new Set([
  '/integrations/hrdd/leave-balance',
  '/integrations/hrdd/cto-balance',
  '/integrations/hrdd/leave-record',
]);

function createApiAuthentication(authenticate, verifyHrddApiKey) {
  return (req, res, next) => {
    const pathname = req.path.replace(/\/+$/, '').toLowerCase();
    if (req.method === 'POST' && HRDD_WRITES.has(pathname)) {
      return verifyHrddApiKey(req, res, next);
    }
    return authenticate(req, res, next);
  };
}

function httpServerOptions(env = process.env) {
  const requestTimeout = integerSetting(env, 'HTTP_REQUEST_TIMEOUT_MS', 60000, 1000, 120000);
  const headersTimeout = integerSetting(env, 'HTTP_HEADERS_TIMEOUT_MS', 10000, 1000, requestTimeout);
  return {
    requestTimeout,
    headersTimeout,
    keepAliveTimeout: 5000,
    maxHeaderSize: 16384,
    connectionsCheckingInterval: 1000,
  };
}

module.exports = {
  createConcurrencyGate, createTaskGate, passwordWork,
  createAuthenticatedBudgets, createApiAuthentication, httpServerOptions,
};
