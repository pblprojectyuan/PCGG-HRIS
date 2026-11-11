jest.mock('dotenv', () => ({ config: jest.fn() }));
jest.mock('./request-budgets', () => ({
  createAuthenticatedBudgets: () => (req, res, next) => next(),
}));
const jwt = require('jsonwebtoken');
const express = require('express');
const request = require('supertest');
const originalEnv = { ...process.env };
process.env.JWT_SECRET = 'test-only-current-jwt';
delete process.env.JWT_PREVIOUS_SECRET;
delete process.env.JWT_PREVIOUS_SECRET_VALID_UNTIL;
const { authenticate } = require('./auth');

afterAll(() => { process.env = { ...originalEnv }; });
beforeEach(() => {
  process.env.JWT_PREVIOUS_SECRET = 'test-only-previous-jwt';
  process.env.JWT_PREVIOUS_SECRET_VALID_UNTIL = new Date(Date.now() + 3600000).toISOString();
});

function app() {
  const instance = express();
  instance.get('/protected', authenticate, (req, res) => res.json({ emp_id: req.user.emp_id }));
  return instance;
}

test('existing sessions remain usable during overlap and stop working at its deadline', async () => {
  const token = jwt.sign({ emp_id: 'TEST-1', role: 'Regular Employee' }, 'test-only-previous-jwt');
  expect((await request(app()).get('/protected').set('Authorization', `Bearer ${token}`)).status).toBe(200);
  process.env.JWT_PREVIOUS_SECRET_VALID_UNTIL = new Date(Date.now() - 1).toISOString();
  expect((await request(app()).get('/protected').set('Authorization', `Bearer ${token}`)).status).toBe(401);
});

test.each(['password_reset', 'email_verify', 'mfa_challenge'])('old %s tokens never become sessions during rotation', async purpose => {
  const token = jwt.sign({ emp_id: 'TEST-1', role: 'Regular Employee', purpose }, 'test-only-previous-jwt');
  expect((await request(app()).get('/protected').set('Authorization', `Bearer ${token}`)).status).toBe(401);
});
