const { createEmailActionsService } = require('./email-actions-service');

function build() {
  const client = { query: jest.fn(), release: jest.fn() };
  const pool = { query: jest.fn(), connect: jest.fn().mockResolvedValue(client) };
  const deps = { jwt: { verify: jest.fn() }, jwtSecret: 'test-secret', issueEmailVerification: jest.fn() };
  return { pool, client, deps, service: createEmailActionsService(pool, deps) };
}

test('verification rejects missing, expired, wrong-purpose and unbound tokens', async () => {
  const { service, deps, pool } = build();
  await expect(service.verifyEmail({})).rejects.toMatchObject({ status: 400 });
  deps.jwt.verify.mockImplementationOnce(() => { throw new Error('expired'); });
  await expect(service.verifyEmail({ token: 't' })).rejects.toMatchObject({ status: 401 });
  deps.jwt.verify.mockReturnValueOnce({ purpose: 'password_reset' });
  await expect(service.verifyEmail({ token: 't' })).rejects.toMatchObject({ status: 401 });
  deps.jwt.verify.mockReturnValueOnce({ purpose: 'email_verify' });
  await expect(service.verifyEmail({ token: 't' })).rejects.toMatchObject({ status: 401 });
  expect(pool.connect).not.toHaveBeenCalled();
});

test.each([
  { email: 'new@example.test', version: 1, tokens: [{}] },
  { email: 'old@example.test', version: 2, tokens: [{}] },
  { email: 'old@example.test', version: 1, tokens: [] },
])('verification rejects stale address, session, and token', async ({ email, version, tokens }) => {
  const { service, deps, client } = build();
  deps.jwt.verify.mockReturnValue({ emp_id: 'E1', purpose: 'email_verify', email: 'old@example.test', session_version: 1 });
  client.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ email }] })
    .mockResolvedValueOnce({ rows: [{ session_version: version }] }).mockResolvedValueOnce({ rows: tokens })
    .mockResolvedValue({ rows: [] });
  await expect(service.verifyEmail({ token: 't' })).rejects.toMatchObject({ status: 401 });
  expect(client.query).toHaveBeenCalledWith('ROLLBACK');
  expect(client.query.mock.calls.some(([sql]) => sql.startsWith('UPDATE users'))).toBe(false);
  expect(client.release).toHaveBeenCalled();
});

test('valid verification consumes its token and commits', async () => {
  const { service, deps, client } = build();
  deps.jwt.verify.mockReturnValue({ emp_id: 'E1', purpose: 'email_verify', email: 'a@example.test', session_version: 1 });
  client.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ email: 'a@example.test' }] })
    .mockResolvedValueOnce({ rows: [{ session_version: 1 }] }).mockResolvedValueOnce({ rows: [{}] }).mockResolvedValue({ rows: [] });
  await expect(service.verifyEmail({ token: 't' })).resolves.toMatchObject({ success: true });
  expect(client.query).toHaveBeenCalledWith('UPDATE email_verification_tokens SET used = TRUE WHERE emp_id = $1', ['E1']);
  expect(client.query).toHaveBeenCalledWith('COMMIT');
});

test('resending verification uses the employee address and skips already verified users', async () => {
  const { service, pool, deps } = build();
  pool.query.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ email_verified: true }] })
    .mockResolvedValueOnce({ rows: [{ email_verified: false, email: 'a@example.test', first_name: 'Sample' }] });
  await expect(service.resendVerification('E1')).rejects.toMatchObject({ status: 404 });
  await service.resendVerification('E1');
  expect(deps.issueEmailVerification).not.toHaveBeenCalled();
  await service.resendVerification('E1');
  expect(deps.issueEmailVerification).toHaveBeenCalledWith('E1', 'a@example.test', 'Sample', { reuseExisting: false });
});

test('automatic resending requests reuse, while invalid options are rejected', async () => {
  const { service, pool, deps } = build();
  pool.query.mockResolvedValue({ rows: [{ email_verified: false, email: 'a@example.test', first_name: 'Sample' }] });
  await service.resendVerification('E1', { reuse_existing: true });
  expect(deps.issueEmailVerification).toHaveBeenCalledWith('E1', 'a@example.test', 'Sample', { reuseExisting: true });
  await expect(service.resendVerification('E1', { reuse_existing: 'true' })).rejects.toMatchObject({ status: 400 });
});
