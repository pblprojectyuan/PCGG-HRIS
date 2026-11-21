const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { createRateLimitRegistry } = require('./rate-limits');
const { createIdentityBudgets } = require('./identity-budgets');

const secret = 'unit-test-only-secret';
function build() {
  const registry = createRateLimitRegistry({ env: { NODE_ENV: 'test', JWT_SECRET: secret } });
  const budgets = createIdentityBudgets(registry, secret);
  const app = express();
  app.use(...budgets.bodyGuard);
  app.post('/login', budgets.login, (req, res) => res.json({ ok: true }));
  app.post('/login/mfa-verify', budgets.mfa, (req, res) => res.json({ ok: true }));
  app.use((error, req, res, next) => res.status(error.status || 500).json({ error: 'Rejected request.' }));
  return { app, budgets };
}

test('accepts an identity JSON body at 32 KiB but rejects one byte beyond it', async () => {
  const { app } = build();
  const prefix = '{"emp_id":"EMP-1","padding":"';
  const suffix = '"}';
  const body = prefix + 'x'.repeat(32768 - prefix.length - suffix.length) + suffix;
  expect(Buffer.byteLength(body)).toBe(32768);
  expect((await request(app).post('/login').type('json').send(body)).status).toBe(200);
  expect((await request(app).post('/login').type('json').send(body + ' ')).status).toBe(413);
});

test('applies the IP login limiter before JSON parsing, including route case/slash variants', async () => {
  const { app } = build();
  for (let attempt = 0; attempt < 10; attempt++) {
    expect((await request(app).post('/LOGIN/').type('json').send('{broken')).status).toBe(400);
  }
  expect((await request(app).post('/login').type('json').send('{broken')).status).toBe(429);
});

test('uses a verified MFA account identity rather than attacker-controlled token claims', () => {
  const options = {};
  const registry = {
    subjectKey: id => `hashed:${id}`,
    limiter: (scope, config) => { options[scope] = config; return (req, res, next) => next(); },
  };
  createIdentityBudgets(registry, secret);
  const key = options['mfa-account'].keyGenerator;
  const token = jwt.sign({ emp_id: 'EMP-1', purpose: 'mfa_challenge' }, secret, { algorithm: 'HS256' });
  expect(key({ body: { mfaToken: token }, ip: '127.0.0.1' })).toBe('hashed:EMP-1');
  const wrongPurpose = jwt.sign({ emp_id: 'EMP-1', purpose: 'password_reset' }, secret);
  expect(key({ body: { mfaToken: wrongPurpose }, ip: '127.0.0.1' })).toBe('invalid:127.0.0.1');
  const forged = jwt.sign({ emp_id: 'EMP-1', purpose: 'mfa_challenge' }, 'attacker-test-key');
  expect(key({ body: { mfaToken: forged }, ip: '127.0.0.1' })).toBe('invalid:127.0.0.1');
});

test('allows 100 verification resends per account per hour', async () => {
  const registry = createRateLimitRegistry({ env: { NODE_ENV: 'test', JWT_SECRET: secret } });
  const budgets = createIdentityBudgets(registry, secret);
  const app = express();
  app.post('/resend/:id', (req, res, next) => {
    req.user = { emp_id: req.params.id };
    next();
  }, budgets.resend, (req, res) => res.sendStatus(204));

  for (let attempt = 0; attempt < 100; attempt++) {
    expect((await request(app).post('/resend/EMP-1')).status).toBe(204);
  }
  expect((await request(app).post('/resend/EMP-1')).status).toBe(429);
  expect((await request(app).post('/resend/EMP-2')).status).toBe(204);
});
