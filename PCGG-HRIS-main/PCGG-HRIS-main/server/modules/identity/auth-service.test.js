const { createAuthService, RESET_REQUEST_RESPONSE } = require('./auth-service');
const bcrypt = require('bcrypt');

function build(overrides = {}) {
  const pool = { query: jest.fn() };
  const deps = {
    comparePassword: jest.fn(),
    hashPassword: jest.fn().mockResolvedValue('new-hash'),
    jwt: { sign: jest.fn().mockReturnValue('reset-jwt'), verify: jest.fn() },
    jwtSecret: 'secret',
    fetchUserProfile: jest.fn(),
    signSessionToken: jest.fn().mockReturnValue('session-token'),
    signMfaChallengeToken: jest.fn().mockReturnValue('mfa-token'),
    sendPasswordResetEmail: jest.fn().mockResolvedValue(),
    ...overrides,
  };
  return { pool, deps, service: createAuthService(pool, deps) };
}

const activeUser = {
  emp_id: 'E1', password_hash: 'hash', role: 'Regular Employee', is_active: true,
  status: 'Active', mfa_enabled: false, mfa_secret: null, email: 'e1@example.test',
};

test('login verifies an actual bcrypt hash and does not return the password or hash', async () => {
  const password = 'Synthetic-Login-Only!42';
  const passwordHash = await bcrypt.hash(password, 12);
  const { service, pool, deps } = build({ comparePassword: bcrypt.compare });
  pool.query.mockResolvedValue({ rows: [{ ...activeUser, password_hash: passwordHash }] });
  deps.fetchUserProfile.mockResolvedValue({ emp_id: 'E1', email_verified: true });
  const result = await service.login({ emp_id: 'E1', password });
  expect(result.token).toBe('session-token');
  expect(JSON.stringify(result)).not.toContain(password);
  expect(JSON.stringify(result)).not.toContain(passwordHash);
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    await expect(service.login({ emp_id: 'E1', password: 'wrong-password' })).rejects.toMatchObject({ status: 401 });
  } finally { warn.mockRestore(); }
});

test.each(['reset', 'change'])('%s password stores a real cost-12 bcrypt hash', async flow => {
  const password = 'Synthetic-New-Password!42';
  const oldPassword = 'Synthetic-Old-Password!42';
  const oldHash = await bcrypt.hash(oldPassword, 12);
  const { service, pool, deps } = build({ comparePassword: bcrypt.compare, hashPassword: bcrypt.hash });
  pool.query.mockResolvedValue({ rows: [{ emp_id: 'E1', password_hash: oldHash }] });
  if (flow === 'reset') {
    deps.jwt.verify.mockReturnValue({ emp_id: 'E1', purpose: 'password_reset' });
    await service.resetPassword({ token: 'test-reset-token', new_password: password });
  } else {
    await service.changePassword('E1', { current_password: oldPassword, new_password: password });
  }
  const update = pool.query.mock.calls.find(([sql]) => sql.startsWith('UPDATE users SET password_hash'));
  const hash = update[1][0];
  expect(bcrypt.getRounds(hash)).toBe(12);
  expect(await bcrypt.compare(password, hash)).toBe(true);
  expect(await bcrypt.compare(oldPassword, hash)).toBe(false);
  expect(JSON.stringify(pool.query.mock.calls)).not.toContain(password);
});

describe('login', () => {
  let warn;
  beforeEach(() => { warn = jest.spyOn(console, 'warn').mockImplementation(() => {}); });
  afterEach(() => warn.mockRestore());

  test('requires emp_id and password', async () => {
    const { service, pool } = build();
    await expect(service.login({ emp_id: 'E1' })).rejects.toMatchObject({ status: 400, message: 'Employee ID and password are required.' });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('rejects an unknown employee with the generic credentials error', async () => {
    const { service, pool } = build();
    pool.query.mockResolvedValueOnce({ rows: [] });
    await expect(service.login({ emp_id: 'X', password: 'p' })).rejects.toMatchObject({ status: 401, message: 'Invalid Employee ID or password.' });
    expect(pool.query.mock.calls[0][1]).toEqual(['X']);
  });

  test('rejects inactive accounts before checking the password', async () => {
    const { service, pool, deps } = build();
    pool.query.mockResolvedValueOnce({ rows: [{ ...activeUser, is_active: false }] });
    await expect(service.login({ emp_id: 'E1', password: 'p' })).rejects.toMatchObject({ status: 401, message: 'Account is inactive. Contact HR.' });
    expect(deps.comparePassword).not.toHaveBeenCalled();
  });

  test('rejects employees whose status is Inactive', async () => {
    const { service, pool } = build();
    pool.query.mockResolvedValueOnce({ rows: [{ ...activeUser, status: 'Inactive' }] });
    await expect(service.login({ emp_id: 'E1', password: 'p' })).rejects.toMatchObject({ status: 401 });
  });

  test('rejects a wrong password', async () => {
    const { service, pool, deps } = build();
    pool.query.mockResolvedValueOnce({ rows: [activeUser] });
    deps.comparePassword.mockResolvedValue(false);
    await expect(service.login({ emp_id: 'E1', password: 'bad' })).rejects.toMatchObject({ status: 401, message: 'Invalid Employee ID or password.' });
    expect(deps.signSessionToken).not.toHaveBeenCalled();
  });

  test('returns an MFA challenge without issuing a session token', async () => {
    const { service, pool, deps } = build();
    pool.query.mockResolvedValueOnce({ rows: [{ ...activeUser, mfa_enabled: true, mfa_secret: 'S' }] });
    deps.comparePassword.mockResolvedValue(true);

    await expect(service.login({ emp_id: 'E1', password: 'p' })).resolves.toEqual({
      success: true, mfaRequired: true, mfaToken: 'mfa-token', email: 'e1@example.test',
    });
    expect(deps.signSessionToken).not.toHaveBeenCalled();
    expect(pool.query).toHaveBeenCalledTimes(1);
  });

  test('issues a session, updates last_login and audits a successful login', async () => {
    const { service, pool, deps } = build();
    pool.query
      .mockResolvedValueOnce({ rows: [activeUser] })
      .mockResolvedValue({ rows: [] });
    deps.comparePassword.mockResolvedValue(true);
    deps.fetchUserProfile.mockResolvedValue({ emp_id: 'E1', email_verified: false });

    const result = await service.login(
      { emp_id: 'E1', password: 'p' },
      { ip: '1.2.3.4', userAgent: 'jest' }
    );

    expect(result).toEqual({
      success: true, token: 'session-token', user: { emp_id: 'E1', email_verified: false }, emailVerificationRequired: true,
    });
    expect(deps.signSessionToken).toHaveBeenCalledWith('E1', 'Regular Employee');
    expect(pool.query.mock.calls[1][0]).toBe('UPDATE users SET last_login = NOW() WHERE emp_id = $1');
    expect(pool.query.mock.calls[2][1]).toEqual([
      'E1', 'USER_LOGIN', 'user', 'E1',
      JSON.stringify({ ip_address: '1.2.3.4', user_agent: 'jest', mfa: false }),
      'E1',
    ]);
  });

  test('a failing audit insert does not fail the login', async () => {
    const err = jest.spyOn(console, 'error').mockImplementation(() => {});
    const { service, pool, deps } = build();
    pool.query
      .mockResolvedValueOnce({ rows: [activeUser] })
      .mockResolvedValueOnce({ rows: [] })
      .mockRejectedValueOnce(new Error('audit down'));
    deps.comparePassword.mockResolvedValue(true);
    deps.fetchUserProfile.mockResolvedValue({ emp_id: 'E1', email_verified: true });

    const result = await service.login({ emp_id: 'E1', password: 'p' });
    expect(result.emailVerificationRequired).toBe(false);
    err.mockRestore();
  });
});

describe('getProfile', () => {
  test('returns the profile or 404', async () => {
    const { service, deps } = build();
    deps.fetchUserProfile.mockResolvedValueOnce({ emp_id: 'E1' }).mockResolvedValueOnce(null);
    await expect(service.getProfile('E1')).resolves.toEqual({ emp_id: 'E1' });
    await expect(service.getProfile('E2')).rejects.toMatchObject({ status: 404, message: 'User not found.' });
  });
});

describe('requestPasswordReset', () => {
  test('requires both fields', async () => {
    const { service } = build();
    await expect(service.requestPasswordReset({ emp_id: 'E1' })).rejects.toMatchObject({ status: 400 });
  });

  test('responds identically for unknown or inactive accounts and sends nothing', async () => {
    const { service, pool, deps } = build();
    pool.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ emp_id: 'E1', is_active: false }] });

    await expect(service.requestPasswordReset({ emp_id: 'E1', email: 'a@b.test' })).resolves.toEqual(RESET_REQUEST_RESPONSE);
    await expect(service.requestPasswordReset({ emp_id: 'E1', email: 'a@b.test' })).resolves.toEqual(RESET_REQUEST_RESPONSE);
    expect(deps.jwt.sign).not.toHaveBeenCalled();
    expect(deps.sendPasswordResetEmail).not.toHaveBeenCalled();
  });

  test('stores a 1h token and emails it for an active account', async () => {
    const { service, pool, deps } = build();
    pool.query
      .mockResolvedValueOnce({ rows: [{ emp_id: 'E1', first_name: 'Ada', email: 'a@b.test', is_active: true }] })
      .mockResolvedValueOnce({ rows: [] });

    await expect(service.requestPasswordReset({ emp_id: 'E1', email: 'A@B.test' })).resolves.toEqual(RESET_REQUEST_RESPONSE);

    expect(deps.jwt.sign).toHaveBeenCalledWith({ emp_id: 'E1', purpose: 'password_reset' }, 'secret', { algorithm: 'HS256', expiresIn: '1h' });
    expect(pool.query.mock.calls[1][1]).toEqual(['E1', 'reset-jwt']);
    expect(deps.sendPasswordResetEmail).toHaveBeenCalledWith('a@b.test', 'Ada', 'reset-jwt');
  });

  test('email failures are swallowed so the response stays generic', async () => {
    const err = jest.spyOn(console, 'error').mockImplementation(() => {});
    const { service, pool, deps } = build();
    pool.query
      .mockResolvedValueOnce({ rows: [{ emp_id: 'E1', first_name: 'Ada', email: 'a@b.test', is_active: true }] })
      .mockResolvedValueOnce({ rows: [] });
    deps.sendPasswordResetEmail.mockRejectedValue(new Error('smtp'));

    await expect(service.requestPasswordReset({ emp_id: 'E1', email: 'a@b.test' })).resolves.toEqual(RESET_REQUEST_RESPONSE);
    err.mockRestore();
  });
});

describe('resetPassword', () => {
  test('validates required fields and length', async () => {
    const { service } = build();
    await expect(service.resetPassword({ token: 't' })).rejects.toMatchObject({ status: 400, message: 'Token and new password are required.' });
    await expect(service.resetPassword({ token: 't', new_password: 'short' })).rejects.toMatchObject({ status: 400, message: 'Password must be at least 8 characters long.' });
  });

  test('rejects an invalid JWT and a wrong-purpose token', async () => {
    const { service, deps } = build();
    deps.jwt.verify.mockImplementationOnce(() => { throw new Error('bad'); });
    await expect(service.resetPassword({ token: 't', new_password: 'long-enough' })).rejects.toMatchObject({ status: 401, message: 'Invalid or expired reset token.' });

    deps.jwt.verify.mockReturnValueOnce({ emp_id: 'E1', purpose: 'email_verify' });
    await expect(service.resetPassword({ token: 't', new_password: 'long-enough' })).rejects.toMatchObject({ status: 401, message: 'Invalid token purpose.' });
  });

  test('rejects tokens that are used, expired or unknown without writing', async () => {
    const { service, pool, deps } = build();
    deps.jwt.verify.mockReturnValue({ emp_id: 'E1', purpose: 'password_reset' });
    pool.query.mockResolvedValueOnce({ rows: [] });
    await expect(service.resetPassword({ token: 't', new_password: 'long-enough' })).rejects.toMatchObject({ status: 401, message: 'Invalid, expired, or already used reset token.' });
    expect(pool.query).toHaveBeenCalledTimes(1);
    expect(deps.hashPassword).not.toHaveBeenCalled();
  });

  test('updates the password and marks the token used', async () => {
    const { service, pool, deps } = build();
    deps.jwt.verify.mockReturnValue({ emp_id: 'E1', purpose: 'password_reset' });
    pool.query.mockResolvedValueOnce({ rows: [{}] }).mockResolvedValue({ rows: [] });

    const result = await service.resetPassword({ token: 't', new_password: 'long-enough' });

    expect(result.success).toBe(true);
    expect(deps.hashPassword).toHaveBeenCalledWith('long-enough', 12);
    expect(pool.query.mock.calls[1]).toEqual(['UPDATE users SET password_hash = $1 WHERE emp_id = $2', ['new-hash', 'E1']]);
    expect(pool.query.mock.calls[2]).toEqual(['UPDATE password_reset_tokens SET used = TRUE WHERE emp_id = $1 AND token = $2', ['E1', 't']]);
  });
});

describe('changePassword', () => {
  test('applies the validation rules in order', async () => {
    const { service } = build();
    await expect(service.changePassword('E1', { current_password: 'a' })).rejects.toMatchObject({ status: 400, message: 'Current password and new password are required.' });
    await expect(service.changePassword('E1', { current_password: 'a', new_password: 'short' })).rejects.toMatchObject({ message: 'New password must be at least 8 characters long.' });
    await expect(service.changePassword('E1', { current_password: 'a', new_password: 'x'.repeat(129) })).rejects.toMatchObject({ message: 'New password must not exceed 128 characters.' });
    await expect(service.changePassword('E1', { current_password: 'same-password', new_password: 'same-password' })).rejects.toMatchObject({ message: 'New password must be different from your current password.' });
  });

  test('404 when user is missing, 401 when current password is wrong', async () => {
    const { service, pool, deps } = build();
    pool.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ password_hash: 'h' }] });
    await expect(service.changePassword('E1', { current_password: 'old-pass', new_password: 'new-password' })).rejects.toMatchObject({ status: 404 });
    deps.comparePassword.mockResolvedValue(false);
    await expect(service.changePassword('E1', { current_password: 'old-pass', new_password: 'new-password' })).rejects.toMatchObject({ status: 401, message: 'Current password is incorrect.' });
    expect(deps.hashPassword).not.toHaveBeenCalled();
  });

  test('saves the new hash and audits the change', async () => {
    const { service, pool, deps } = build();
    pool.query.mockResolvedValueOnce({ rows: [{ password_hash: 'h' }] }).mockResolvedValue({ rows: [] });
    deps.comparePassword.mockResolvedValue(true);

    await expect(service.changePassword('E1', { current_password: 'old-pass', new_password: 'new-password' })).resolves.toEqual({ success: true, message: 'Password changed successfully.' });
    expect(pool.query.mock.calls[1]).toEqual(['UPDATE users SET password_hash = $1 WHERE emp_id = $2', ['new-hash', 'E1']]);
    expect(pool.query.mock.calls[2][1]).toEqual(['E1', JSON.stringify({ method: 'self_service' })]);
  });

  test('an audit failure is non-fatal', async () => {
    const { service, pool, deps } = build();
    pool.query
      .mockResolvedValueOnce({ rows: [{ password_hash: 'h' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockRejectedValueOnce(new Error('audit'));
    deps.comparePassword.mockResolvedValue(true);
    await expect(service.changePassword('E1', { current_password: 'old-pass', new_password: 'new-password' })).resolves.toMatchObject({ success: true });
  });
});
