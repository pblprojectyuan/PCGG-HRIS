const crypto = require('crypto');
const bcrypt = require('bcrypt');
const { createPasswordSecurityService, GENERIC_REQUEST } = require('./password-security-service');

function fixture() {
  const client = { query: jest.fn().mockResolvedValue({ rows: [] }), release: jest.fn() };
  const pool = { query: jest.fn(), connect: jest.fn().mockResolvedValue(client) };
  const deps = { comparePassword: jest.fn().mockResolvedValue(true), hashPassword: jest.fn().mockResolvedValue('new-hash'), sendCode: jest.fn().mockResolvedValue(), secret: 'test-secret' };
  return { client, pool, deps, service: createPasswordSecurityService(pool, deps) };
}
const hash = (purpose, code) => crypto.createHmac('sha256', 'test-secret').update(`${purpose}\0E1\0${code}`).digest('hex');

test('reset requests return the same response for unknown employees without issuing a code', async () => {
  const { service, deps } = fixture();
  await expect(service.requestReset({ emp_id: 'E1', email: 'e@example.test' })).resolves.toEqual(GENERIC_REQUEST);
  expect(deps.sendCode).not.toHaveBeenCalled();
});

test('approval sends a code and rolls back when mail delivery fails', async () => {
  const { client, service, deps } = fixture();
  client.query.mockImplementation(sql => Promise.resolve({ rows: sql.includes('SELECT r.emp_id') ? [{ emp_id: 'E1', email: 'e@example.test', first_name: 'E' }] : [] }));
  deps.sendCode.mockRejectedValue(new Error('smtp unavailable'));
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  await expect(service.reviewRequest('1', 'HR1', 'approve')).rejects.toMatchObject({ status: 503 });
  expect(client.query.mock.calls.some(([sql]) => sql === 'ROLLBACK')).toBe(true);
  expect(client.query.mock.calls.some(([sql]) => sql === 'COMMIT')).toBe(false);
  log.mockRestore();
});

test('a bad reset code increments attempts without changing the password', async () => {
  const { client, service } = fixture();
  client.query.mockImplementation(sql => Promise.resolve({ rows: sql.includes('SELECT r.id') ? [{ id: 1, code_hash: hash('reset', '123456'), attempts: 0, valid_time: true }] : [] }));
  await expect(service.resetPassword({ emp_id: 'E1', code: '000000', new_password: 'a-new-password' })).rejects.toMatchObject({ status: 401 });
  expect(client.query.mock.calls.some(([sql]) => sql.includes('attempts = attempts + 1'))).toBe(true);
  expect(client.query.mock.calls.some(([sql]) => sql.includes('UPDATE users SET password_hash'))).toBe(false);
  expect(client.query.mock.calls.some(([sql]) => sql === 'COMMIT')).toBe(true);
});

test('an approved reset consumes the code and invalidates existing sessions in one transaction', async () => {
  const { client, service } = fixture();
  client.query.mockImplementation(sql => Promise.resolve({ rows: sql.includes('SELECT r.id') ? [{ id: 1, code_hash: hash('reset', '123456'), attempts: 0, valid_time: true }] : [] }));
  await expect(service.resetPassword({ emp_id: 'E1', code: '123456', new_password: 'a-new-password' })).resolves.toMatchObject({ success: true });
  expect(client.query.mock.calls.some(([sql]) => sql.includes("status = 'Completed'"))).toBe(true);
  expect(client.query.mock.calls.some(([sql]) => sql.includes('session_version = session_version + 1'))).toBe(true);
  expect(client.query.mock.calls.some(([sql]) => sql.includes('email_verified = TRUE'))).toBe(true);
  expect(client.query.mock.calls.some(([sql]) => sql === 'COMMIT')).toBe(true);
});

test('password change requires a valid code bound to the current session version', async () => {
  const { pool, client, service } = fixture();
  pool.query.mockResolvedValue({ rows: [{ password_hash: 'old-hash' }] });
  client.query.mockImplementation(sql => Promise.resolve({ rows: sql.includes('SELECT c.code_hash')
    ? [{ code_hash: hash('change', '123456'), attempts: 0, used: false, valid_time: true, session_version: 1, current_version: 2 }] : [] }));
  await expect(service.changePassword('E1', { current_password: 'old-password', new_password: 'new-password', confirm_password: 'new-password', verification_token: hash('change-verified', hash('change', '123456')) })).rejects.toMatchObject({ status: 400 });
  expect(client.query.mock.calls.some(([sql]) => sql.includes('UPDATE users SET password_hash'))).toBe(false);
});

test('password change consumes the code and expires other reset requests', async () => {
  const { pool, client, service } = fixture();
  pool.query.mockResolvedValue({ rows: [{ password_hash: 'old-hash' }] });
  client.query.mockImplementation(sql => Promise.resolve({ rows: sql.includes('SELECT c.code_hash')
    ? [{ code_hash: hash('change', '123456'), attempts: 0, used: false, valid_time: true, session_version: 1, current_version: 1 }] : [] }));
  const verified = await service.verifyChangeCode('E1', { current_password: 'old-password', code: '123456' });
  expect(client.query.mock.calls.some(([sql]) => sql.includes('UPDATE users SET password_hash'))).toBe(false);
  await expect(service.changePassword('E1', { current_password: 'old-password', new_password: 'new-password', confirm_password: 'new-password', verification_token: verified.verification_token })).resolves.toMatchObject({ success: true });
  expect(client.query.mock.calls.some(([sql]) => sql.includes('SET used = TRUE'))).toBe(true);
  expect(client.query.mock.calls.some(([sql]) => sql.includes("status = 'Expired'"))).toBe(true);
  expect(client.query.mock.calls.some(([sql]) => sql === 'COMMIT')).toBe(true);
});

test('password changes reject raw email codes and mismatched confirmations', async () => {
  const { service, deps } = fixture();
  await expect(service.changePassword('E1', { current_password: 'old-password', new_password: 'new-password', code: '123456' })).rejects.toMatchObject({ status: 400 });
  await expect(service.changePassword('E1', { current_password: 'old-password', new_password: 'new-password', confirm_password: 'different-password', verification_token: 'a'.repeat(64) })).rejects.toMatchObject({ status: 400 });
  expect(deps.hashPassword).not.toHaveBeenCalled();
});

test.each([
  { attempts: 0, used: false, valid_time: true, code: '000000' },
  { attempts: 5, used: false, valid_time: true, code: '123456' },
  { attempts: 0, used: false, valid_time: false, code: '123456' },
  { attempts: 0, used: true, valid_time: true, code: '123456' },
])('email verification rejects wrong, exhausted, expired and used codes: %j', async state => {
  const { pool, client, service, deps } = fixture();
  pool.query.mockResolvedValue({ rows: [{ password_hash: 'old-hash' }] });
  client.query.mockImplementation(sql => Promise.resolve({ rows: sql.includes('SELECT c.code_hash')
    ? [{ code_hash: hash('change', '123456'), session_version: 1, current_version: 1, ...state }] : [] }));
  await expect(service.verifyChangeCode('E1', { current_password: 'old-password', code: state.code })).rejects.toMatchObject({ status: 400 });
  expect(deps.hashPassword).not.toHaveBeenCalled();
  if (state.code === '000000') expect(client.query.mock.calls.some(([sql]) => sql.includes('attempts = attempts + 1'))).toBe(true);
});

test.each([
  { code_hash: hash('change', '654321'), used: false, valid_time: true },
  { code_hash: hash('change', '123456'), used: true, valid_time: true },
  { code_hash: hash('change', '123456'), used: false, valid_time: false },
])('a verification proof is rejected after resend, use or expiry: %j', async state => {
  const { pool, client, service, deps } = fixture();
  pool.query.mockResolvedValue({ rows: [{ password_hash: 'old-hash' }] });
  client.query.mockImplementation(sql => Promise.resolve({ rows: sql.includes('SELECT c.code_hash')
    ? [{ attempts: 0, session_version: 1, current_version: 1, ...state }] : [] }));
  await expect(service.changePassword('E1', { current_password: 'old-password', new_password: 'new-password', confirm_password: 'new-password', verification_token: hash('change-verified', hash('change', '123456')) })).rejects.toMatchObject({ status: 400 });
  expect(deps.hashPassword).not.toHaveBeenCalled();
});

test.each([
  { code_hash: hash('reset', '123456'), attempts: 5, valid_time: true },
  { code_hash: hash('reset', '123456'), attempts: 0, valid_time: false },
  null,
])('expired, exhausted and already-consumed reset requests cannot change a password', async row => {
  const { client, deps, service } = fixture();
  client.query.mockImplementation(sql => Promise.resolve({ rows: sql.includes('SELECT r.id') && row ? [row] : [] }));
  await expect(service.resetPassword({ emp_id: 'E1', code: '123456', new_password: 'a-new-password' })).rejects.toMatchObject({ status: 401 });
  expect(deps.hashPassword).not.toHaveBeenCalled();
  expect(client.query.mock.calls.some(([sql]) => sql.includes('UPDATE users SET password_hash'))).toBe(false);
});

test('rolls back if password hashing is unavailable during a valid reset', async () => {
  const { client, deps, service } = fixture();
  client.query.mockImplementation(sql => Promise.resolve({ rows: sql.includes('SELECT r.id') ? [{ id: 1, code_hash: hash('reset', '123456'), attempts: 0, valid_time: true }] : [] }));
  deps.hashPassword.mockRejectedValue(Object.assign(new Error('busy'), { status: 503 }));
  await expect(service.resetPassword({ emp_id: 'E1', code: '123456', new_password: 'a-new-password' })).rejects.toMatchObject({ status: 503 });
  expect(client.query.mock.calls.some(([sql]) => sql === 'ROLLBACK')).toBe(true);
});

test('does not send change verification when the current password is wrong', async () => {
  const { pool, deps, service } = fixture();
  pool.query.mockResolvedValue({ rows: [{ password_hash: 'hash', email_verified: true }] });
  deps.comparePassword.mockResolvedValue(false);
  await expect(service.sendChangeCode('E1', { current_password: 'wrong-password' })).rejects.toMatchObject({ status: 400 });
  expect(deps.sendCode).not.toHaveBeenCalled();
});

test('stores a cost-12 bcrypt hash for an approved reset without storing plaintext', async () => {
  const { client, deps, service } = fixture();
  deps.hashPassword.mockImplementation(bcrypt.hash);
  client.query.mockImplementation(sql => Promise.resolve({ rows: sql.includes('SELECT r.id') ? [{ id: 1, code_hash: hash('reset', '123456'), attempts: 0, valid_time: true }] : [] }));
  const password = 'Synthetic-New-Password!42';
  await service.resetPassword({ emp_id: 'E1', code: '123456', new_password: password });
  const update = client.query.mock.calls.find(([sql]) => sql.includes('UPDATE users SET password_hash'));
  expect(bcrypt.getRounds(update[1][1])).toBe(12);
  expect(await bcrypt.compare(password, update[1][1])).toBe(true);
  expect(JSON.stringify(client.query.mock.calls)).not.toContain(password);
});
