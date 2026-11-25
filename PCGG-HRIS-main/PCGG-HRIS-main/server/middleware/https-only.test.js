const express = require('express');
const request = require('supertest');
const { configureHttps } = require('./https-only');

function makeApp(force = 'true', trustProxy = 1) {
  const app = express();
  app.set('trust proxy', trustProxy);
  configureHttps(app, { FORCE_HTTPS: force });
  const handler = jest.fn((req, res) => res.json({ secure: req.secure, body: req.body }));
  app.use(express.json());
  app.get('/sample', handler);
  app.post('/sample', handler);
  return { app, handler };
}

test('redirects plaintext GET before executing the application', async () => {
  const { app, handler } = makeApp();
  const response = await request(app).get('/sample?a=1').set('Host', 'hris.example.test');
  expect(response.status).toBe(308);
  expect(response.headers.location).toBe('https://hris.example.test/sample?a=1');
  expect(handler).not.toHaveBeenCalled();
});

test('rejects plaintext POST without parsing or processing credentials', async () => {
  const { app, handler } = makeApp();
  const response = await request(app).post('/sample').type('json').send('{malformed-private-body');
  expect(response.status).toBe(426);
  expect(response.body.error).toMatch(/HTTPS is required/);
  expect(response.headers.location).toBeUndefined();
  expect(handler).not.toHaveBeenCalled();
});

test.each(['get', 'post'])('accepts %s forwarded from a trusted HTTPS terminator with HSTS', async method => {
  const { app, handler } = makeApp();
  const call = request(app)[method]('/sample').set('X-Forwarded-Proto', 'https');
  const response = await (method === 'post' ? call.send({ example: 'synthetic-only' }) : call);
  expect(response.status).toBe(200);
  expect(response.body.secure).toBe(true);
  expect(response.headers['strict-transport-security']).toContain('max-age=31536000');
  expect(handler).toHaveBeenCalledTimes(1);
});

test('does not trust an HTTPS header when proxy trust is disabled', async () => {
  const { app } = makeApp('true', false);
  expect((await request(app).post('/sample').set('X-Forwarded-Proto', 'https')).status).toBe(426);
});

test('preserves explicit localhost HTTP development mode', async () => {
  const { app } = makeApp('false');
  const response = await request(app).post('/sample').send({ example: 'synthetic-only' });
  expect(response.status).toBe(200);
  expect(response.body.secure).toBe(false);
  expect(response.headers['strict-transport-security']).toBeUndefined();
});
