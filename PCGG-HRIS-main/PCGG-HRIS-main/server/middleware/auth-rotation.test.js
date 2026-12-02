jest.mock('dotenv', () => ({ config: jest.fn() }));
jest.mock('../db', () => ({ query: jest.fn().mockResolvedValue({
  rows: [{ is_active: true, role: 'Regular Employee', session_version: 0, must_change_password: false, status: 'Active' }],
}) }));
jest.mock('./request-budgets', () => ({
  createAuthenticatedBudgets: () => (req, res, next) => next(),
}));
const jwt = require('jsonwebtoken');
const express = require('express');
const request = require('supertest');
const originalEnv = { ...process.env };
process.env.JWT_SECRET = 'test-only-current-jwt';
const { authenticate } = require('./auth');
const pool = require('../db');

afterAll(() => { process.env = { ...originalEnv }; });

function app() {
  const instance = express();
  instance.get('/protected', authenticate, (req, res) => res.json({ emp_id: req.user.emp_id }));
  return instance;
}

test('rejects sessions signed with a previous key even when legacy overlap settings are present', async () => {
  process.env.JWT_PREVIOUS_SECRET = 'test-only-previous-jwt';
  process.env.JWT_PREVIOUS_SECRET_VALID_UNTIL = new Date(Date.now() + 3600000).toISOString();
  const token = jwt.sign({ emp_id: 'TEST-1', role: 'Regular Employee' }, process.env.JWT_PREVIOUS_SECRET);
  expect((await request(app()).get('/protected').set('Authorization', `Bearer ${token}`)).status).toBe(401);
  const currentToken = jwt.sign({ emp_id: 'TEST-1', role: 'Regular Employee', session_version: 0 }, process.env.JWT_SECRET);
  expect((await request(app()).get('/protected').set('Authorization', `Bearer ${currentToken}`)).status).toBe(200);
});

test.each(['password_reset', 'email_verify', 'mfa_challenge'])('one-shot %s tokens are never accepted as sessions', async purpose => {
  const token = jwt.sign({ emp_id: 'TEST-1', role: 'Regular Employee', purpose }, 'test-only-previous-jwt');
  expect((await request(app()).get('/protected').set('Authorization', `Bearer ${token}`)).status).toBe(401);
});

test('requires a password change on protected APIs while permitting the change flow', async () => {
  pool.query.mockResolvedValueOnce({ rows: [{ is_active: true, role: 'Regular Employee', session_version: 0, must_change_password: true, status: 'Active' }] })
    .mockResolvedValueOnce({ rows: [{ is_active: true, role: 'Regular Employee', session_version: 0, must_change_password: true, status: 'Active' }] });
  const instance = express();
  instance.get('/api/private', authenticate, (req, res) => res.sendStatus(200));
  instance.get('/api/auth/me', authenticate, (req, res) => res.sendStatus(200));
  const token = jwt.sign({ emp_id: 'TEST-1', role: 'Regular Employee', session_version: 0 }, process.env.JWT_SECRET);
  expect((await request(instance).get('/api/private').set('Authorization', `Bearer ${token}`)).status).toBe(403);
  expect((await request(instance).get('/api/auth/me').set('Authorization', `Bearer ${token}`)).status).toBe(200);
});

test('refuses non-staff roles such as Applicant on the staff API, even with a valid token', async () => {
  pool.query.mockClear();
  const token = jwt.sign({ emp_id: 'APP-1', role: 'Applicant', session_version: 0 }, process.env.JWT_SECRET);
  expect((await request(app()).get('/protected').set('Authorization', `Bearer ${token}`)).status).toBe(403);
  expect(pool.query).not.toHaveBeenCalled();
});

test('rejects sessions after the account session version changes', async () => {
  pool.query.mockResolvedValueOnce({ rows: [{ is_active: true, role: 'Regular Employee', session_version: 1, must_change_password: false, status: 'Active' }] });
  const token = jwt.sign({ emp_id: 'TEST-1', role: 'Regular Employee', session_version: 0 }, process.env.JWT_SECRET);
  expect((await request(app()).get('/protected').set('Authorization', `Bearer ${token}`)).status).toBe(401);
});

test('permits email-code verification during a mandatory password change', async () => {
  pool.query.mockResolvedValueOnce({ rows: [{
    is_active: true, role: 'Regular Employee', session_version: 0,
    must_change_password: true, email_verified: true, status: 'Active',
  }] });
  const instance = express();
  instance.post('/api/auth/verify-password-change-code', authenticate, (req, res) => res.sendStatus(200));
  const token = jwt.sign({ emp_id: 'TEST-1', role: 'Regular Employee', session_version: 0 }, process.env.JWT_SECRET);
  expect((await request(instance).post('/api/auth/verify-password-change-code').set('Authorization', `Bearer ${token}`)).status).toBe(200);
});

test('uses the current database department instead of a token claim', async () => {
  const instance = express();
  instance.get('/department', authenticate, (req, res) => res.json({ department: req.user.department }));
  pool.query.mockResolvedValueOnce({ rows: [{
    is_active: true, role: 'Department Supervisor', session_version: 0,
    must_change_password: false, status: 'Active', department: 'Legal',
  }] });
  const token = jwt.sign({ emp_id: 'SUP-1', role: 'Department Supervisor', session_version: 0, department: 'Finance' }, process.env.JWT_SECRET);
  const response = await request(instance).get('/department').set('Authorization', `Bearer ${token}`);
  expect(response.status).toBe(200);
  expect(response.body.department).toBe('Legal');
});

test('requires email verification on protected APIs while permitting verification requests', async () => {
  const state = { is_active: true, role: 'Regular Employee', session_version: 0, must_change_password: false, email_verified: false, status: 'Active' };
  pool.query.mockResolvedValue({ rows: [state] });
  const instance = express();
  instance.get('/api/private', authenticate, (req, res) => res.sendStatus(200));
  instance.get('/api/auth/me', authenticate, (req, res) => res.sendStatus(200));
  instance.post('/api/auth/resend-verification', authenticate, (req, res) => res.sendStatus(200));
  const token = jwt.sign({ emp_id: 'TEST-1', role: 'Regular Employee', session_version: 0 }, process.env.JWT_SECRET);
  expect((await request(instance).get('/api/private').set('Authorization', `Bearer ${token}`)).body.code).toBe('EMAIL_VERIFICATION_REQUIRED');
  expect((await request(instance).get('/api/auth/me').set('Authorization', `Bearer ${token}`)).status).toBe(200);
  expect((await request(instance).post('/api/auth/resend-verification').set('Authorization', `Bearer ${token}`)).status).toBe(200);
});
