const mockSendMail = jest.fn();
const mockCreateTransport = jest.fn(() => ({ verify: jest.fn(), sendMail: mockSendMail }));
jest.mock('nodemailer', () => ({ createTransport: (...args) => mockCreateTransport(...args) }));

const originalEnv = process.env;

beforeEach(() => {
  jest.resetModules();
  mockCreateTransport.mockClear();
  mockSendMail.mockReset();
  process.env = { ...originalEnv };
  for (const key of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_TLS', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM']) delete process.env[key];
});

test('uses the configured sender address without adding a display name', async () => {
  process.env.SMTP_FROM = 'sender@example.test';
  const { sendPasswordVerificationCode } = require('./email');
  await sendPasswordVerificationCode('employee@example.test', 'Employee', '123456', 'change');
  expect(mockSendMail).toHaveBeenCalledWith(expect.objectContaining({
    from: 'sender@example.test',
    to: 'employee@example.test',
  }));
});

afterAll(() => { process.env = originalEnv; });

test('configures authenticated STARTTLS for the selected SMTP relay', () => {
  Object.assign(process.env, {
    SMTP_HOST: 'smtp.example.test', SMTP_PORT: '587', SMTP_TLS: 'starttls',
    SMTP_USER: 'test-user', SMTP_PASS: 'test-password',
  });
  require('./email');
  expect(mockCreateTransport).toHaveBeenCalledWith(expect.objectContaining({
    host: 'smtp.example.test', port: 587, secure: false, requireTLS: true,
    auth: { user: 'test-user', pass: 'test-password' },
  }));
});

test.each([
  { SMTP_TLS: 'invalid' },
  { SMTP_PORT: '70000' },
  { SMTP_USER: 'test-user' },
])('rejects invalid SMTP configuration', settings => {
  Object.assign(process.env, settings);
  expect(() => require('./email')).toThrow();
  expect(mockCreateTransport).not.toHaveBeenCalled();
});
