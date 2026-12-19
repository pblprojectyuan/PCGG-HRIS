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
test('creates employee credentials using a generated hash and existing defaults', async () => {
  const hashPassword = jest.fn().mockResolvedValue('hashed-default');
  const service = createIdentityService({ hashPassword });
  const client = { query: jest.fn().mockResolvedValue({ rows: [] }) };

  await service.createEmployeeUser(client, { emp_id: 'EMP-1' });

  // No shared default: a long random password nobody knows.
  const [generated, cost] = hashPassword.mock.calls[0];
  expect(generated).not.toBe('pcgg1234');
  expect(generated.length).toBeGreaterThanOrEqual(40);
  expect(cost).toBe(12);
  expect(client.query).toHaveBeenCalledWith(
    'INSERT INTO users (emp_id, password_hash, role, email_verified, must_change_password) VALUES ($1, $2, $3, FALSE, TRUE)',
    ['EMP-1', 'hashed-default', 'Regular Employee']
  );
});

test('assigns the selected valid role at creation', async () => {
  const hashPassword = jest.fn().mockResolvedValue('hashed-password');
  const service = createIdentityService({ hashPassword });
  const client = { query: jest.fn().mockResolvedValue({ rows: [] }) };

  await service.createEmployeeUser(client, { emp_id: 'EMP-2', password: 'secret-value', role: 'Payroll Officer' });

  expect(hashPassword).toHaveBeenCalledWith('secret-value', 12);
  expect(client.query.mock.calls[0][1]).toEqual(['EMP-2', 'hashed-password', 'Payroll Officer']);
});

test('rejects invalid roles at creation', async () => {
  const service = createIdentityService({ hashPassword: jest.fn() });
  const client = { query: jest.fn() };
  await expect(service.createEmployeeUser(client, { emp_id: 'EMP-2', role: 'Unknown' }))
    .rejects.toMatchObject({ status: 400 });
  expect(client.query).not.toHaveBeenCalled();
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

test('invalidates email and password challenges when an account email changes', async () => {
  const service = createIdentityService({ hashPassword: jest.fn() });
  const client = { query: jest.fn().mockResolvedValue({ rows: [] }) };
  await service.invalidateEmailSecurity(client, 'EMP-4', 'HR-1');
  const statements = client.query.mock.calls.map(([sql]) => sql);
  expect(statements[0]).toContain('email_verified = FALSE, session_version = session_version + 1');
  expect(statements[1]).toContain('email_verification_tokens SET used = TRUE');
  expect(statements[2]).toContain('password_change_challenges SET used = TRUE');
  expect(statements[3]).toContain("status = 'Expired'");
  expect(statements[4]).toContain('ACCOUNT_EMAIL_CHANGED');
});
