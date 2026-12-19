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
process.env.JWT_SECRET = 'test-only-cookie-jwt';
const { authenticate } = require('./auth');
const { serializeCookie, readSessionCookie, passesCsrfCheck, setSessionCookie, clearSessionCookie } = require('./session-cookie');

afterAll(() => { process.env = { ...originalEnv }; });

const session = () => jwt.sign({ emp_id: 'TEST-1', role: 'Regular Employee', session_version: 0 }, process.env.JWT_SECRET);

function app() {
  const instance = express();
  instance.get('/api/private', authenticate, (req, res) => res.json({ emp_id: req.user.emp_id }));
  instance.post('/api/private', authenticate, (req, res) => res.json({ ok: true }));
  instance.post('/login', (req, res) => { setSessionCookie(res, 'abc'); res.json({}) });
  instance.post('/logout', (req, res) => { clearSessionCookie(res); res.json({}) });
  return instance;
}

test('the session cookie is HttpOnly, SameSite=Strict, scoped to /api, 8 h, and Secure in production', () => {
  const dev = serializeCookie('t', 100, { NODE_ENV: 'development' });
  expect(dev).toBe('hris_session=t; Path=/api; HttpOnly; SameSite=Strict; Max-Age=100');
  expect(serializeCookie('t', 100, { NODE_ENV: 'production' })).toMatch(/; Secure$/);
  expect(serializeCookie('t', 100, { FORCE_HTTPS: 'true' })).toMatch(/; Secure$/);
});

test('login sets and logout expires the cookie', async () => {
  const login = await request(app()).post('/login');
  expect(login.headers['set-cookie'][0]).toMatch(/^hris_session=abc;.*HttpOnly.*SameSite=Strict.*Max-Age=28800/);
  const logout = await request(app()).post('/logout');
  expect(logout.headers['set-cookie'][0]).toMatch(/^hris_session=;.*Max-Age=0/);
});

test('reads only the session cookie', () => {
  expect(readSessionCookie({ headers: { cookie: 'a=1; hris_session=xyz; b=2' } })).toBe('xyz');
  expect(readSessionCookie({ headers: { cookie: 'hris_session=' } })).toBeNull();
  expect(readSessionCookie({ headers: {} })).toBeNull();
});

test('CSRF check: safe methods pass; writes need the custom header', () => {
  expect(passesCsrfCheck({ method: 'GET', headers: {} })).toBe(true);
  expect(passesCsrfCheck({ method: 'POST', headers: {} })).toBe(false);
  expect(passesCsrfCheck({ method: 'PUT', headers: { 'x-hris-request': '1' } })).toBe(true);
});

test('authenticate accepts the cookie for reads, and for writes only with the custom header', async () => {
  const cookie = `hris_session=${session()}`;
  const read = await request(app()).get('/api/private').set('Cookie', cookie);
  expect(read.status).toBe(200);
  expect(read.body.emp_id).toBe('TEST-1');

  const forged = await request(app()).post('/api/private').set('Cookie', cookie);
  expect(forged.status).toBe(403);
  expect(forged.body.code).toBe('CSRF_HEADER_REQUIRED');

  const allowed = await request(app()).post('/api/private').set('Cookie', cookie).set('X-HRIS-Request', '1');
  expect(allowed.status).toBe(200);
});

test('bearer tokens still work without the header, and a bad cookie is rejected', async () => {
  expect((await request(app()).post('/api/private').set('Authorization', `Bearer ${session()}`)).status).toBe(200);
  expect((await request(app()).get('/api/private').set('Cookie', 'hris_session=not-a-jwt')).status).toBe(401);
  expect((await request(app()).get('/api/private')).status).toBe(401);
});
