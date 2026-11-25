const mockSendMail = jest.fn();
const mockCreateTransport = jest.fn(() => ({ verify: jest.fn(), sendMail: mockSendMail }));
jest.mock('nodemailer', () => ({ createTransport: (...args) => mockCreateTransport(...args) }));
jest.mock('axios', () => ({ post: jest.fn(), get: jest.fn() }));
let axios;

const originalEnv = process.env;

beforeEach(() => {
  jest.resetModules();
  mockCreateTransport.mockClear();
  mockSendMail.mockReset();
  axios = require('axios');
  process.env = { ...originalEnv };
  for (const key of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_TLS', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM', 'EMAIL_TRANSPORT', 'APPS_SCRIPT_MAIL_URL', 'APPS_SCRIPT_MAIL_SECRET']) delete process.env[key];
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

describe('Apps Script email', () => {
  beforeEach(() => {
    Object.assign(process.env, {
      EMAIL_TRANSPORT: 'apps-script',
      APPS_SCRIPT_MAIL_URL: 'https://script.google.com/macros/s/test-deployment/exec',
      APPS_SCRIPT_MAIL_SECRET: 'test-secret',
    });
  });

  test('sends verification mail over HTTPS and follows only the Google response redirect', async () => {
    axios.post.mockResolvedValue({ status: 302, headers: { location: 'https://script.googleusercontent.com/macros/echo?token=example' } });
    axios.get.mockResolvedValue({ status: 200, data: { ok: true } });
    const { sendEmailVerificationEmail } = require('./email');
    await sendEmailVerificationEmail('employee@example.test', 'Employee', 'test-token');
    expect(mockCreateTransport).not.toHaveBeenCalled();
    expect(axios.post).toHaveBeenCalledWith(
      process.env.APPS_SCRIPT_MAIL_URL,
      expect.objectContaining({ secret: 'test-secret', to: 'employee@example.test', subject: expect.stringContaining('Verify') }),
      expect.objectContaining({ maxRedirects: 0, timeout: 15000 }),
    );
    expect(axios.get).toHaveBeenCalledWith('https://script.googleusercontent.com/macros/echo?token=example', expect.objectContaining({ maxRedirects: 0 }));
    const mail = axios.post.mock.calls[0][1];
    expect(mail.html).toContain('/verify-email#token=test-token');
    expect(mail.html).not.toContain('>test-token<');
    expect(mail.text).not.toContain('Token: test-token');
  });

  test.each([
    ['sendPasswordResetEmail', ['employee@example.test', 'Employee', 'reset-token']],
    ['sendPasswordVerificationCode', ['employee@example.test', 'Employee', '123456', 'change']],
  ])('sends %s through the same endpoint', async (name, args) => {
    axios.post.mockResolvedValue({ status: 200, data: { ok: true } });
    await require('./email')[name](...args);
    expect(axios.post).toHaveBeenCalledWith(
      process.env.APPS_SCRIPT_MAIL_URL,
      expect.objectContaining({ to: 'employee@example.test', text: expect.any(String), html: expect.any(String) }),
      expect.any(Object),
    );
  });

  test.each([
    { status: 200, data: { ok: false } },
    { status: 200, data: '<html>Sign in</html>' },
    { status: 302, headers: { location: 'https://attacker.example/steal' } },
    { status: 307, headers: { location: 'https://script.googleusercontent.com/echo' } },
  ])('rejects unsuccessful or unsafe responses', async response => {
    axios.post.mockResolvedValue(response);
    const { sendPasswordVerificationCode } = require('./email');
    await expect(sendPasswordVerificationCode('employee@example.test', 'Employee', '123456', 'change'))
      .rejects.toThrow('Apps Script email sending failed');
    expect(axios.get).not.toHaveBeenCalled();
  });

  test('does not expose request credentials on network errors', async () => {
    axios.post.mockRejectedValue(new Error('test-secret'));
    const { sendPasswordResetEmail } = require('./email');
    await expect(sendPasswordResetEmail('employee@example.test', 'Employee', 'reset-token'))
      .rejects.toThrow('Apps Script email sending failed');
    try {
      await sendPasswordResetEmail('employee@example.test', 'Employee', 'reset-token');
    } catch (error) {
      expect(error.message).not.toContain('test-secret');
      expect(error.message).not.toContain('reset-token');
    }
  });

  test.each([
    { APPS_SCRIPT_MAIL_URL: 'http://script.google.com/macros/s/test/exec' },
    { APPS_SCRIPT_MAIL_URL: 'https://script.google.com.attacker.example/macros/s/test/exec' },
    { APPS_SCRIPT_MAIL_URL: 'https://script.google.com/macros/s/test/exec?secret=value' },
    { APPS_SCRIPT_MAIL_SECRET: '' },
  ])('rejects unsafe or incomplete endpoint configuration', settings => {
    Object.assign(process.env, settings);
    expect(() => require('./email')).toThrow();
    expect(mockCreateTransport).not.toHaveBeenCalled();
  });
});
