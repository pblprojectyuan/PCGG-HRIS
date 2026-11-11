const { createIdentityService } = require('./identity-service');
const bcrypt = require('bcrypt');

test('real bcrypt stores salted cost-12 hashes rather than plaintext and rejects the wrong password', async () => {
  const service = createIdentityService({ hashPassword: bcrypt.hash });
  const client = { query: jest.fn().mockResolvedValue({ rows: [] }) };
  const password = 'Synthetic-Test-Password-Only!42';
  await service.createEmployeeUser(client, { emp_id: 'TEST-1', password });
  await service.createEmployeeUser(client, { emp_id: 'TEST-2', password });
  const first = client.query.mock.calls[0][1][1];
  const second = client.query.mock.calls[1][1][1];
  expect(first).not.toBe(password);
  expect(second).not.toBe(first);
  expect(bcrypt.getRounds(first)).toBe(12);
  expect(await bcrypt.compare(password, first)).toBe(true);
  expect(await bcrypt.compare('incorrect-password', first)).toBe(false);
  expect(client.query.mock.calls.every(([, params]) => !params.includes(password))).toBe(true);
});

test('HR reset writes a real cost-12 hash, never the supplied plaintext', async () => {
  const service = createIdentityService({ hashPassword: bcrypt.hash });
  const pool = { query: jest.fn().mockResolvedValue({ rows: [{ emp_id: 'TEST-1' }] }) };
  const password = 'Synthetic-Reset-Only!42';
  await service.setEmployeePassword(pool, 'TEST-1', password, 'TEST-HR');
  const hash = pool.query.mock.calls[1][1][0];
  expect(bcrypt.getRounds(hash)).toBe(12);
  expect(await bcrypt.compare(password, hash)).toBe(true);
  expect(JSON.stringify(pool.query.mock.calls)).not.toContain(password);
});

test('creates employee credentials using a generated hash and existing defaults', async () => {
  const hashPassword = jest.fn().mockResolvedValue('hashed-default');
  const service = createIdentityService({ hashPassword });
  const client = { query: jest.fn().mockResolvedValue({ rows: [] }) };

  await service.createEmployeeUser(client, { emp_id: 'EMP-1' });

  expect(hashPassword).toHaveBeenCalledWith('pcgg1234', 12);
  expect(client.query).toHaveBeenCalledWith(
    'INSERT INTO users (emp_id, password_hash, role, email_verified) VALUES ($1, $2, $3, FALSE)',
    ['EMP-1', 'hashed-default', 'Regular Employee']
  );
});

test('uses supplied password and role when provisioning an employee identity', async () => {
  const hashPassword = jest.fn().mockResolvedValue('hashed-password');
  const service = createIdentityService({ hashPassword });
  const client = { query: jest.fn().mockResolvedValue({ rows: [] }) };

  await service.createEmployeeUser(client, { emp_id: 'EMP-2', password: 'secret-value', role: 'Payroll Officer' });

  expect(hashPassword).toHaveBeenCalledWith('secret-value', 12);
  expect(client.query.mock.calls[0][1]).toEqual(['EMP-2', 'hashed-password', 'Payroll Officer']);
});

test('updates an employee role through Identity', async () => {
  const service = createIdentityService({ hashPassword: jest.fn() });
  const client = { query: jest.fn().mockResolvedValue({ rows: [] }) };

  await service.updateEmployeeRole(client, 'EMP-3', 'HR Administrator');

  expect(client.query).toHaveBeenCalledWith(
    'UPDATE users SET role = $2 WHERE emp_id = $1',
    ['EMP-3', 'HR Administrator']
  );
});

test('toggles an employee identity active state through Identity', async () => {
  const service = createIdentityService({ hashPassword: jest.fn() });
  const client = { query: jest.fn().mockResolvedValue({ rows: [] }) };

  await service.setAccountActive(client, 'EMP-4', false);

  expect(client.query).toHaveBeenCalledWith(
    'UPDATE users SET is_active = $2 WHERE emp_id = $1',
    ['EMP-4', false]
  );
});

test('resets an existing employee password and records the HR audit event', async () => {
  const hashPassword = jest.fn().mockResolvedValue('hashed-new-password');
  const service = createIdentityService({ hashPassword });
  const pool = { query: jest.fn()
    .mockResolvedValueOnce({ rows: [{ emp_id: 'EMP-5', first_name: 'Grace', last_name: 'Hopper' }] })
    .mockResolvedValueOnce({ rows: [], rowCount: 1 })
    .mockResolvedValueOnce({ rows: [], rowCount: 1 }) };

  const employee = await service.setEmployeePassword(pool, 'EMP-5', 'long-password', 'HR-1');

  expect(employee).toEqual({ emp_id: 'EMP-5', first_name: 'Grace', last_name: 'Hopper' });
  expect(hashPassword).toHaveBeenCalledWith('long-password', 12);
  expect(pool.query.mock.calls[1]).toEqual([
    'UPDATE users SET password_hash = $1 WHERE emp_id = $2',
    ['hashed-new-password', 'EMP-5'],
  ]);
  expect(pool.query.mock.calls[2][1]).toEqual([
    'EMP-5', JSON.stringify({ reset_by: 'HR-1', method: 'hr_admin' }), 'HR-1',
  ]);
});

test('returns null and avoids password writes for a missing employee', async () => {
  const hashPassword = jest.fn();
  const service = createIdentityService({ hashPassword });
  const pool = { query: jest.fn().mockResolvedValue({ rows: [] }) };

  await expect(service.setEmployeePassword(pool, 'MISSING', 'long-password', 'HR-1')).resolves.toBeNull();

  expect(pool.query).toHaveBeenCalledTimes(1);
  expect(hashPassword).not.toHaveBeenCalled();
});
