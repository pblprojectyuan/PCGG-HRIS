const { createEmailVerificationService } = require('./email-verification-service');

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
