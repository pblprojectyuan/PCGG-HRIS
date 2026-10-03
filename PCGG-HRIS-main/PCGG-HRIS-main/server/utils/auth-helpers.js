/**
 * Shared auth response helpers
 */
const jwt = require('jsonwebtoken');
const pool = require('../db');

const JWT_SECRET = process.env.JWT_SECRET;

// middleware/auth.js also fails fast on a missing secret, but keep the guard
// here as well since this module may be imported in isolation (tests, scripts).
if (!JWT_SECRET) {
  console.error('[Auth] FATAL: JWT_SECRET is not set. Add a long random secret to .env before starting the server.');
  process.exit(1);
}

async function fetchUserProfile(empId) {
  const result = await pool.query(
    `SELECT u.emp_id, u.role, u.email_verified, u.mfa_enabled,
            e.first_name, e.last_name, e.email, e.department, e.position,
            e.status, e.salary, e.biometric_id, e.date_hired,
            lb.vacation_leave, lb.sick_leave
     FROM users u
     JOIN employees e ON u.emp_id = e.emp_id
     LEFT JOIN leave_balances lb ON lb.emp_id = e.emp_id
     WHERE u.emp_id = $1`,
    [empId]
  );
  if (result.rows.length === 0) return null;
  const row = result.rows[0];
  return {
    emp_id: row.emp_id,
    first_name: row.first_name,
    last_name: row.last_name,
    email: row.email,
    role: row.role,
    department: row.department,
    position: row.position,
    status: row.status,
    salary: parseFloat(row.salary),
    biometric_id: row.biometric_id,
    date_hired: row.date_hired,
    email_verified: Boolean(row.email_verified),
    mfa_enabled: Boolean(row.mfa_enabled),
    leave_balances: {
      vacation_leave: parseFloat(row.vacation_leave || 0),
      sick_leave: parseFloat(row.sick_leave || 0),
    },
  };
}

function signSessionToken(empId, role) {
  return jwt.sign({ emp_id: empId, role }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '8h' });
}

function signMfaChallengeToken(empId) {
  return jwt.sign({ emp_id: empId, purpose: 'mfa_challenge' }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '5m' });
}

function signEmailVerificationToken(empId) {
  return jwt.sign({ emp_id: empId, purpose: 'email_verify' }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '24h' });
}

async function issueEmailVerification(empId, email, firstName) {
  const { sendEmailVerificationEmail } = require('./email');
  const token = signEmailVerificationToken(empId);
  await pool.query(
    `INSERT INTO email_verification_tokens (emp_id, token, expires_at)
     VALUES ($1, $2, NOW() + INTERVAL '24 hours')
     ON CONFLICT (emp_id) DO UPDATE SET
       token = EXCLUDED.token,
       expires_at = EXCLUDED.expires_at,
       used = FALSE`,
    [empId, token]
  );
  try {
    await sendEmailVerificationEmail(email, firstName, token);
  } catch (err) {
    console.error('[Auth] Verification email failed:', err.message);
  }
  return token;
}

module.exports = {
  fetchUserProfile,
  signSessionToken,
  signMfaChallengeToken,
  signEmailVerificationToken,
  issueEmailVerification,
  JWT_SECRET,
};
