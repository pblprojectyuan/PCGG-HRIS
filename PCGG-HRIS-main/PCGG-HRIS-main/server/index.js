/**
 * PCGG HRIS Backend API Server
 * 
 * Express.js server that connects React frontend to PostgreSQL.
 * 
 * Start: node server/index.js
 * Dev:   node --watch server/index.js
 */
const express = require('express');
const http = require('http');
const cors = require('cors');
const helmet = require('helmet');
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const { getRateLimitRegistry } = require('./middleware/rate-limits');
const {
  createConcurrencyGate, createApiAuthentication, httpServerOptions,
} = require('./middleware/request-budgets');
const { createDatabaseReadinessMiddleware } = require('./middleware/database-readiness');
const { integerSetting } = require('./utils/resource-config');
const { createEmploymentActionsService } = require('./modules/core-hr/employment-actions-service');

const app = express();
const PORT = process.env.PORT || 3001;
const rateLimits = getRateLimitRegistry();
const databasePool = require('./db');
const employmentActionsService = createEmploymentActionsService(databasePool);
let employmentActionTimer = null;
const requireDatabaseReady = createDatabaseReadinessMiddleware(databasePool);
const { authenticate } = require('./middleware/auth');
const { createLiveRefresh } = require('./modules/events/live-refresh');
const liveRefresh = createLiveRefresh({ pool: databasePool });

// Trust reverse proxy (IIS/nginx) for accurate req.ip in rate limits and audit logs
app.set('trust proxy', 1);

// Phase 2: enforce HTTPS in production when behind TLS terminator
require('./middleware/https-only').configureHttps(app);

// ---- Middleware ----
// Production origins (e.g. https://your-app.onrender.com). Comma-separated.
// Falls back to APP_URL so a single deploy URL works out of the box.
// NOTE: declared before the helmet config so the CSP can reuse it below.
const allowedOrigins = (process.env.CORS_ORIGINS || process.env.APP_URL || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

// ---- Security Headers (helmet) ----
// Sets X-Frame-Options, X-Content-Type-Options, X-XSS-Protection, etc.
// CSP is enabled with a policy tuned for the built React SPA: scripts/styles
// come from self; 'unsafe-inline' styles are needed for inline style= attrs
// used across the app; data: images are needed for the MFA QR code.
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'blob:'],
      // API calls from the SPA; extra origins cover split frontend/API deploys
      connectSrc: ["'self'", ...allowedOrigins],
      fontSrc: ["'self'", 'data:'],
      objectSrc: ["'none'"],
      // In-app preview of uploaded PDFs (overtime memos) renders a same-origin blob: URL in an iframe.
      frameSrc: ["'self'", 'blob:'],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'self'"],
    },
  },
  // Allow the app to be embedded in iframes on the same origin (for printing)
  frameguard: { action: 'sameorigin' },
}));

// ---- CrossChex webhook — mounted BEFORE the global /api limiter and the
// 20 MB JSON parser (AGENTS.md §7.1 "Mounting order"): its own limiter +
// 256 kB body cap + shared-secret verification.
const { verifyCrosschexWebhook } = require('./middleware/crosschex-integration');
const integrationsCrosschex = require('./routes/integrations-crosschex');
const crosschexWebhookLimiter = rateLimits.limiter('crosschex-webhook-ip', {
  windowMs: 60 * 1000,
  limit: 600,
  message: { error: 'Too many requests.' },
});
const crosschexWebhookGlobalLimiter = rateLimits.limiter('crosschex-webhook-global', {
  limit: 600,
  keyGenerator: () => 'all',
});
app.post('/api/integrations/crosschex/webhook',
  crosschexWebhookLimiter,
  crosschexWebhookGlobalLimiter,
  requireDatabaseReady,
  createConcurrencyGate(4),
  express.json({ limit: '256kb' }),
  verifyCrosschexWebhook,
  integrationsCrosschex.webhookHandler);

// ---- Rate Limiters ----
// Login/reset limiters are defined on the auth routes themselves
// (server/routes/auth.js). This is a general API limiter that softens
// abusive polling / scraping / small-scale DoS without affecting normal
// SPA usage (~100 requests/minute per IP budget).
const apiLimiter = rateLimits.limiter('api-ip', {
  windowMs: 15 * 60 * 1000, // 15 minutes
  limit: 1500,
  message: { error: 'Too many requests. Please slow down and try again later.' },
});

// Entries may contain a `*` wildcard (e.g. https://pcgg-hris-*.vercel.app) to
// cover Vercel team/git/preview domain aliases without listing each one.
const allowedOriginPatterns = allowedOrigins.map(
  (o) => new RegExp('^' + o.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$')
);

// Private-network and localhost origins are a development convenience only;
// in production every allowed origin must be listed in CORS_ORIGINS / APP_URL.
const allowPrivateNetworkOrigins = process.env.NODE_ENV !== 'production';

app.use(cors({
  origin: function(origin, callback) {
    // Allow requests with no origin (mobile apps, curl, Postman, same-origin SPA)
    if (!origin) return callback(null, true);
    // Development only: any origin on the local network (192.168.x.x, 10.x.x.x,
    // 172.16-31.x.x) and localhost.
    const isLocal = allowPrivateNetworkOrigins && /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/.test(origin);
    if (isLocal || allowedOriginPatterns.some((p) => p.test(origin))) return callback(null, true);
    callback(new Error('Not allowed by CORS'));
  },
  credentials: true
}));
// Liveness must not consume a database connection or depend on Redis.
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});
app.get('/api/live-updates', requireDatabaseReady, apiLimiter, authenticate, liveRefresh.open);
app.use('/api', requireDatabaseReady, apiLimiter,
  createConcurrencyGate(integerSetting(process.env, 'HTTP_MAX_ACTIVE_REQUESTS', 32, 1, 200)));

// ---- API responses carry personal data: never store them in any cache ----
// (nginx adds the same header in the Docker stack; this covers every deploy.)
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});

// ---- Request log: one JSON line per request, written when it finishes ----
// Path only (no query string or body, which can hold search terms or personal
// data); a request id is echoed back as X-Request-Id for support tracing.
const { randomUUID } = require('crypto');
app.use((req, res, next) => {
  const started = process.hrtime.bigint();
  const requestId = randomUUID();
  res.set('X-Request-Id', requestId);
  res.on('finish', () => {
    console.log(JSON.stringify({
      ts: new Date().toISOString(),
      level: res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
      msg: 'request',
      request_id: requestId,
      method: req.method,
      path: (req.originalUrl || req.url).split('?')[0], // full path, never the query string
      status: res.statusCode,
      duration_ms: Number((process.hrtime.bigint() - started) / 1000000n),
      emp_id: req.user?.emp_id,
    }));
  });
  next();
});

// ---- Routes ----
const authRoutes = require('./routes/auth');
app.use('/api/auth', authRoutes);
const { verifyHrddApiKey } = require('./middleware/hrdd-integration');
app.use('/api', createApiAuthentication(authenticate, verifyHrddApiKey));
const hrddLimiter = rateLimits.limiter('hrdd-writes', { limit: 120, keyGenerator: () => 'all' });
app.use('/api/integrations/hrdd', (req, res, next) => {
  if (req.method === 'POST') return hrddLimiter(req, res, next);
  next();
});
// Large JSON is accepted only after session/service authentication.
app.use('/api', express.json({ limit: '20mb' }));
const employeeRoutes = require('./routes/employees');
const pdsRecordRoutes = require('./routes/pds-records');
const attendanceRoutes = require('./routes/attendance');
const payrollRoutes = require('./routes/payroll');
const auditRoutes = require('./routes/audit');
const trainingRoutes = require('./routes/training');
const taxDistributionsRoutes = require('./routes/tax-distributions');
const deductionsRoutes = require('./routes/deductions');
const earningsRoutes = require('./routes/earnings');

const documentsRoutes = require('./routes/documents');
const departmentsRoutes = require('./routes/departments');
const salaryGradesRoutes = require('./routes/salary-grades');
const positionsRoutes = require('./routes/positions');
const reportsRoutes = require('./routes/reports');
const auditTrailRoutes = require('./routes/audit-trail');
const licensesRoutes = require('./routes/licenses');
const administrativeCasesRoutes = require('./routes/administrative-cases');
const internalReportsRoutes = require('./routes/internal-reports');
const salnRoutes = require('./routes/saln');
const holidaysRoutes = require('./routes/holidays');
const shiftsRoutes = require('./routes/shifts');
const payrollAdjustmentsRoutes = require('./routes/payroll-adjustments');
const passSlipsRoutes = require('./routes/pass-slips');
const overtimeRoutes = require('./routes/overtime');
const shiftChangesRoutes = require('./routes/shift-changes');
const dtrCorrectionsRoutes = require('./routes/dtr-corrections');
const announcementsRoutes = require('./routes/announcements');
const employmentHistoryRoutes = require('./routes/employment-history');
const biometricImportRoutes = require('./routes/biometric-import');
const employmentTypesRoutes = require('./routes/employment-types');
const integrationsHrddRoutes = require('./routes/integrations-hrdd');
const { licenseTypesRouter, issuingAuthoritiesRouter } = require('./routes/license-lookups');
const { divisionsRouter, plantillaRouter, subUnitsRouter, organizationRouter } = require('./routes/organization');

app.use('/api/employees', employeeRoutes);
app.use('/api/pds-records', pdsRecordRoutes);
app.use('/api/profile-photo', require('./routes/profile-photo'));
// The attendance simulator is a demo/test tool: off in production unless
// explicitly enabled (it is Super Administrator-only either way).
if (process.env.NODE_ENV !== 'production' || process.env.ATTENDANCE_SIMULATION_ENABLED === 'true') {
  app.use('/api/attendance/simulation', require('./routes/attendance-simulation'));
}
app.use('/api/attendance', attendanceRoutes);
app.use('/api/attendance-statuses', require('./routes/attendance-statuses'));
app.use('/api/payroll', payrollRoutes);
app.use('/api/audit', auditRoutes);
app.use('/api/training', trainingRoutes);
app.use('/api/tax-distributions', taxDistributionsRoutes);
app.use('/api/deductions', deductionsRoutes);
app.use('/api/earnings', earningsRoutes);

app.use('/api/documents', documentsRoutes);
app.use('/api/departments', departmentsRoutes);
app.use('/api/salary-grades', salaryGradesRoutes);
app.use('/api/positions', positionsRoutes);
app.use('/api/reports', reportsRoutes);
app.use('/api/audit-trail', auditTrailRoutes);
app.use('/api/licenses', licensesRoutes);
app.use('/api/administrative-cases', administrativeCasesRoutes);
app.use('/api/internal-reports', internalReportsRoutes);
app.use('/api/saln', salnRoutes);
app.use('/api/holidays', holidaysRoutes);
app.use('/api/shifts', shiftsRoutes);
app.use('/api/payroll-adjustments', payrollAdjustmentsRoutes);
app.use('/api/pass-slips', passSlipsRoutes);
app.use('/api/dashboard', require('./routes/dashboard'));
app.use('/api/overtime', overtimeRoutes);
app.use('/api/shift-changes', shiftChangesRoutes);
app.use('/api/dtr-corrections', dtrCorrectionsRoutes);
app.use('/api/leave', require('./routes/leave'));
app.use('/api/announcements', announcementsRoutes);
app.use('/api/notifications', require('./routes/notifications'));
app.use('/api/employment-history', employmentHistoryRoutes);
app.use('/api/employment-actions', require('./routes/employment-actions'));
app.use('/api/biometric-import', biometricImportRoutes);
app.use('/api/integrations/hrdd', integrationsHrddRoutes);
app.use('/api/integrations/crosschex', integrationsCrosschex.router);
app.use('/api/employment-types', employmentTypesRoutes);
app.use('/api/license-types', licenseTypesRouter);
app.use('/api/issuing-authorities', issuingAuthoritiesRouter);
app.use('/api/organization', organizationRouter);
app.use('/api/divisions', divisionsRouter);
app.use('/api/sub-units', subUnitsRouter);
app.use('/api/plantilla', plantillaRouter);

const path = require('path');
const os   = require('os');

// ---- Serve built frontend (production mode) ----
// When running on the Windows Server, the built React app is served from ../dist
const distPath = path.join(__dirname, '..', 'dist');
const fs = require('fs');
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath));
  // SPA fallback — non-API GET routes only; unmatched /api/* falls through to 404
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) {
      return next();
    }
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

// ---- 404 Handler ----
app.use((req, res) => {
  res.status(404).json({ error: 'The requested resource was not found.' });
});

// ---- Global Error Handler (B3: sanitize error messages) ----
// Catches any error thrown or passed to next(err) in route handlers.
// Logs the full error server-side but only returns a safe message to the client.
app.use((err, req, res, next) => {
  if (err.type === 'entity.too.large' || err.type === 'entity.parse.failed') {
    const oversized = err.type === 'entity.too.large';
    console.warn(`[HTTP] ${oversized ? 'Oversized' : 'Malformed'} JSON request rejected.`);
    return res.status(oversized ? 413 : 400).json({
      error: oversized ? 'Request body exceeds the allowed size.' : 'Invalid JSON request body.',
      code: oversized ? 'RESOURCE_LIMIT' : 'VALIDATION_FAILED',
    });
  }
  const status = err.status || err.statusCode || 500;

  // Log full error details server-side only
  console.error(`[${new Date().toISOString()}] ${req.method} ${req.path} → ${status}:`, err.message);
  if (status === 500) console.error(err.stack);

  // Return safe message to client — never expose err.message for 500s
  if (status >= 500) {
    if (status === 503) {
      res.set('Retry-After', '5');
      return res.status(503).json({ error: 'Service temporarily unavailable. Please try again.', code: 'UNAVAILABLE' });
    }
    return res.status(500).json({ error: 'An internal server error occurred. Please try again or contact your administrator.' });
  }

  // For 4xx errors (validation, auth, etc.) the message is safe to return
  res.status(status).json({ error: err.message || 'Request failed.' });
});

// ---- Get local network IP ----
function getLocalIP() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return 'unknown';
}

const { domainEventBus } = require('./modules/events/domain-event-bus');
const { createOutboxRelay } = require('./modules/outbox/outbox-relay');
const outboxRelay = createOutboxRelay(require('./db'), domainEventBus, {
  batchSize: process.env.DOMAIN_OUTBOX_BATCH_SIZE,
  leaseMs: process.env.DOMAIN_OUTBOX_LEASE_MS,
  retryBaseMs: process.env.DOMAIN_OUTBOX_RETRY_BASE_MS,
  retryMaxMs: process.env.DOMAIN_OUTBOX_RETRY_MAX_MS,
});

const { createHolidayService } = require('./modules/attendance/holiday-service');
const { createHolidayCalendarSync } = require('./modules/attendance/holiday-calendar-sync');
// Notifications are built from outbox events, so the relay runs unless NOTIFICATIONS_ENABLED=false
// (the relay only claims event types that have a registered handler).
const { createNotificationService } = require('./modules/communications/notification-service');
const { registerNotificationHandlers } = require('./modules/communications/notification-events');
registerNotificationHandlers(domainEventBus, {
  pool: require('./db'),
  service: createNotificationService(require('./db')),
});

const holidayCalendarSync = createHolidayCalendarSync(createHolidayService(require('./db')));

// ---- Start Server ----
const server = http.createServer(httpServerOptions(), app);
server.maxConnections = integerSetting(process.env, 'HTTP_MAX_CONNECTIONS', 200, 10, 2000);
server.maxRequestsPerSocket = 1000;

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n[HRIS] Port ${PORT} is already in use — another server is probably still running.`);
    console.error(`[HRIS] Find it (PowerShell): Get-NetTCPConnection -LocalPort ${PORT} | Select-Object OwningProcess`);
    console.error(`[HRIS] Stop it: Stop-Process -Id <OwningProcess> -Force`);
    console.error(`[HRIS] Or use a different port: set PORT=3002 && npm start\n`);
  } else {
    console.error('[HRIS] Server failed to start:', err.message);
  }
  process.exit(1);
});

server.on('listening', () => {
  const localIP = getLocalIP();
  console.log(`\n=== PCGG HRIS Server ===`);
  console.log(`Local:   http://localhost:${PORT}`);
  console.log(`Network: http://${localIP}:${PORT}`);
  console.log(`\nClients on the same network can access:`);
  console.log(`  http://${localIP}:${PORT}`);
  console.log(`\nPress Ctrl+C to stop.\n`);
});

server.on('close', () => {
  liveRefresh.stop();
  if (employmentActionTimer) clearInterval(employmentActionTimer);
  outboxRelay.stop();
  holidayCalendarSync.stop();
  integrationsCrosschex.service.stopPoller();
  rateLimits.close();
});

// ---- Graceful shutdown (docker stop / Render restart / Ctrl+C) ----
// Stop taking new connections, let in-flight requests finish, then close the
// database pool. The 'close' handler above stops the background workers.
// Forced exit after 25 s stays inside compose's 30 s stop_grace_period.
let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(JSON.stringify({ ts: new Date().toISOString(), level: 'info', msg: 'shutdown', signal }));
  const force = setTimeout(() => {
    console.error(JSON.stringify({ ts: new Date().toISOString(), level: 'error', msg: 'shutdown timed out; forcing exit' }));
    process.exit(1);
  }, 25_000);
  force.unref();
  server.close(async () => {
    try {
      await databasePool.end?.();
    } catch (err) {
      console.error('[HRIS] Error closing the database pool:', err.message);
    } finally {
      process.exit(0);
    }
  });
  // Idle keep-alive sockets would otherwise hold close() open until they time out.
  server.closeIdleConnections?.();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

async function startServer() {
  try {
    await rateLimits.ready();
    server.listen(PORT, '0.0.0.0');
    Promise.resolve(databasePool.ready).then(() => {
      liveRefresh.start();
      holidayCalendarSync.start();
      const processDueEmploymentActions = async () => {
        try {
          const result = await employmentActionsService.applyDueActions();
          if (result.completed || result.failed) {
            console.log('[EmploymentActions] Scheduled actions processed:', result);
          }
        } catch (error) {
          console.error('[EmploymentActions] Scheduled action worker failed:', error.message);
        }
      };
      processDueEmploymentActions();
      employmentActionTimer = setInterval(processDueEmploymentActions, 60_000);
      employmentActionTimer.unref();
    }).catch(error => {
      console.error('[EmploymentActions] Worker could not start:', error.message);
    });
    if (process.env.DOMAIN_OUTBOX_RELAY_ENABLED === 'true' || process.env.NOTIFICATIONS_ENABLED !== 'false') {
      outboxRelay.start(process.env.DOMAIN_OUTBOX_POLL_INTERVAL_MS);
      console.log('[Outbox] Local event relay enabled.');
    }
    if (integrationsCrosschex.service.isEnabled()) {
      integrationsCrosschex.service.startPoller();
    } else {
      console.log('[CrossChex] Polling disabled (set CROSSCHEX_ENABLED=true + API credentials to enable).');
    }
  } catch {
    console.error('[HRIS] Startup failed: shared request protection is unavailable.');
    rateLimits.close();
    process.exit(1);
  }
}
startServer();
