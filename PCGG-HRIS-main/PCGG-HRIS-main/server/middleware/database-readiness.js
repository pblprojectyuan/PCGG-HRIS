function createDatabaseReadinessMiddleware(pool) {
  return function requireDatabaseReady(req, res, next) {
    if (pool.isReady) return next();
    res.set('Retry-After', '5');
    return res.status(503).json({
      error: 'Database is temporarily unavailable. Please retry shortly.',
      code: 'UNAVAILABLE',
    });
  };
}

module.exports = { createDatabaseReadinessMiddleware };
