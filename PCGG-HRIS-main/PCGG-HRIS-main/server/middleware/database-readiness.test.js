const express = require('express');
const request = require('supertest');
const { createDatabaseReadinessMiddleware } = require('./database-readiness');

function createApp(pool) {
  const app = express();
  app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
  app.use('/api', createDatabaseReadinessMiddleware(pool));
  app.get('/api/employees', (req, res) => res.json([]));
  return app;
}

test('keeps liveness healthy but returns retryable 503 for API while database is starting', async () => {
  const app = createApp({ isReady: false });
  expect((await request(app).get('/api/health')).status).toBe(200);
  const response = await request(app).get('/api/employees');
  expect(response.status).toBe(503);
  expect(response.headers['retry-after']).toBe('5');
  expect(response.body).toMatchObject({ code: 'UNAVAILABLE' });
});

test('passes API requests after database startup succeeds', async () => {
  const app = createApp({ isReady: true });
  expect((await request(app).get('/api/employees')).status).toBe(200);
});
