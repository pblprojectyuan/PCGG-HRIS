const { EventEmitter } = require('events');
const { canReceive, createLiveRefresh } = require('./live-refresh');

const employee = { emp_id: 'EMP-1', role: 'Regular Employee', department: 'Office A', session_version: 1 };
const hr = { emp_id: 'HR-1', role: 'HR Administrator', department: 'HR' };

test('does not deliver retired SALN signals to any role', () => {
  const event = { version: 1, topic: 'saln', employee: 'EMP-1', department: 'Office A' };
  expect(canReceive(employee, event)).toBe(false);
  expect(canReceive(hr, event)).toBe(false);
  expect(canReceive({ emp_id: 'SUP-1', role: 'Department Supervisor', department: 'Office A' }, event)).toBe(false);
  expect(canReceive({ emp_id: 'PAY-1', role: 'Payroll Officer' }, event)).toBe(false);
  expect(canReceive(employee, { version: 1, topic: 'password-resets' })).toBe(false);
  expect(canReceive(hr, { version: 1, topic: 'password-resets' })).toBe(true);
});

test('filters request and announcement signals by the existing list visibility rules', () => {
  const supervisor = { emp_id: 'SUP-1', role: 'Department Supervisor', department: 'Office A' };
  const request = { version: 1, topic: 'overtime', employee: 'EMP-2', department: 'Office A' };
  expect(canReceive(supervisor, request)).toBe(true);
  expect(canReceive(employee, request)).toBe(false);
  expect(canReceive({ emp_id: 'PAY-1', role: 'Payroll Officer' }, { ...request, topic: 'dtr' })).toBe(true);
  const announcement = { version: 1, topic: 'announcements', published: true, audience: 'Department', department: 'Office A' };
  expect(canReceive(employee, announcement)).toBe(true);
  expect(canReceive(employee, { ...announcement, department: 'Office B' })).toBe(false);
  expect(canReceive(employee, { ...announcement, published: false })).toBe(false);
  expect(canReceive(hr, { ...announcement, published: false })).toBe(true);
  expect(canReceive(employee, { ...announcement, version: 2 })).toBe(false);
  const compliance = { version: 1, topic: 'compliance-review', employee: employee.emp_id, department: 'Office A' };
  expect(canReceive(employee, compliance)).toBe(false);
  expect(canReceive(supervisor, compliance)).toBe(false);
  expect(canReceive(hr, compliance)).toBe(true);
});

test('leave signals reach the employee concerned, HR, payroll and the same-department supervisor only', () => {
  const leave = { version: 1, topic: 'leave', employee: 'EMP-1', department: 'Office A' };
  expect(canReceive(employee, leave)).toBe(true);
  expect(canReceive({ emp_id: 'EMP-2', role: 'Regular Employee', department: 'Office A' }, leave)).toBe(false);
  expect(canReceive(hr, leave)).toBe(true);
  expect(canReceive({ emp_id: 'PAY-1', role: 'Payroll Officer' }, leave)).toBe(true);
  expect(canReceive({ emp_id: 'SUP-1', role: 'Department Supervisor', department: 'Office A' }, leave)).toBe(true);
  expect(canReceive({ emp_id: 'SUP-2', role: 'Department Supervisor', department: 'Office B' }, leave)).toBe(false);
});

test('internal-report signals go only to the reporter and non-conflicted reviewers', () => {
  const event = { version: 1, topic: 'internal-reports', employee: 'EMP-1', excluded: ['HR-1'] };
  expect(canReceive(employee, event)).toBe(true);
  expect(canReceive(hr, event)).toBe(false);
  expect(canReceive({ ...hr, emp_id: 'HR-2' }, event)).toBe(true);
  expect(canReceive({ emp_id: 'EMP-2', role: 'Regular Employee' }, event)).toBe(false);
  expect(canReceive({ emp_id: 'SUP-1', role: 'Department Supervisor' }, event)).toBe(false);
});

function response() {
  const res = new EventEmitter();
  res.status = jest.fn().mockReturnValue(res);
  res.set = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  res.flushHeaders = jest.fn();
  res.write = jest.fn().mockReturnValue(true);
  res.end = jest.fn(() => res.emit('close'));
  return res;
}

test('sends only authorized invalidations, bounds connections and closes on listener failure', async () => {
  const listener = new EventEmitter();
  listener.connect = jest.fn().mockResolvedValue();
  listener.query = jest.fn(sql => Promise.resolve(sql.includes('COUNT(*)')
    ? { rows: [{ count: 11 }] } : { rows: [{ instance_id: 'same-db' }] }));
  listener.end = jest.fn().mockResolvedValue();
  const pool = {
    options: { connectionString: 'postgresql://localhost/test' },
    query: jest.fn().mockResolvedValue({ rows: [{ instance_id: 'same-db' }] }),
  };
  const sessionSecurity = { getSessionState: jest.fn().mockResolvedValue({
    is_active: true, status: 'Active', role: 'Regular Employee', session_version: 1, department: 'Office A',
  }) };
  const service = createLiveRefresh({ pool, env: {}, clientFactory: () => listener, sessionSecurity, logger: { log: jest.fn(), error: jest.fn() } });
  service.start();
  await new Promise(resolve => setImmediate(resolve));
  const own = response();
  const other = response();
  service.open({ user: employee }, own);
  service.open({ user: { ...employee, emp_id: 'EMP-2' } }, other);
  listener.emit('notification', {
    channel: 'hris_live_refresh',
    payload: JSON.stringify({ version: 1, topic: 'saln', employee: 'EMP-1' }),
  });
  expect(sessionSecurity.getSessionState).not.toHaveBeenCalled();
  expect(own.write).not.toHaveBeenCalledWith('data: saln\n\n');
  listener.emit('notification', {
    channel: 'hris_live_refresh',
    payload: JSON.stringify({ version: 1, topic: 'dtr', employee: 'EMP-1' }),
  });
  await new Promise(resolve => setImmediate(resolve));
  expect(own.write).toHaveBeenCalledWith('data: dtr\n\n');
  expect(other.write).not.toHaveBeenCalledWith('data: dtr\n\n');
  service.open({ user: employee }, response());
  service.open({ user: employee }, response());
  const excess = response();
  service.open({ user: employee }, excess);
  expect(excess.status).toHaveBeenCalledWith(503);
  own.write.mockClear();
  sessionSecurity.getSessionState.mockResolvedValue({
    is_active: true, status: 'Active', role: 'Regular Employee', session_version: 2, department: 'Office A',
  });
  listener.emit('notification', {
    channel: 'hris_live_refresh',
    payload: JSON.stringify({ version: 1, topic: 'dtr', employee: 'EMP-1' }),
  });
  await new Promise(resolve => setImmediate(resolve));
  expect(own.end).toHaveBeenCalled();
  expect(own.write).not.toHaveBeenCalled();
  listener.emit('error', new Error('connection lost'));
  expect(own.end).toHaveBeenCalled();
  const unavailable = response();
  service.open({ user: employee }, unavailable);
  expect(unavailable.status).toHaveBeenCalledWith(503);
  service.stop();
});

test('does not open streams when the direct listener points to another database', async () => {
  const listener = new EventEmitter();
  listener.connect = jest.fn().mockResolvedValue();
  listener.query = jest.fn().mockResolvedValue({ rows: [{ instance_id: 'other-db' }] });
  listener.end = jest.fn().mockResolvedValue();
  const pool = {
    options: { connectionString: 'postgresql://localhost/test' },
    query: jest.fn().mockResolvedValue({ rows: [{ instance_id: 'same-db' }] }),
  };
  const service = createLiveRefresh({ pool, env: {}, clientFactory: () => listener, logger: { log: jest.fn(), error: jest.fn() } });
  service.start();
  await new Promise(resolve => setImmediate(resolve));
  const res = response();
  service.open({ user: employee }, res);
  expect(res.status).toHaveBeenCalledWith(503);
  service.stop();
});

test('reserves HTTP connection capacity when the configured limit is small', async () => {
  const listener = new EventEmitter();
  listener.connect = jest.fn().mockResolvedValue();
  listener.query = jest.fn(sql => Promise.resolve(sql.includes('COUNT(*)')
    ? { rows: [{ count: 11 }] } : { rows: [{ instance_id: 'same-db' }] }));
  listener.end = jest.fn().mockResolvedValue();
  const pool = {
    options: { connectionString: 'postgresql://localhost/test' },
    query: jest.fn().mockResolvedValue({ rows: [{ instance_id: 'same-db' }] }),
  };
  const service = createLiveRefresh({
    pool, env: { HTTP_MAX_CONNECTIONS: '10' }, clientFactory: () => listener,
    logger: { log: jest.fn(), error: jest.fn() },
  });
  service.start();
  await new Promise(resolve => setImmediate(resolve));
  service.open({ user: employee }, response());
  service.open({ user: { ...employee, emp_id: 'EMP-2' } }, response());
  const excess = response();
  service.open({ user: { ...employee, emp_id: 'EMP-3' } }, excess);
  expect(excess.status).toHaveBeenCalledWith(503);
  service.stop();
});
