const { createAuthService } = require('./auth-service');

function fixture() {
  const pool = { query: jest.fn().mockResolvedValue({ rows: [] }) };
  const deps = {
    comparePassword: jest.fn().mockResolvedValue(true),
    fetchUserProfile: jest.fn().mockResolvedValue({ emp_id: 'E1', email_verified: true }),
    signSessionToken: jest.fn().mockReturnValue('session'),
    signMfaChallengeToken: jest.fn().mockReturnValue('challenge'),
  };
  return { pool, deps, service: createAuthService(pool, deps) };
}
const user = { emp_id: 'E1', password_hash: 'hash', role: 'Regular Employee', is_active: true,
  status: 'Active', email: 'e@example.test', session_version: 3, must_change_password: false };

test('existing shared-default accounts are marked before a session is issued', async () => {
  const { pool, deps, service } = fixture();
  pool.query.mockResolvedValueOnce({ rows: [user] }).mockResolvedValueOnce({ rows: [{ emp_id: 'E1' }] });
  await service.login({ emp_id: 'E1', password: 'pcgg1234' });
  expect(pool.query.mock.calls[1][0]).toContain('must_change_password = TRUE');
  expect(deps.signSessionToken).toHaveBeenCalledWith('E1', 'Regular Employee', 3);
});

test('rejects login if the default password changed concurrently', async () => {
  const { pool, deps, service } = fixture();
  pool.query.mockResolvedValueOnce({ rows: [user] });
  await expect(service.login({ emp_id: 'E1', password: 'pcgg1234' })).rejects.toMatchObject({ status: 401 });
  expect(deps.signSessionToken).not.toHaveBeenCalled();
});

test('binds MFA challenges to the password session version', async () => {
  const { pool, deps, service } = fixture();
  pool.query.mockResolvedValueOnce({ rows: [{ ...user, mfa_enabled: true, mfa_secret: 'secret' }] });
  await expect(service.login({ emp_id: 'E1', password: 'not-default' })).resolves.toMatchObject({ mfaRequired: true });
  expect(deps.signMfaChallengeToken).toHaveBeenCalledWith('E1', 3);
  expect(deps.signSessionToken).not.toHaveBeenCalled();
});

test('rejects invalid credentials and inactive accounts', async () => {
  const { pool, deps, service } = fixture();
  pool.query.mockResolvedValueOnce({ rows: [{ ...user, is_active: false }] }).mockResolvedValueOnce({ rows: [user] });
  await expect(service.login({ emp_id: 'E1', password: 'p' })).rejects.toMatchObject({ status: 401 });
  deps.comparePassword.mockResolvedValueOnce(false);
  const log = jest.spyOn(console, 'warn').mockImplementation(() => {});
  await expect(service.login({ emp_id: 'E1', password: 'p' })).rejects.toMatchObject({ status: 401 });
  log.mockRestore();
});
