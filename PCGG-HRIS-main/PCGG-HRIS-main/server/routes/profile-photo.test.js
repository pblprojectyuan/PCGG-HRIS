process.env.JWT_SECRET = 'profile-photo-route-test-only-secret';
process.env.NODE_ENV = 'test';
delete process.env.RATE_LIMIT_REDIS_URL;
jest.mock('dotenv', () => ({ config: jest.fn() }));
jest.mock('../db', () => ({}));
let mockRole = 'Regular Employee';
jest.mock('../modules/identity/session-security-service', () => ({
  createSessionSecurityService: () => ({ getSessionState: async () => ({
    role: mockRole, session_version: 0, is_active: true, must_change_password: false, status: 'Active',
  }) }),
}));
jest.mock('../middleware/rate-limits', () => ({
  getRateLimitRegistry: () => ({ limiter: () => (req, res, next) => next() }),
}));
jest.mock('../modules/identity/profile-photo-service', () => ({
  ...jest.requireActual('../modules/identity/profile-photo-service'),
  createProfilePhotoService: () => mockService,
}));

const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const sharp = require('sharp');
const mockService = { getMetadata: jest.fn(), getImage: jest.fn(), save: jest.fn() };
const app = express();
app.use('/api/profile-photo', require('./profile-photo'));
const photo = { id: '12345678-1234-1234-1234-123456789012', uploaded_at: '2026-11-14T00:00:00Z' };
const bearer = role => {
  mockRole = role;
  return `Bearer ${jwt.sign({ emp_id: 'EMP-SELF', role, session_version: 0 }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' })}`;
};
let root;
let image;

beforeAll(async () => {
  root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'hris-photo-route-'));
  image = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#123456' } }).jpeg().toBuffer();
  await fs.promises.writeFile(path.join(root, 'photo.jpg'), image);
});
beforeEach(() => {
  jest.clearAllMocks();
  mockService.getMetadata.mockResolvedValue({ photo: null });
  mockService.getImage.mockResolvedValue(path.join(root, 'photo.jpg'));
  mockService.save.mockResolvedValue({ photo });
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());
afterAll(async () => { await fs.promises.rm(root, { recursive: true, force: true }); });

const upload = (role = 'Regular Employee') => request(app).put('/api/profile-photo')
  .set('Authorization', bearer(role)).attach('file', image, { filename: 'photo.JPG', contentType: 'application/octet-stream' });

test('unauthenticated reads and uploads do not reach photo storage', async () => {
  expect((await request(app).get('/api/profile-photo')).status).toBe(401);
  expect((await request(app).get('/api/profile-photo/image')).status).toBe(401);
  expect((await request(app).put('/api/profile-photo').attach('file', image, 'photo.jpg')).status).toBe(401);
  expect(mockService.save).not.toHaveBeenCalled();
});

test.each(['Regular Employee', 'Department Supervisor', 'Payroll Officer', 'Finance / Auditor', 'HR Administrator', 'Super Administrator'])('%s can upload only to their signed-in account', async role => {
  const response = await upload(role);
  expect(response.status).toBe(200);
  expect(response.body).toEqual({ photo });
  expect(mockService.save).toHaveBeenCalledWith('EMP-SELF', expect.objectContaining({ buffer: image }));
});

test('metadata and private image reads cannot be redirected to another employee', async () => {
  const metadata = await request(app).get('/api/profile-photo?emp_id=EMP-OTHER').set('Authorization', bearer('Regular Employee'));
  expect(metadata.body).toEqual({ photo: null });
  expect(mockService.getMetadata).toHaveBeenCalledWith('EMP-SELF');
  const result = await request(app).get('/api/profile-photo/image?emp_id=EMP-OTHER').set('Authorization', bearer('Regular Employee'));
  expect(result.status).toBe(200);
  expect(result.headers['content-type']).toMatch(/^image\/jpeg/);
  expect(result.headers['cache-control']).toBe('private, no-store');
  expect(result.headers['x-content-type-options']).toBe('nosniff');
  expect(result.body).toEqual(image);
  expect(mockService.getImage).toHaveBeenCalledWith('EMP-SELF');
});

test('unexpected target fields, additional files and oversized uploads are rejected before storage', async () => {
  const auth = bearer('Regular Employee');
  expect((await request(app).put('/api/profile-photo').set('Authorization', auth)
    .field('emp_id', 'EMP-OTHER').attach('file', image, 'photo.jpg')).status).toBe(400);
  expect((await request(app).put('/api/profile-photo').set('Authorization', auth)
    .attach('file', image, 'one.jpg').attach('file', image, 'two.jpg')).status).toBe(400);
  const big = await request(app).put('/api/profile-photo').set('Authorization', auth)
    .attach('file', Buffer.alloc(2 * 1024 * 1024 + 1), 'photo.jpg');
  expect(big.status).toBe(413);
  expect(big.body.code).toBe('RESOURCE_LIMIT');
  expect(mockService.save).not.toHaveBeenCalled();
});

test('the multipart parser accepts the inclusive 2 MiB boundary', async () => {
  const exact = Buffer.alloc(2 * 1024 * 1024);
  image.copy(exact);
  const result = await request(app).put('/api/profile-photo').set('Authorization', bearer('Regular Employee'))
    .attach('file', exact, 'photo.jpg');
  expect(result.status).toBe(200);
});

test('upload concurrency is bounded at two with an explicit retry response', async () => {
  let started;
  const bothStarted = new Promise(resolve => { started = resolve; });
  const pending = [];
  mockService.save.mockImplementation(() => new Promise(resolve => {
    pending.push(resolve);
    if (pending.length === 2) started();
  }));
  const first = upload().then(response => response);
  const second = upload().then(response => response);
  await bothStarted;
  try {
    const third = await upload();
    expect(third.status).toBe(503);
    expect(third.headers['retry-after']).toBe('5');
  } finally {
    pending.forEach(resolve => resolve({ photo }));
    await Promise.all([first, second]);
  }
  expect((await first).status).toBe(200);
  expect((await second).status).toBe(200);
  expect(mockService.save).toHaveBeenCalledTimes(2);
});

test('internal failures do not expose database or filesystem details', async () => {
  mockService.getMetadata.mockRejectedValueOnce(new Error('private database details'));
  const response = await request(app).get('/api/profile-photo').set('Authorization', bearer('Regular Employee'));
  expect(response.status).toBe(500);
  expect(response.body).toEqual({ error: 'An internal server error occurred.', code: 'INTERNAL' });
  expect(console.error).toHaveBeenCalled();
});
