const { createSessionSecurityService } = require('./session-security-service');

test('looks up the current account and session state by employee ID', async () => {
  const row = { role: 'Regular Employee', session_version: 2, is_active: true, must_change_password: true, status: 'Active' };
  const pool = { query: jest.fn().mockResolvedValue({ rows: [row] }) };
  await expect(createSessionSecurityService(pool).getSessionState('E1')).resolves.toEqual(row);
  expect(pool.query.mock.calls[0][1]).toEqual(['E1']);
});
