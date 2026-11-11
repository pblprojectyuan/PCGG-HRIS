const jwt = require('jsonwebtoken');
const rotatingJwt = require('./rotating-jwt');
const { previousSecret } = require('./secret-rotation');

const originalEnv = { ...process.env };
const current = 'test-only-current-signing-secret';
const previous = 'test-only-previous-signing-secret';
const claims = { emp_id: 'TEST-1', role: 'Regular Employee' };

beforeEach(() => {
  delete process.env.JWT_PREVIOUS_SECRET;
  delete process.env.JWT_PREVIOUS_SECRET_VALID_UNTIL;
});
afterEach(() => { process.env = { ...originalEnv }; });

function enableOverlap() {
  process.env.JWT_PREVIOUS_SECRET = previous;
  process.env.JWT_PREVIOUS_SECRET_VALID_UNTIL = new Date(Date.now() + 3600000).toISOString();
}

test('accepts current tokens without rotation and rejects unknown signatures', () => {
  expect(rotatingJwt.verify(jwt.sign(claims, current), current)).toMatchObject(claims);
  expect(() => rotatingJwt.verify(jwt.sign(claims, previous), current)).toThrow('invalid signature');
});

test.each([undefined, 'password_reset', 'mfa_challenge', 'email_verify'])('accepts existing %s tokens only during the overlap', purpose => {
  enableOverlap();
  const token = jwt.sign({ ...claims, ...(purpose ? { purpose } : {}) }, previous, { expiresIn: '1h' });
  expect(rotatingJwt.verify(token, current)).toMatchObject(claims);
  process.env.JWT_PREVIOUS_SECRET_VALID_UNTIL = new Date(Date.now() - 1).toISOString();
  expect(() => rotatingJwt.verify(token, current)).toThrow('invalid signature');
  expect(rotatingJwt.verify(jwt.sign(claims, current), current)).toMatchObject(claims);
});

test('does not accept expired, tampered, or non-HS256 tokens during overlap', () => {
  enableOverlap();
  expect(() => rotatingJwt.verify(jwt.sign(claims, previous, { expiresIn: -1 }), current)).toThrow('jwt expired');
  const token = jwt.sign(claims, previous);
  const parts = token.split('.');
  parts[1] = Buffer.from(JSON.stringify({ ...claims, role: 'Super Administrator' })).toString('base64url');
  expect(() => rotatingJwt.verify(parts.join('.'), current)).toThrow('invalid signature');
  expect(() => rotatingJwt.verify(jwt.sign(claims, previous, { algorithm: 'HS384' }), current)).toThrow('invalid algorithm');
});

test.each([
  { JWT_PREVIOUS_SECRET: previous },
  { JWT_PREVIOUS_SECRET_VALID_UNTIL: 'invalid' },
  { JWT_PREVIOUS_SECRET: previous, JWT_PREVIOUS_SECRET_VALID_UNTIL: '2026-11-11T12:00:00' },
  { JWT_PREVIOUS_SECRET: previous, JWT_PREVIOUS_SECRET_VALID_UNTIL: new Date(Date.now() + 25 * 3600000).toISOString() },
])('rejects incomplete or unbounded rotation configuration', env => {
  expect(() => previousSecret('JWT', env)).toThrow('rotation requires');
});
