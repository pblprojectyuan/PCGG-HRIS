const helmet = require('helmet');

function enforceHttps(req, res, next) {
  if (req.secure) return next();
  if (req.method === 'GET' || req.method === 'HEAD') {
    return res.redirect(308, `https://${req.get('host')}${req.originalUrl}`);
  }
  return res.status(426).json({ error: 'HTTPS is required. Resubmit this request over HTTPS.' });
}

function configureHttps(app, env = process.env) {
  if (env.FORCE_HTTPS !== 'true') return;
  app.use(enforceHttps);
  app.use(helmet.hsts({ maxAge: 31536000, includeSubDomains: true }));
}

module.exports = { configureHttps };
