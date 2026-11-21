// Route-level authorisation contracts (AGENTS.md §5) for the endpoints fixed by
// docs/AUDIT-AGENTS-COMPLIANCE-2026-10-30.md (C1-C3, M3). Uses real signed
// JWTs, the real `authenticate` and `requireRole`; only the database and the
// WFH helper are mocked, so the guards themselves are under test.
process.env.JWT_SECRET = 'authorization-routes-test-only-secret';
process.env.NODE_ENV = 'test';
delete process.env.RATE_LIMIT_REDIS_URL;

jest.mock('dotenv', () => ({ config: jest.fn() }));
jest.mock('../db', () => ({ query: jest.fn(), connect: jest.fn() }));
const mockSessionStates = new Map();
jest.mock('../modules/identity/session-security-service', () => ({
  createSessionSecurityService: () => ({ getSessionState: async empId => mockSessionStates.get(empId) }),
}));
jest.mock('../utils/wfh-attendance', () => ({
  WFH_SOURCE: 'Web WFH (Friday)',
  assertCanClockIn: jest.fn(),
  assertCanClockOut: jest.fn(),
  getManilaTimeString: jest.fn(),
  getCurrentShift: jest.fn(),
  determineStatus: jest.fn(),
  getTodayAttendance: jest.fn(),
  getWfhTodayStatus: jest.fn(),
}));

const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const pool = require('../db');
const wfh = require('../utils/wfh-attendance');

const app = express();
app.use(express.json());
for (const route of ['deductions', 'earnings', 'licenses', 'reports', 'attendance', 'employment-actions', 'overtime', 'shift-changes']) {
  app.use(`/api/${route}`, require(`./${route}`));
}

const bearer = (role, empId = 'EMP-SELF') => {
  mockSessionStates.set(empId, { role, session_version: 0, is_active: true, must_change_password: false, status: 'Active' });
  return `Bearer ${jwt.sign({ emp_id: empId, role, session_version: 0 }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' })}`;
};
const get = (path, role, empId) => request(app).get(path).set('Authorization', bearer(role, empId));

const REPORTS = [
  '/api/reports/salary-distribution',
  '/api/reports/position-assignments',
  '/api/reports/payroll-cost',
];

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  pool.query.mockReset().mockResolvedValue({ rows: [] });
});
afterEach(() => jest.restoreAllMocks());

test.each(['get', 'post', 'put'])('retired shift-change %s requests cannot access records', async method => {
  const path = method === 'put' ? '/api/shift-changes/1/approve' : '/api/shift-changes';
  expect((await request(app)[method](path)).status).toBe(401);
  expect((await request(app)[method](path).set('Authorization', bearer('HR Administrator'))).status).toBe(410);
  expect(pool.query).not.toHaveBeenCalled();
});

test.each(['Regular Employee', 'Department Supervisor'])('%s cannot review or record actual overtime', async role => {
  for (const action of ['approve', 'actual-hours']) {
    const response = await request(app).put(`/api/overtime/1/${action}`).set('Authorization', bearer(role))
      .send({ status: 'Approved', actual_hours: 2 });
    expect(response.status).toBe(403);
  }
  expect(pool.query).not.toHaveBeenCalled();
});

describe('C1 — deductions/earnings', () => {
  test.each(['deductions', 'earnings'])('/%s/employee/all is payroll-only', async kind => {
    expect((await get(`/api/${kind}/employee/all`, 'Regular Employee')).status).toBe(403);
    expect((await get(`/api/${kind}/employee/all`, 'Department Supervisor')).status).toBe(403);
    expect((await get(`/api/${kind}/employee/all`, 'Payroll Officer')).status).toBe(200);
  });

  test.each(['deductions', 'earnings'])("/%s/employee/:emp_id rejects another employee's record", async kind => {
    const response = await get(`/api/${kind}/employee/EMP-OTHER`, 'Regular Employee', 'EMP-SELF');
    expect(response.status).toBe(403);
    expect(response.body).toEqual({ error: 'Access denied.', code: 'FORBIDDEN' });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test.each(['deductions', 'earnings'])('/%s/employee/:emp_id allows self and HR', async kind => {
    expect((await get(`/api/${kind}/employee/EMP-SELF`, 'Regular Employee', 'EMP-SELF')).status).toBe(200);
    expect((await get(`/api/${kind}/employee/EMP-OTHER`, 'HR Administrator', 'HR-1')).status).toBe(200);
  });
});

describe('C2 — reports', () => {
  test.each(REPORTS)('%s rejects a regular employee', async path => {
    expect((await get(path, 'Regular Employee')).status).toBe(403);
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('a payroll officer can run reports organisation-wide', async () => {
    const response = await get('/api/reports/salary-distribution?department=Legal', 'Payroll Officer');
    expect(response.status).toBe(200);
    expect(pool.query.mock.calls[0][1]).toEqual(['Legal']);
  });

  test("a supervisor is pinned to their own department, whatever the query says", async () => {
    pool.query.mockImplementation(sql => Promise.resolve(
      /SELECT department FROM employees WHERE emp_id/.test(sql) ? { rows: [{ department: 'Finance' }] } : { rows: [] }
    ));
    const response = await get('/api/reports/salary-distribution?department=Legal', 'Department Supervisor', 'SUP-1');
    expect(response.status).toBe(200);
    const reportCall = pool.query.mock.calls.find(([sql]) => /FROM employees e/.test(sql));
    expect(reportCall[1]).toEqual(['Finance']);
  });
});

describe('C3 — licenses', () => {
  test.each(['/api/licenses', '/api/licenses/5'])('%s is HR-only', async path => {
    expect((await get(path, 'Regular Employee')).status).toBe(403);
    expect((await get(path, 'Payroll Officer')).status).toBe(403);
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('HR can list licenses', async () => {
    expect((await get('/api/licenses', 'HR Administrator', 'HR-1')).status).toBe(200);
  });
});

describe('Employment actions — HR only', () => {
  test('denies non-HR users and allows HR to view actions', async () => {
    expect((await get('/api/employment-actions', 'Regular Employee')).status).toBe(403);
    expect(pool.query).not.toHaveBeenCalled();
    expect((await get('/api/employment-actions', 'HR Administrator', 'HR-1')).status).toBe(200);
  });
});

describe('M3 — WFH clock-in/out never return internal error text', () => {
  test.each([['clock-in', 'assertCanClockIn'], ['clock-out', 'assertCanClockOut']])(
    '%s maps an unexpected failure to a generic 500', async (action, fn) => {
      wfh[fn].mockRejectedValue(new Error('relation "secret_table" does not exist'));
      const response = await request(app).post(`/api/attendance/wfh/${action}`).set('Authorization', bearer('Regular Employee'));
      expect(response.status).toBe(500);
      expect(response.body).toEqual({ error: 'An internal server error occurred.' });
      expect(JSON.stringify(response.body)).not.toContain('secret_table');
    });

  test('keeps client-safe policy rejections (4xx) as-is', async () => {
    wfh.assertCanClockIn.mockRejectedValue(Object.assign(new Error('Already clocked in today.'), { status: 409 }));
    const response = await request(app).post('/api/attendance/wfh/clock-in').set('Authorization', bearer('Regular Employee'));
    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: 'Already clocked in today.' });
  });
});
