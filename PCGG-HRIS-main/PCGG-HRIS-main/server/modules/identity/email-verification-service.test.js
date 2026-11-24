const { createEmailVerificationService } = require('./email-verification-service');
const { createEmailActionsService } = require('./email-actions-service');
const jwt = require('jsonwebtoken');

test('rejects a stale address before issuing or sending a token', async () => {
  const client = { query: jest.fn(), release: jest.fn() };
  client.query.mockImplementation(sql => {
    if (sql.startsWith('SELECT email')) return Promise.resolve({ rows: [{ email: 'new@example.test' }] });
    if (sql.startsWith('SELECT session_version')) return Promise.resolve({ rows: [{ session_version: 3, email_verified: false }] });
    return Promise.resolve({ rows: [] });
  });
  const signToken = jest.fn();
  const sendEmail = jest.fn();
  const service = createEmailVerificationService({ connect: jest.fn().mockResolvedValue(client) }, { signToken, sendEmail });
  await expect(service.issue('E1', 'old@example.test', 'Ada')).rejects.toMatchObject({ status: 409 });
  expect(client.query).toHaveBeenCalledWith('ROLLBACK');
  expect(signToken).not.toHaveBeenCalled();
  expect(sendEmail).not.toHaveBeenCalled();
});

function verificationFlow() {
  const secret = 'test-secret';
  const state = { token: null, used: false, verified: false, email: 'a@example.test', version: 3 };
  const client = { release: jest.fn(), query: jest.fn(async (sql, params = []) => {
    if (sql.startsWith('SELECT email')) return { rows: [{ email: state.email }] };
    if (sql.startsWith('SELECT session_version, email_verified')) {
      return { rows: [{ session_version: state.version, email_verified: state.verified }] };
    }
    if (sql.startsWith('SELECT session_version')) return { rows: [{ session_version: state.version }] };
    if (sql.includes('SELECT token FROM email_verification_tokens')) {
      return { rows: state.token && !state.used ? [{ token: state.token }] : [] };
    }
    if (sql.includes('INSERT INTO email_verification_tokens')) {
      state.token = params[1]; state.used = false;
    }
    if (sql.includes('SELECT emp_id FROM email_verification_tokens')) {
      return { rows: params[1] === state.token && !state.used ? [{ emp_id: 'E1' }] : [] };
    }
    if (sql.startsWith('UPDATE users SET email_verified')) state.verified = true;
    if (sql.startsWith('UPDATE email_verification_tokens SET used')) state.used = true;
    return { rows: [] };
  }) };
  const pool = { connect: jest.fn().mockResolvedValue(client) };
  let sequence = 0;
  const sendEmail = jest.fn().mockResolvedValue(undefined);
  const issue = createEmailVerificationService(pool, {
    signToken: (empId, email, version) => jwt.sign(
      { emp_id: empId, email, session_version: version, purpose: 'email_verify' },
      secret, { expiresIn: '24h', jwtid: String(++sequence) }
    ),
    verifyToken: token => {
      try { return jwt.verify(token, secret); } catch (error) {
        if (error instanceof jwt.JsonWebTokenError) return null;
        throw error;
      }
    },
    sendEmail,
  });
  const actions = createEmailActionsService(pool, { jwt, jwtSecret: secret });
  return { state, client, issue, actions, sendEmail };
}

test('account creation and automatic sign-in send the same valid, single-use link', async () => {
  const { issue, actions, sendEmail, client } = verificationFlow();
  const first = await issue.issue('E1', 'a@example.test', 'Sample', { reuseExisting: true });
  const automatic = await issue.issue('E1', 'a@example.test', 'Sample', { reuseExisting: true });
  expect(automatic).toBe(first);
  expect(sendEmail).toHaveBeenNthCalledWith(1, 'a@example.test', 'Sample', first);
  expect(sendEmail).toHaveBeenNthCalledWith(2, 'a@example.test', 'Sample', first);
  expect(client.query.mock.calls.filter(([sql]) => sql.includes('INSERT INTO email_verification_tokens'))).toHaveLength(1);
  await expect(actions.verifyEmail({ token: first })).resolves.toMatchObject({ success: true });
  await expect(actions.verifyEmail({ token: first })).rejects.toMatchObject({ status: 401 });
});

test('explicit replacement still invalidates the first link', async () => {
  const { issue, actions } = verificationFlow();
  const first = await issue.issue('E1', 'a@example.test', 'Sample', { reuseExisting: true });
  const replacement = await issue.issue('E1', 'a@example.test', 'Sample');
  expect(replacement).not.toBe(first);
  await expect(actions.verifyEmail({ token: first })).rejects.toMatchObject({ status: 401 });
  await expect(actions.verifyEmail({ token: replacement })).resolves.toMatchObject({ success: true });
});

test('automatic issuance replaces a token bound to an older session', async () => {
  const { issue, state } = verificationFlow();
  const first = await issue.issue('E1', 'a@example.test', 'Sample', { reuseExisting: true });
  state.version++;
  const next = await issue.issue('E1', 'a@example.test', 'Sample', { reuseExisting: true });
  expect(next).not.toBe(first);
  expect(jwt.decode(next).session_version).toBe(state.version);
});

test.each([
  ['invalid', 'not-a-token'],
  ['expired', jwt.sign({ emp_id: 'E1', email: 'a@example.test', session_version: 3, purpose: 'email_verify' },
    'test-secret', { expiresIn: -1 })],
])('automatic issuance replaces an %s stored JWT', async (label, oldToken) => {
  const { issue, state } = verificationFlow();
  state.token = oldToken;
  const next = await issue.issue('E1', state.email, 'Sample', { reuseExisting: true });
  expect(next).not.toBe(oldToken);
  expect(jwt.verify(next, 'test-secret')).toMatchObject({ emp_id: 'E1', session_version: 3 });
});

test('sign-in reuses the first token even while its email is still being delivered', async () => {
  const { issue, sendEmail, actions } = verificationFlow();
  let finishDelivery;
  let markStarted;
  const started = new Promise(resolve => { markStarted = resolve; });
  sendEmail.mockImplementationOnce(() => {
    markStarted();
    return new Promise(resolve => { finishDelivery = resolve; });
  });
  const initialDelivery = issue.issue('E1', 'a@example.test', 'Sample', { reuseExisting: true });
  await started;
  const automatic = await issue.issue('E1', 'a@example.test', 'Sample', { reuseExisting: true });
  finishDelivery();
  expect(await initialDelivery).toBe(automatic);
  await expect(actions.verifyEmail({ token: automatic })).resolves.toMatchObject({ success: true });
});
