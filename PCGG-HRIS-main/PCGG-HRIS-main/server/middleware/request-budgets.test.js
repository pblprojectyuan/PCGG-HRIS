const { EventEmitter } = require('events');
const express = require('express');
const request = require('supertest');
const {
  createConcurrencyGate, createTaskGate, createAuthenticatedBudgets,
  createApiAuthentication, httpServerOptions,
} = require('./request-budgets');

function responseDouble() {
  const res = new EventEmitter();
  res.set = jest.fn().mockReturnValue(res);
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
}

test('bounds active HTTP requests and releases capacity exactly once', () => {
  const gate = createConcurrencyGate(1);
  const first = responseDouble();
  const next = jest.fn();
  gate({}, first, next);
  const rejected = responseDouble();
  gate({}, rejected, next);
  expect(rejected.status).toHaveBeenCalledWith(503);
  first.emit('finish');
  first.emit('close');
  gate({}, responseDouble(), next);
  expect(next).toHaveBeenCalledTimes(2);
  const stillFull = responseDouble();
  gate({}, stillFull, next);
  expect(stillFull.status).toHaveBeenCalledWith(503);
});

test('bounds actual async password work and releases capacity on task failure', async () => {
  const gate = createTaskGate(1);
  let resolve;
  const active = gate(() => new Promise(done => { resolve = done; }));
  await expect(gate(async () => 'unexpected')).rejects.toMatchObject({ status: 503 });
  resolve('done');
  await expect(active).resolves.toBe('done');
  await expect(gate(async () => { throw new Error('task failed'); })).rejects.toThrow('task failed');
  await expect(gate(async () => 'recovered')).resolves.toBe('recovered');
});

test('applies account/resource budgets only once even if authentication runs twice', () => {
  const scopes = [];
  const registry = {
    subjectKey: value => value,
    limiter: scope => (req, res, next) => { scopes.push(scope); next(); },
  };
  const budget = createAuthenticatedBudgets(registry);
  const req = { user: { emp_id: 'EMP-1' }, originalUrl: '/api/REPORTS/payroll-cost/', is: () => false };
  const res = responseDouble();
  const next = jest.fn();
  budget(req, res, next);
  budget(req, res, next);
  expect(scopes).toEqual(['account', 'expensive-account', 'expensive-global']);
  expect(next).toHaveBeenCalledTimes(2);
  res.emit('finish');
});

test('multipart requests receive account and aggregate upload budgets', () => {
  const scopes = [];
  const registry = {
    subjectKey: value => value,
    limiter: scope => (req, res, next) => { scopes.push(scope); next(); },
  };
  const budget = createAuthenticatedBudgets(registry);
  const req = { user: { emp_id: 'EMP-1' }, originalUrl: '/api/documents/upload', is: () => true };
  const res = responseDouble();
  budget(req, res, jest.fn());
  expect(scopes).toEqual(['account', 'upload-account', 'upload-global']);
  res.emit('close');
});

test('authenticates protected JSON before parsing while preserving service-key POSTs', async () => {
  const auth = jest.fn((req, res, next) =>
    req.headers.authorization === 'Bearer test' ? next() : res.status(401).json({ error: 'No session.' }));
  const hrdd = jest.fn((req, res, next) =>
    req.headers['x-hrdd-api-key'] === 'test-key' ? next() : res.status(401).json({ error: 'No service key.' }));
  const app = express();
  app.use('/api', createApiAuthentication(auth, hrdd), express.json({ limit: '20mb' }));
  app.all('*', (req, res) => res.json({ parsed: !!req.body }));
  expect((await request(app).post('/api/employees').type('json').send('{broken')).status).toBe(401);
  expect((await request(app).post('/api/employees').set('Authorization', 'Bearer test').send({ text: 'x'.repeat(1024 * 1024) })).status).toBe(200);
  expect((await request(app).post('/api/integrations/HRDD/leave-balance/').set('X-HRDD-Api-Key', 'test-key').send({})).status).toBe(200);
  expect((await request(app).get('/api/integrations/hrdd/leave-balance').set('X-HRDD-Api-Key', 'test-key')).status).toBe(401);
  expect((await request(app).post('/api/integrations/hrdd/other').set('X-HRDD-Api-Key', 'test-key').send({})).status).toBe(401);
});

test('sets explicit header/body deadlines and rejects unsafe configuration', () => {
  expect(httpServerOptions({})).toMatchObject({
    requestTimeout: 60000, headersTimeout: 10000, keepAliveTimeout: 5000, maxHeaderSize: 16384,
  });
  expect(() => httpServerOptions({ HTTP_HEADERS_TIMEOUT_MS: '0' })).toThrow();
  expect(() => httpServerOptions({ HTTP_REQUEST_TIMEOUT_MS: '3000', HTTP_HEADERS_TIMEOUT_MS: '4000' })).toThrow();
  expect(() => httpServerOptions({ HTTP_REQUEST_TIMEOUT_MS: 'Infinity' })).toThrow();
});
