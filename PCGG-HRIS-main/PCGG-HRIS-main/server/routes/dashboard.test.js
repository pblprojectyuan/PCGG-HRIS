const express = require('express');
const request = require('supertest');

jest.mock('../db', () => ({ query: jest.fn() }));
jest.mock('../modules/core-hr/dashboard-updates-service', () => ({
  createDashboardUpdatesService: () => ({ getUpdates: mockGetUpdates }),
}));
jest.mock('../middleware/auth', () => ({
  authenticate: (req, res, next) => {
    if (!req.headers['x-test-role']) return res.status(401).json({ error: 'Unauthenticated.' });
    req.user = { role: req.headers['x-test-role'] };
    next();
  },
  requireRole: (...roles) => (req, res, next) => {
    if (!roles.includes(req.user.role)) return res.status(403).json({ error: 'Forbidden.' });
    next();
  },
}));

const mockGetUpdates = jest.fn();
const app = express();
app.use('/api/dashboard', require('./dashboard'));

beforeEach(() => {
  mockGetUpdates.mockReset();
});

test('requires authentication and HR authorization', async () => {
  expect((await request(app).get('/api/dashboard/updates')).status).toBe(401);
  expect((await request(app).get('/api/dashboard/updates').set('x-test-role', 'Regular Employee')).status).toBe(403);
  expect(mockGetUpdates).not.toHaveBeenCalled();
});

test('returns live updates with private no-store caching and forwards paging', async () => {
  mockGetUpdates.mockResolvedValue({ pending_total: 4 });
  const result = await request(app).get('/api/dashboard/updates?pds_page=2').set('x-test-role', 'HR Administrator');
  expect(result.status).toBe(200);
  expect(result.body).toEqual({ pending_total: 4 });
  expect(result.headers['cache-control']).toBe('private, no-store');
  expect(mockGetUpdates).toHaveBeenCalledWith({ role: 'HR Administrator' }, { pds_page: '2' });
});

test('does not expose internal database errors', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  mockGetUpdates.mockRejectedValue(new Error('Private database details'));
  const result = await request(app).get('/api/dashboard/updates').set('x-test-role', 'Super Administrator');
  expect(result.status).toBe(500);
  expect(result.body).toEqual({ error: 'Unable to load workforce requests.' });
  expect(log).toHaveBeenCalled();
  log.mockRestore();
});
