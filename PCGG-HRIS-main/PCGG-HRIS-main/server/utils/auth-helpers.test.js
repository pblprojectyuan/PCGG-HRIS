jest.mock('../db', () => ({ connect: jest.fn(), query: jest.fn() }));
jest.mock('./email', () => ({ sendEmailVerificationEmail: jest.fn() }));

process.env.JWT_SECRET = 'test-secret-for-verification';
const jwt = require('jsonwebtoken');
const pool = require('../db');
const { sendEmailVerificationEmail } = require('./email');
const { issueEmailVerification } = require('./auth-helpers');

beforeEach(() => {
  jest.clearAllMocks();
  sendEmailVerificationEmail.mockResolvedValue(undefined);
});

test('binds distinct verification tokens to the locked address and session version', async () => {
  const client = { query: jest.fn(), release: jest.fn() };
  client.query.mockImplementation(sql => {
    if (sql.startsWith('SELECT email')) return Promise.resolve({ rows: [{ email: 'new@example.test' }] });
    if (sql.startsWith('SELECT session_version')) return Promise.resolve({ rows: [{ session_version: 3, email_verified: false }] });
    return Promise.resolve({ rows: [] });
  });
  pool.connect.mockResolvedValue(client);
  const first = await issueEmailVerification('E1', 'new@example.test', 'Ada');
  const second = await issueEmailVerification('E1', 'new@example.test', 'Ada');
  expect(first).not.toBe(second);
  expect(jwt.verify(first, process.env.JWT_SECRET)).toMatchObject({
    emp_id: 'E1', email: 'new@example.test', session_version: 3, purpose: 'email_verify',
  });
  expect(sendEmailVerificationEmail).toHaveBeenCalledTimes(2);
});

test('does not issue or send a link if the address changed before acquiring the lock', async () => {
  const client = { query: jest.fn(), release: jest.fn() };
  client.query.mockImplementation(sql => {
    if (sql.startsWith('SELECT email')) return Promise.resolve({ rows: [{ email: 'new@example.test' }] });
    if (sql.startsWith('SELECT session_version')) return Promise.resolve({ rows: [{ session_version: 3, email_verified: false }] });
    return Promise.resolve({ rows: [] });
  });
  pool.connect.mockResolvedValue(client);
  await expect(issueEmailVerification('E1', 'old@example.test', 'Ada')).rejects.toMatchObject({ status: 409 });
  expect(client.query).toHaveBeenCalledWith('ROLLBACK');
  expect(sendEmailVerificationEmail).not.toHaveBeenCalled();
});

test('reports delivery failures after storing a verification token', async () => {
  const client = { query: jest.fn(), release: jest.fn() };
  client.query.mockImplementation(sql => {
    if (sql.startsWith('SELECT email')) return Promise.resolve({ rows: [{ email: 'new@example.test' }] });
    if (sql.startsWith('SELECT session_version')) return Promise.resolve({ rows: [{ session_version: 3, email_verified: false }] });
    return Promise.resolve({ rows: [] });
  });
  pool.connect.mockResolvedValue(client);
  sendEmailVerificationEmail.mockRejectedValue(new Error('SMTP unavailable'));
  await expect(issueEmailVerification('E1', 'new@example.test', 'Ada')).rejects.toThrow('SMTP unavailable');
  expect(client.query).toHaveBeenCalledWith('COMMIT');
});
