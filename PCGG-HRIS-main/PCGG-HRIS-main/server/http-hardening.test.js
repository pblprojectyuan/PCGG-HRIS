const http = require('http');
const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');

let app;
let serverOptions;
let mockServer;
const secret = 'http-contract-test-only-secret';

beforeAll(async () => {
  process.env.JWT_SECRET = secret;
  process.env.HRDD_API_KEY = 'http-contract-service-key';
  process.env.NODE_ENV = 'test';
  delete process.env.RATE_LIMIT_REDIS_URL;
  delete process.env.FORCE_HTTPS;
  delete process.env.DOMAIN_OUTBOX_RELAY_ENABLED;
  jest.doMock('dotenv', () => ({ config: jest.fn() }));
  jest.doMock('./utils/email', () => ({
    sendPasswordResetEmail: jest.fn(), sendVerificationEmail: jest.fn(),
  }));
  jest.doMock('./db', () => ({ query: jest.fn(), connect: jest.fn(), isReady: true }));
  jest.doMock('./modules/core-hr/employment-actions-service', () => ({
    createEmploymentActionsService: () => ({ applyDueActions: jest.fn().mockResolvedValue({}) }),
  }));
  jest.doMock('./modules/identity/session-security-service', () => ({
    createSessionSecurityService: () => ({ getSessionState: async () => ({
      role: 'Regular Employee', session_version: 0, is_active: true, must_change_password: false, status: 'Active',
    }) }),
  }));
  jest.doMock('./modules/outbox/outbox-relay', () => ({
    createOutboxRelay: () => ({ start: jest.fn(), stop: jest.fn() }),
  }));
  jest.doMock('./modules/events/live-refresh', () => ({
    createLiveRefresh: () => ({ open: jest.fn(), start: jest.fn(), stop: jest.fn() }),
  }));
  jest.doMock('./modules/attendance/holiday-calendar-sync', () => ({
    createHolidayCalendarSync: () => ({ start: jest.fn(), stop: jest.fn() }),
  }));
  jest.doMock('./modules/identity/auth-service', () => ({
    createAuthService: () => ({ login: async () => ({ success: true }) }),
  }));
  const ordinaryRoutes = [
    'employees', 'attendance', 'payroll', 'audit', 'training', 'tax-distributions',
    'deductions', 'earnings', 'documents',     'departments',
    'salary-grades', 'positions', 'reports', 'audit-trail', 'licenses',
    'administrative-cases', 'saln', 'holidays', 'shifts', 'payroll-adjustments',
    'pass-slips', 'overtime', 'shift-changes', 'dtr-corrections', 'announcements',
    'employment-history', 'biometric-import', 'employment-types',
  ];
  for (const route of ordinaryRoutes) {
    jest.doMock(`./routes/${route}`, () => {
      const router = express.Router();
      router.post('/echo', (req, res) => res.json({ length: req.body.text.length }));
      return router;
    });
  }
  jest.doMock('./routes/license-lookups', () => ({
    licenseTypesRouter: express.Router(), issuingAuthoritiesRouter: express.Router(),
  }));
  jest.doMock('./routes/organization', () => ({
    divisionsRouter: express.Router(), plantillaRouter: express.Router(),
    subUnitsRouter: express.Router(), organizationRouter: express.Router(),
  }));
  jest.doMock('./routes/integrations-hrdd', () => {
    const router = express.Router();
    router.post('/leave-balance', (req, res) => res.json({ value: req.body.value }));
    return router;
  });
  jest.doMock('./routes/integrations-crosschex', () => ({
    router: express.Router(),
    webhookHandler: (req, res) => res.json({ received: req.body.records.length }),
    service: { isEnabled: () => false, startPoller: jest.fn(), stopPoller: jest.fn() },
  }));
  mockServer = { on: jest.fn().mockReturnThis(), listen: jest.fn() };
  const create = jest.spyOn(http, 'createServer').mockImplementationOnce((options, application) => {
    serverOptions = options;
    app = application;
    return mockServer;
  });
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.isolateModules(() => require('./index'));
  create.mockRestore();
  await new Promise(resolve => setImmediate(resolve));
});

afterAll(() => jest.restoreAllMocks());

test('applies explicit socket/header/request controls without starting a real backend', () => {
  expect(serverOptions).toMatchObject({ requestTimeout: 60000, headersTimeout: 10000, maxHeaderSize: 16384 });
  expect(mockServer.maxConnections).toBe(200);
  expect(mockServer.maxRequestsPerSocket).toBe(1000);
  expect(mockServer.listen).toHaveBeenCalledTimes(1);
});

test('keeps health public and rejects unauthenticated large/malformed bodies before parsing', async () => {
  expect((await request(app).get('/api/health')).status).toBe(200);
  const denied = await request(app).post('/api/employees/echo').type('json').send('{invalid');
  expect(denied.status).toBe(401);
});

test('retains authenticated attachment-size JSON support and safe malformed-JSON errors', async () => {
  const token = jwt.sign({ emp_id: 'EMP-1', role: 'Regular Employee', session_version: 0 }, secret);
  const accepted = await request(app).post('/api/employees/echo')
    .set('Authorization', `Bearer ${token}`).send({ text: 'x'.repeat(1024 * 1024) });
  expect(accepted.status).toBe(200);
  expect(accepted.body.length).toBe(1024 * 1024);
  const malformed = await request(app).post('/api/employees/echo')
    .set('Authorization', `Bearer ${token}`).type('json').send('{"private":"sensitive",bad}');
  expect(malformed.status).toBe(400);
  expect(malformed.body).toEqual({ error: 'Invalid JSON request body.', code: 'VALIDATION_FAILED' });
});

test('mounts identity body limits before the global large-body parser', async () => {
  const oversized = await request(app).post('/api/auth/login')
    .send({ emp_id: 'EMP-1', password: 'x'.repeat(32768) });
  expect(oversized.status).toBe(413);
  expect(oversized.body.code).toBe('RESOURCE_LIMIT');
});

test('preserves HRDD service-key authentication before JSON parsing', async () => {
  const accepted = await request(app).post('/api/integrations/hrdd/leave-balance')
    .set('X-HRDD-Api-Key', 'http-contract-service-key').send({ value: 5 });
  expect(accepted.status).toBe(200);
  expect(accepted.body).toEqual({ value: 5 });
  const denied = await request(app).post('/api/integrations/hrdd/leave-balance')
    .type('json').send('{invalid');
  expect(denied.status).toBe(401);
});

test('retains the independent early webhook parser and its existing 256 KiB cap', async () => {
  const oversized = await request(app).post('/api/integrations/crosschex/webhook')
    .send({ records: [], text: 'x'.repeat(256 * 1024) });
  expect(oversized.status).toBe(413);
  expect(oversized.body.code).toBe('RESOURCE_LIMIT');
});
