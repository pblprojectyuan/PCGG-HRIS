const { createIdentityMfaService } = require('./identity-mfa-service');

function build() {
  const client = { query: jest.fn(), release: jest.fn() };
  const pool = { query: jest.fn(), connect: jest.fn().mockResolvedValue(client) };
  const deps = {
    comparePassword: jest.fn(),
    jwt: { verify: jest.fn() },
    jwtSecret: 'secret',
    verifyTotp: jest.fn(),
    generateSecret: jest.fn().mockReturnValue({ base32: 'BASE32', otpauth_url: 'otpauth://x', issuer: 'PCGG' }),
    qrDataUrl: jest.fn().mockResolvedValue('data:image/png;base64,AAA'),
    fetchUserProfile: jest.fn(),
    signSessionToken: jest.fn().mockReturnValue('session-token'),
    issueEmailVerification: jest.fn().mockResolvedValue('tok'),
  };
  return { pool, client, deps, service: createIdentityMfaService(pool, deps) };
}

describe('verifyMfaLogin', () => {
  let warn;
  beforeEach(() => { warn = jest.spyOn(console, 'warn').mockImplementation(() => {}); });
  afterEach(() => warn.mockRestore());

  test('requires token and code', async () => {
    const { service } = build();
    await expect(service.verifyMfaLogin({ mfaToken: 't' })).rejects.toMatchObject({ status: 400, message: 'MFA token and code are required.' });
  });

  test('rejects expired tokens and tokens with the wrong purpose', async () => {
    const { service, deps } = build();
    deps.jwt.verify.mockImplementationOnce(() => { throw new Error('expired'); });
    await expect(service.verifyMfaLogin({ mfaToken: 't', code: '1' })).rejects.toMatchObject({ status: 401, message: 'MFA session expired. Please log in again.' });

    deps.jwt.verify.mockReturnValueOnce({ emp_id: 'E1', purpose: 'password_reset' });
    await expect(service.verifyMfaLogin({ mfaToken: 't', code: '1' })).rejects.toMatchObject({ status: 401, message: 'Invalid MFA session.' });
  });

  test('rejects when MFA is not enabled or the user is missing', async () => {
    const { service, pool, deps } = build();
    deps.jwt.verify.mockReturnValue({ emp_id: 'E1', purpose: 'mfa_challenge' });
    pool.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ mfa_enabled: false }] });
    await expect(service.verifyMfaLogin({ mfaToken: 't', code: '1' })).rejects.toMatchObject({ status: 401, message: 'MFA is not enabled for this account.' });
    await expect(service.verifyMfaLogin({ mfaToken: 't', code: '1' })).rejects.toMatchObject({ status: 401 });
  });

  test('rejects an invalid TOTP code without issuing a session', async () => {
    const { service, pool, deps } = build();
    deps.jwt.verify.mockReturnValue({ emp_id: 'E1', purpose: 'mfa_challenge', session_version: 0 });
    pool.query.mockResolvedValueOnce({ rows: [{ mfa_secret: 'S', mfa_enabled: true, is_active: true, session_version: 0 }] });
    deps.verifyTotp.mockReturnValue(false);
    await expect(service.verifyMfaLogin({ mfaToken: 't', code: '123456' })).rejects.toMatchObject({ status: 401, message: 'Invalid authenticator code.' });
    expect(deps.signSessionToken).not.toHaveBeenCalled();
    expect(deps.verifyTotp).toHaveBeenCalledWith('S', '123456');
  });

  test('404 when the profile vanished', async () => {
    const { service, pool, deps } = build();
    deps.jwt.verify.mockReturnValue({ emp_id: 'E1', purpose: 'mfa_challenge', session_version: 0 });
    pool.query.mockResolvedValueOnce({ rows: [{ mfa_secret: 'S', mfa_enabled: true, is_active: true, session_version: 0 }] });
    deps.verifyTotp.mockReturnValue(true);
    deps.fetchUserProfile.mockResolvedValue(null);
    await expect(service.verifyMfaLogin({ mfaToken: 't', code: '1' })).rejects.toMatchObject({ status: 404, message: 'User not found.' });
  });

  test('completes login: session token, last_login update and verification flag', async () => {
    const { service, pool, deps } = build();
    deps.jwt.verify.mockReturnValue({ emp_id: 'E1', purpose: 'mfa_challenge', session_version: 0 });
    pool.query.mockResolvedValueOnce({ rows: [{ mfa_secret: 'S', mfa_enabled: true, is_active: true, session_version: 0 }] }).mockResolvedValueOnce({ rows: [] });
    deps.verifyTotp.mockReturnValue(true);
    deps.fetchUserProfile.mockResolvedValue({ emp_id: 'E1', role: 'HR Administrator', email_verified: true });

    const result = await service.verifyMfaLogin({ mfaToken: 't', code: '1' }, { ip: '1.1.1.1' });

    expect(result).toEqual({
      success: true, token: 'session-token',
      user: { emp_id: 'E1', role: 'HR Administrator', email_verified: true },
      emailVerificationRequired: false,
    });
    expect(deps.signSessionToken).toHaveBeenCalledWith('E1', 'HR Administrator', 0);
    expect(pool.query.mock.calls[1]).toEqual(['UPDATE users SET last_login = NOW() WHERE emp_id = $1', ['E1']]);
  });
});

describe('verifyEmail', () => {
  test('validates token presence, JWT, and purpose', async () => {
    const { service, deps } = build();
    await expect(service.verifyEmail({})).rejects.toMatchObject({ status: 400 });
    deps.jwt.verify.mockImplementationOnce(() => { throw new Error('x'); });
    await expect(service.verifyEmail({ token: 't' })).rejects.toMatchObject({ status: 401, message: 'Invalid or expired verification token.' });
    deps.jwt.verify.mockReturnValueOnce({ emp_id: 'E1', purpose: 'mfa_challenge' });
    await expect(service.verifyEmail({ token: 't' })).rejects.toMatchObject({ status: 401, message: 'Invalid token purpose.' });
  });

  test.each([
    { email: 'new@example.test', version: 1, tokenRows: [{}] },
    { email: 'old@example.test', version: 2, tokenRows: [{}] },
    { email: 'old@example.test', version: 1, tokenRows: [] },
  ])('rejects stale address, session, or token without updating users', async ({ email, version, tokenRows }) => {
    const { service, client, deps } = build();
    deps.jwt.verify.mockReturnValue({ emp_id: 'E1', purpose: 'email_verify', email: 'old@example.test', session_version: 1 });
    client.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ email }] })
      .mockResolvedValueOnce({ rows: [{ session_version: version }] }).mockResolvedValueOnce({ rows: tokenRows })
      .mockResolvedValue({ rows: [] });
    await expect(service.verifyEmail({ token: 't' })).rejects.toMatchObject({ status: 401, message: 'Invalid, expired, or already used token.' });
    expect(client.query.mock.calls.some(([sql]) => sql.startsWith('UPDATE users'))).toBe(false);
    expect(client.query.mock.calls.some(([sql]) => sql === 'ROLLBACK')).toBe(true);
  });

  test('marks the user verified and the token used', async () => {
    const { service, client, deps } = build();
    deps.jwt.verify.mockReturnValue({ emp_id: 'E1', purpose: 'email_verify', email: 'a@b.test', session_version: 1 });
    client.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ email: 'a@b.test' }] })
      .mockResolvedValueOnce({ rows: [{ session_version: 1 }] }).mockResolvedValueOnce({ rows: [{}] })
      .mockResolvedValue({ rows: [] });
    await expect(service.verifyEmail({ token: 't' })).resolves.toEqual({ success: true, message: 'Email verified successfully.' });
    expect(client.query).toHaveBeenCalledWith('UPDATE users SET email_verified = TRUE WHERE emp_id = $1', ['E1']);
    expect(client.query).toHaveBeenCalledWith('UPDATE email_verification_tokens SET used = TRUE WHERE emp_id = $1', ['E1']);
    expect(client.query).toHaveBeenCalledWith('COMMIT');
  });

  test('rejects legacy tokens without an email binding', async () => {
    const { service, pool, deps } = build();
    deps.jwt.verify.mockReturnValue({ emp_id: 'E1', purpose: 'email_verify' });
    await expect(service.verifyEmail({ token: 't' })).rejects.toMatchObject({ status: 401 });
    expect(pool.connect).not.toHaveBeenCalled();
  });
});

describe('resendVerification', () => {
  test('404, already verified, and send paths', async () => {
    const { service, pool, deps } = build();
    pool.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ email_verified: true }] })
      .mockResolvedValueOnce({ rows: [{ email: 'a@b.test', first_name: 'Ada', email_verified: false }] });

    await expect(service.resendVerification('E1')).rejects.toMatchObject({ status: 404 });
    await expect(service.resendVerification('E1')).resolves.toEqual({ success: true, message: 'Email is already verified.' });
    expect(deps.issueEmailVerification).not.toHaveBeenCalled();
    await expect(service.resendVerification('E1')).resolves.toEqual({ success: true, message: 'Verification email sent.' });
    expect(deps.issueEmailVerification).toHaveBeenCalledWith('E1', 'a@b.test', 'Ada');
  });
});

describe('MFA enrolment', () => {
  test('startSetup stores a pending secret and clears the active one', async () => {
    const { service, pool } = build();
    pool.query.mockResolvedValue({ rows: [] });
    await expect(service.startSetup('E1')).resolves.toEqual({
      qrDataUrl: 'data:image/png;base64,AAA', manualEntryKey: 'BASE32', issuer: 'PCGG',
    });
    expect(pool.query.mock.calls[0][1]).toEqual(['E1', 'BASE32']);
    expect(pool.query.mock.calls[0][0]).toContain('mfa_secret = NULL, mfa_enabled = FALSE');
  });

  test('enable requires a code, a pending secret, and a valid TOTP', async () => {
    const { service, pool, deps } = build();
    await expect(service.enable('E1', {})).rejects.toMatchObject({ status: 400, message: 'Authenticator code is required.' });

    pool.query.mockResolvedValueOnce({ rows: [{}] });
    await expect(service.enable('E1', { code: '1' })).rejects.toMatchObject({ status: 400, message: 'Start MFA setup first.' });

    pool.query.mockResolvedValueOnce({ rows: [{ mfa_pending_secret: 'P' }] });
    deps.verifyTotp.mockReturnValueOnce(false);
    await expect(service.enable('E1', { code: '1' })).rejects.toMatchObject({ status: 401 });
    expect(pool.query).toHaveBeenCalledTimes(2);
  });

  test('enable promotes the pending secret', async () => {
    const { service, pool, deps } = build();
    pool.query.mockResolvedValueOnce({ rows: [{ mfa_pending_secret: 'P' }] }).mockResolvedValueOnce({ rows: [] });
    deps.verifyTotp.mockReturnValue(true);
    await expect(service.enable('E1', { code: '123456' })).resolves.toEqual({ success: true, message: 'Authenticator app enabled.' });
    expect(deps.verifyTotp).toHaveBeenCalledWith('P', '123456');
    expect(pool.query.mock.calls[1][0]).toContain('mfa_secret = mfa_pending_secret');
  });

  test('disable requires password + code, enabled MFA, valid password and code', async () => {
    const { service, pool, deps } = build();
    await expect(service.disable('E1', { password: 'p' })).rejects.toMatchObject({ status: 400 });

    pool.query.mockResolvedValueOnce({ rows: [{ mfa_enabled: false }] });
    await expect(service.disable('E1', { password: 'p', code: '1' })).rejects.toMatchObject({ status: 400, message: 'MFA is not enabled.' });

    pool.query.mockResolvedValue({ rows: [{ password_hash: 'h', mfa_secret: 'S', mfa_enabled: true }] });
    deps.comparePassword.mockResolvedValueOnce(false);
    await expect(service.disable('E1', { password: 'p', code: '1' })).rejects.toMatchObject({ status: 401, message: 'Incorrect password.' });

    deps.comparePassword.mockResolvedValueOnce(true);
    deps.verifyTotp.mockReturnValueOnce(false);
    await expect(service.disable('E1', { password: 'p', code: '1' })).rejects.toMatchObject({ status: 401, message: 'Invalid authenticator code.' });
    expect(pool.query.mock.calls.every(c => !/SET mfa_enabled = FALSE/.test(c[0]))).toBe(true);
  });

  test('disable clears every MFA secret', async () => {
    const { service, pool, deps } = build();
    pool.query.mockResolvedValueOnce({ rows: [{ password_hash: 'h', mfa_secret: 'S', mfa_enabled: true }] }).mockResolvedValueOnce({ rows: [] });
    deps.comparePassword.mockResolvedValue(true);
    deps.verifyTotp.mockReturnValue(true);
    await expect(service.disable('E1', { password: 'p', code: '1' })).resolves.toEqual({ success: true, message: 'Authenticator app disabled.' });
    expect(pool.query.mock.calls[1][0]).toContain('mfa_enabled = FALSE, mfa_secret = NULL, mfa_pending_secret = NULL');
  });
});

describe('getStatus', () => {
  test('returns the status row or 404', async () => {
    const { service, pool } = build();
    pool.query
      .mockResolvedValueOnce({ rows: [{ email_verified: true, mfa_enabled: false, mfa_setup_pending: true }] })
      .mockResolvedValueOnce({ rows: [] });
    await expect(service.getStatus('E1')).resolves.toEqual({ email_verified: true, mfa_enabled: false, mfa_setup_pending: true });
    await expect(service.getStatus('E2')).rejects.toMatchObject({ status: 404 });
  });
});
