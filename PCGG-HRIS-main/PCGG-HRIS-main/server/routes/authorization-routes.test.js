// Route-level authorisation contracts (AGENTS.md §5) for the endpoints fixed by
// docs/security/AUDIT-AGENTS-COMPLIANCE-2026-10-30.md (C1-C3, M3). Uses real signed
// JWTs, the real `authenticate` and `requireRole`; database and time-clock
// operations are mocked, so the guards themselves are under test.
process.env.JWT_SECRET = 'authorization-routes-test-only-secret';
process.env.NODE_ENV = 'test';
delete process.env.RATE_LIMIT_REDIS_URL;

jest.mock('dotenv', () => ({ config: jest.fn() }));
jest.mock('../db', () => ({ query: jest.fn(), connect: jest.fn() }));
const mockSessionStates = new Map();
jest.mock('../modules/identity/session-security-service', () => ({
  createSessionSecurityService: () => ({ getSessionState: async empId => mockSessionStates.get(empId) }),
}));
const mockTimeClock = { getTodayStatus: jest.fn(), clockIn: jest.fn(), clockOut: jest.fn(), editRecord: jest.fn() };
jest.mock('../modules/attendance/time-clock-service', () => ({
  createTimeClockService: () => mockTimeClock,
}));
const mockSimulation = { getState: jest.fn(), clockIn: jest.fn(), clockOut: jest.fn(), editSession: jest.fn(), reset: jest.fn() };
jest.mock('../modules/attendance/attendance-simulation-service', () => ({
  createAttendanceSimulationService: () => mockSimulation,
}));
const mockLeave = {
  policy: jest.fn(), validate: jest.fn(), listApplications: jest.fn(), getApplication: jest.fn(),
  fileApplication: jest.fn(), attachDocument: jest.fn(), getDocument: jest.fn(), reviewApplication: jest.fn(),
  cancelApplication: jest.fn(), getSummary: jest.fn(), listPayrollRecords: jest.fn(),
};
jest.mock('../modules/leave/leave-application-service', () => ({
  createLeaveApplicationService: () => mockLeave,
}));

const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const pool = require('../db');

const app = express();
app.use(express.json());
app.use('/api/attendance/simulation', require('./attendance-simulation'));
for (const route of ['deductions', 'earnings', 'licenses', 'administrative-cases', 'internal-reports', 'reports', 'attendance', 'employment-actions', 'overtime', 'shift-changes', 'saln', 'payroll', 'audit-trail', 'leave']) {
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
  for (const method of Object.values(mockTimeClock)) method.mockReset().mockResolvedValue({ record: null, canClockIn: true });
  for (const method of Object.values(mockSimulation)) method.mockReset().mockResolvedValue({ record: null, canClockIn: true });
  for (const method of Object.values(mockLeave)) method.mockReset().mockResolvedValue([]);
});
afterEach(() => jest.restoreAllMocks());

describe('Leave applications (CS Form 6)', () => {
  test('every leave endpoint requires authentication', async () => {
    for (const [method, path] of [['get', '/api/leave'], ['post', '/api/leave'], ['get', '/api/leave/summary'],
      ['post', '/api/leave/validate'], ['get', '/api/leave/payroll-records'], ['put', '/api/leave/1/review'],
      ['put', '/api/leave/1/cancel'], ['get', '/api/leave/1/documents/x'], ['post', '/api/leave/1/documents']]) {
      expect((await request(app)[method](path)).status).toBe(401);
    }
    expect(Object.values(mockLeave).every(method => !method.mock.calls.length)).toBe(true);
  });

  test.each(['Regular Employee', 'Department Supervisor', 'Payroll Officer', 'Finance / Auditor'])(
    '%s cannot approve or disapprove leave', async role => {
      const response = await request(app).put('/api/leave/1/review').set('Authorization', bearer(role)).send({ decision: 'Approved' });
      expect(response.status).toBe(403);
      expect(mockLeave.reviewApplication).not.toHaveBeenCalled();
    }
  );

  test('HR review and employee filing act as the signed-in user, not the request body', async () => {
    await request(app).put('/api/leave/7/review').set('Authorization', bearer('HR Administrator', 'HR-9'))
      .send({ decision: 'Approved', emp_id: 'SOMEONE-ELSE', role: 'Super Administrator' });
    expect(mockLeave.reviewApplication).toHaveBeenCalledWith(
      expect.objectContaining({ emp_id: 'HR-9', role: 'HR Administrator' }), '7', expect.any(Object));
    mockLeave.fileApplication.mockResolvedValue({ id: 1 });
    const filed = await request(app).post('/api/leave').set('Authorization', bearer('Regular Employee', 'EMP-5'))
      .send({ leave_code: 'VL', role: 'HR Administrator' });
    expect(filed.status).toBe(201);
    expect(mockLeave.fileApplication.mock.calls[0][0]).toMatchObject({ emp_id: 'EMP-5', role: 'Regular Employee' });
  });

  test('only payroll-capable roles read the approved-leave payroll feed', async () => {
    for (const role of ['Regular Employee', 'Department Supervisor', 'Finance / Auditor']) {
      expect((await get('/api/leave/payroll-records', role)).status).toBe(403);
    }
    expect(mockLeave.listPayrollRecords).not.toHaveBeenCalled();
    expect((await get('/api/leave/payroll-records', 'Payroll Officer')).status).toBe(200);
  });

  test('rule violations return 400 with every error; unexpected failures stay generic', async () => {
    mockLeave.fileApplication.mockRejectedValue(Object.assign(new Error('First problem'), { status: 400, errors: ['First problem', 'Second'] }));
    const invalid = await request(app).post('/api/leave').set('Authorization', bearer('Regular Employee')).send({});
    expect(invalid.status).toBe(400);
    expect(invalid.body).toEqual({ error: 'First problem', errors: ['First problem', 'Second'] });
    mockLeave.listApplications.mockRejectedValue(new Error('relation "secret" does not exist'));
    const failed = await get('/api/leave', 'HR Administrator');
    expect(failed.status).toBe(500);
    expect(failed.body).toEqual({ error: 'An internal server error occurred.' });
  });
});

test.each(['Regular Employee', 'Department Supervisor', 'Payroll Officer', 'Finance / Auditor', 'HR Administrator'])(
  '%s cannot read or write attendance simulations', async role => {
    expect((await get('/api/attendance/simulation/today', role)).status).toBe(403);
    for (const action of ['clock-in', 'clock-out']) {
      expect((await request(app).post(`/api/attendance/simulation/${action}`)
        .set('Authorization', bearer(role)).send({ effective_timestamp: '2026-12-13T08:00:00+08:00' })).status).toBe(403);
    }
    expect(mockSimulation.getState).not.toHaveBeenCalled();
    expect(mockSimulation.clockIn).not.toHaveBeenCalled();
    expect(mockSimulation.clockOut).not.toHaveBeenCalled();
    expect((await request(app).put('/api/attendance/simulation/sessions/1')
      .set('Authorization', bearer(role)).send({ effective_time_in: '2026-12-13T08:00:00+08:00', effective_time_out: null })).status).toBe(403);
    expect(mockSimulation.editSession).not.toHaveBeenCalled();
    expect((await request(app).post('/api/attendance/simulation/reset')
      .set('Authorization', bearer(role)).send({})).status).toBe(403);
    expect(mockSimulation.reset).not.toHaveBeenCalled();
  }
);

test.each(['Super Administrator'])('%s simulation uses authenticated identity, not request identity or actual time', async role => {
  const response = await request(app).post('/api/attendance/simulation/clock-in')
    .set('Authorization', bearer(role, 'ADMIN-SELF'))
    .send({ emp_id: 'OTHER', mode: 'regular', effective_timestamp: '2026-12-13T08:00:00+08:00', actual_timestamp: '2000-01-01T00:00:00Z' });
  expect(response.status).toBe(201);
  expect(mockSimulation.clockIn).toHaveBeenCalledWith('ADMIN-SELF', 'regular', '2026-12-13T08:00:00+08:00');
  expect((await request(app).put('/api/attendance/simulation/sessions/1')
    .set('Authorization', bearer(role, 'ADMIN-SELF')).send({ emp_id: 'OTHER', mode: 'regular',
      effective_time_in: '2026-12-13T08:00:00+08:00', effective_time_out: '2026-12-13T17:00:00+08:00' })).status).toBe(200);
  expect(mockSimulation.editSession).toHaveBeenCalledWith('ADMIN-SELF', '1', 'regular',
    '2026-12-13T08:00:00+08:00', '2026-12-13T17:00:00+08:00');
  expect((await request(app).post('/api/attendance/simulation/reset')
    .set('Authorization', bearer(role, 'ADMIN-SELF')).send({ emp_id: 'OTHER', mode: 'wfh', date: '2026-12-13' })).status).toBe(200);
  expect(mockSimulation.reset).toHaveBeenCalledWith('ADMIN-SELF', 'wfh', '2026-12-13');
  expect((await request(app).post('/api/attendance/simulation/reset').send({})).status).toBe(401);
  expect((await request(app).get('/api/attendance/simulation/today')).status).toBe(401);
});

test.each(['Regular Employee', 'Department Supervisor', 'Payroll Officer', 'Finance / Auditor', 'HR Administrator', 'Super Administrator'])(
  '%s can list only their own released payslips', async role => {
    expect((await request(app).get('/api/payroll/mine')).status).toBe(401);
    const response = await get('/api/payroll/mine?emp_id=OTHER', role, 'EMP-SELF');
    expect(response.status).toBe(200);
    expect(pool.query.mock.calls[0][0]).toContain("emp_id = $1 AND status = 'Released'");
    expect(pool.query.mock.calls[0][1]).toEqual(['EMP-SELF']);
  }
);

test('audit trail remains restricted to HR and Super Administrators', async () => {
  expect((await get('/api/audit-trail', 'Finance / Auditor')).status).toBe(403);
  expect(pool.query).not.toHaveBeenCalled();
});

test('internal reports require authentication and restrict the review queue to HR and Super', async () => {
  expect((await request(app).get('/api/internal-reports')).status).toBe(401);
  expect((await get('/api/internal-reports/review', 'Regular Employee')).status).toBe(403);
  expect((await request(app).put('/api/internal-reports/1/review')
    .set('Authorization', bearer('Regular Employee')).send({ action: 'Close', remarks: 'No' })).status).toBe(403);
  expect((await get('/api/internal-reports', 'Regular Employee', 'EMP-1')).status).toBe(200);
  expect(pool.query.mock.calls[0][1]).toEqual(['EMP-1']);
});

test.each(['administrative-cases', 'licenses'])('%s review requests are HR-only and Super cannot review', async route => {
  expect((await get(`/api/${route}/review-requests`, 'Regular Employee')).status).toBe(403);
  expect((await request(app).put(`/api/${route}/review-requests/1`)
    .set('Authorization', bearer('Super Administrator')).send({ status: 'Approved' })).status).toBe(403);
  expect(pool.query).not.toHaveBeenCalled();
});

test('super case creation queues a request rather than creating a case', async () => {
  pool.query.mockImplementation(async sql => {
    if (sql.startsWith('SELECT emp_id FROM employees')) return { rows: [{ emp_id: 'EMP-1' }] };
    if (sql.includes('INSERT INTO compliance_review_requests')) return { rows: [{ id: 1, status: 'Pending' }] };
    throw new Error('Unexpected query');
  });
  const response = await request(app).post('/api/administrative-cases')
    .set('Authorization', bearer('Super Administrator'))
    .send({ emp_id: 'EMP-1', case_type: 'Example', severity: 'Minor', description: 'Details',
      status: 'Under Investigation', filed_date: '2999-01-01' });
  expect(response.status).toBe(202);
  expect(response.body.status).toBe('Pending');
  expect(pool.query.mock.calls.some(([sql]) => sql.includes('INSERT INTO administrative_cases'))).toBe(false);
});

test('super license creation queues a request rather than creating a license', async () => {
  pool.query.mockImplementation(async sql => {
    if (sql.startsWith('SELECT emp_id FROM employees')) return { rows: [{ emp_id: 'EMP-1' }] };
    if (sql.includes('SELECT eligibility_row')) return { rows: [{ eligibility_row: {
      eligibility_name: 'Example', license_number: 'N1', license_validity: '2999-01-01',
    } }] };
    if (sql.includes('FROM issuing_authorities')) return { rows: [{ name: 'Agency' }] };
    if (sql.includes('INSERT INTO compliance_review_requests')) return { rows: [{ id: 1, status: 'Pending' }] };
    throw new Error('Unexpected query');
  });
  const response = await request(app).post('/api/licenses').set('Authorization', bearer('Super Administrator'))
    .send({ emp_id: 'EMP-1', pds_eligibility_id: 'E1', issuing_authority: 'Agency',
      issue_date: '2026-01-01', status: 'Active' });
  expect(response.status).toBe(202);
  expect(pool.query.mock.calls.some(([sql]) => sql.includes('INSERT INTO employee_licenses'))).toBe(false);
});

test.each(['get', 'post', 'put'])('retired shift-change %s requests cannot access records', async method => {
  const path = method === 'put' ? '/api/shift-changes/1/approve' : '/api/shift-changes';
  expect((await request(app)[method](path)).status).toBe(401);
  expect((await request(app)[method](path).set('Authorization', bearer('HR Administrator'))).status).toBe(410);
  expect(pool.query).not.toHaveBeenCalled();
});

test.each([
  ['get', '/api/saln'],
  ['post', '/api/saln'],
  ['get', '/api/saln/1'],
  ['put', '/api/saln/1'],
  ['delete', '/api/saln/1'],
  ['get', '/api/saln/compliance/2026'],
])('retired SALN %s %s rejects all roles without accessing records', async (method, path) => {
  expect((await request(app)[method](path)).status).toBe(401);
  for (const role of ['Regular Employee', 'Department Supervisor', 'Payroll Officer', 'Finance / Auditor', 'HR Administrator', 'Super Administrator']) {
    const response = await request(app)[method](path).set('Authorization', bearer(role));
    expect(response.status).toBe(410);
    expect(response.body.error).toBe('SALN records are retired.');
  }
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

describe('M3 — web clock-in/out never return internal error text', () => {
  test.each([['wfh', 'clock-in', 'clockIn'], ['wfh', 'clock-out', 'clockOut'], ['clock', 'clock-in', 'clockIn'], ['clock', 'clock-out', 'clockOut']])(
    '%s/%s maps an unexpected failure to a generic 500', async (mode, action, fn) => {
      mockTimeClock[fn].mockRejectedValue(new Error('relation "secret_table" does not exist'));
      const response = await request(app).post(`/api/attendance/${mode}/${action}`).set('Authorization', bearer('Regular Employee'));
      expect(response.status).toBe(500);
      expect(response.body).toEqual({ error: 'An internal server error occurred.' });
      expect(JSON.stringify(response.body)).not.toContain('secret_table');
    });

  test('keeps client-safe policy rejections (4xx) as-is', async () => {
    mockTimeClock.clockIn.mockRejectedValue(Object.assign(new Error('Already clocked in today.'), { status: 409 }));
    const response = await request(app).post('/api/attendance/wfh/clock-in').set('Authorization', bearer('Regular Employee'));
    expect(response.status).toBe(409);
    expect(response.body).toEqual({ error: 'Already clocked in today.' });
  });
});

test.each(['Regular Employee', 'Department Supervisor', 'Payroll Officer', 'Finance / Auditor', 'HR Administrator', 'Super Administrator'])(
  '%s can use the regular clock only as their authenticated employee', async role => {
    expect((await get('/api/attendance/clock/today?emp_id=EMP-OTHER', role)).status).toBe(200);
    expect(mockTimeClock.getTodayStatus).toHaveBeenCalledWith('EMP-SELF', 'regular', undefined, undefined, role === 'Super Administrator');
    for (const [action, method, status] of [['clock-in', 'clockIn', 201], ['clock-out', 'clockOut', 200]]) {
      const response = await request(app).post(`/api/attendance/clock/${action}`)
        .set('Authorization', bearer(role)).send({ emp_id: 'EMP-OTHER', date: '2000-01-01', time_in: '01:00',
          flexibleTiming: true, role: 'Super Administrator' });
      expect(response.status).toBe(status);
      expect(mockTimeClock[method]).toHaveBeenCalledWith('EMP-SELF', 'regular', undefined, role === 'Super Administrator');
    }
  });

test('regular clock status and mutations require authentication', async () => {
  expect((await request(app).get('/api/attendance/clock/today')).status).toBe(401);
  for (const action of ['clock-in', 'clock-out']) {
    expect((await request(app).post(`/api/attendance/clock/${action}`)).status).toBe(401);
  }
  expect(mockTimeClock.getTodayStatus).not.toHaveBeenCalled();
  expect(mockTimeClock.clockIn).not.toHaveBeenCalled();
  expect(mockTimeClock.clockOut).not.toHaveBeenCalled();
});

test('a busy time clock responds with retryable 503 and Retry-After', async () => {
  mockTimeClock.clockIn.mockRejectedValue(Object.assign(new Error('Time clock is busy.'), { status: 503 }));
  const response = await request(app).post('/api/attendance/clock/clock-in').set('Authorization', bearer('Regular Employee'));
  expect(response.status).toBe(503);
  expect(response.headers['retry-after']).toBe('5');
});

test.each(['Regular Employee', 'Department Supervisor', 'Payroll Officer', 'Finance / Auditor', 'HR Administrator'])(
  '%s cannot edit live attendance by spoofing testing privileges', async role => {
    expect((await request(app).put('/api/attendance/clock/records/7').set('Authorization', bearer(role))
      .send({ role: 'Super Administrator', time_in: '08:00', time_out: '17:00' })).status).toBe(403);
    expect(mockTimeClock.editRecord).not.toHaveBeenCalled();
  });

test('live attendance editing requires authentication and uses only the Super Administrator identity', async () => {
  const body = { emp_id: 'OTHER', mode: 'wfh', time_in: '08:00', time_out: '17:00', actual_timestamp: '2000-01-01' };
  expect((await request(app).put('/api/attendance/clock/records/7').send(body)).status).toBe(401);
  expect(mockTimeClock.editRecord).not.toHaveBeenCalled();
  expect((await request(app).put('/api/attendance/clock/records/7')
    .set('Authorization', bearer('Super Administrator', 'ADMIN-SELF')).send(body)).status).toBe(200);
  expect(mockTimeClock.editRecord).toHaveBeenCalledWith('ADMIN-SELF', '7', 'wfh', '08:00', '17:00');
});

test.each(['HR Administrator', 'Super Administrator'])('%s WFH timing privileges come from authenticated role', async role => {
  expect((await get('/api/attendance/wfh/today?flexibleTiming=true', role)).status).toBe(200);
  expect(mockTimeClock.getTodayStatus).toHaveBeenCalledWith('EMP-SELF', 'wfh', undefined, undefined, role === 'Super Administrator');
  expect((await request(app).post('/api/attendance/wfh/clock-in').set('Authorization', bearer(role))
    .send({ flexibleTiming: true })).status).toBe(201);
  expect(mockTimeClock.clockIn).toHaveBeenCalledWith('EMP-SELF', 'wfh', undefined, role === 'Super Administrator');
});
