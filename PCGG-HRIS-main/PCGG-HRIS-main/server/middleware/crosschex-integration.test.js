jest.mock('dotenv', () => ({ config: jest.fn() }));
const express = require('express');
const request = require('supertest');
const { verifyCrosschexWebhook } = require('./crosschex-integration');
const originalEnv = { ...process.env };

beforeEach(() => {
  process.env.CROSSCHEX_WEBHOOK_SECRET = 'test-only-current-webhook';
  delete process.env.CROSSCHEX_WEBHOOK_PREVIOUS_SECRET;
  delete process.env.CROSSCHEX_WEBHOOK_PREVIOUS_SECRET_VALID_UNTIL;
});
afterEach(() => { process.env = { ...originalEnv }; jest.restoreAllMocks(); });

function app() {
  const instance = express();
  instance.use(express.json());
  instance.post('/webhook', verifyCrosschexWebhook, (req, res) => res.sendStatus(204));
  return instance;
}

test.each(['X-CrossChex-Secret', 'X-Api-Key', 'Authorization'])('supports bounded rotation through the existing %s header', async header => {
  const value = secret => header === 'Authorization' ? `Bearer ${secret}` : secret;
  process.env.CROSSCHEX_WEBHOOK_PREVIOUS_SECRET = 'test-only-old-webhook';
  process.env.CROSSCHEX_WEBHOOK_PREVIOUS_SECRET_VALID_UNTIL = new Date(Date.now() + 3600000).toISOString();
  expect((await request(app()).post('/webhook').set(header, value('test-only-old-webhook'))).status).toBe(204);
  expect((await request(app()).post('/webhook').set(header, value('test-only-current-webhook'))).status).toBe(204);
  process.env.CROSSCHEX_WEBHOOK_PREVIOUS_SECRET_VALID_UNTIL = new Date(Date.now() - 1).toISOString();
  expect((await request(app()).post('/webhook').set(header, value('test-only-old-webhook'))).status).toBe(401);
});

test('rejects unknown secrets and never accepts body or query secrets', async () => {
  expect((await request(app()).post('/webhook').set('X-Api-Key', 'unknown')).status).toBe(401);
  expect((await request(app()).post('/webhook?secret=test-only-current-webhook')
    .send({ secret: 'test-only-current-webhook' })).status).toBe(401);
});

test('fails closed with an explicit error on invalid rotation configuration', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  process.env.CROSSCHEX_WEBHOOK_PREVIOUS_SECRET = 'test-only-old-webhook';
  expect((await request(app()).post('/webhook').set('X-Api-Key', 'test-only-current-webhook')).status).toBe(503);
  expect(console.error).toHaveBeenCalled();
});
