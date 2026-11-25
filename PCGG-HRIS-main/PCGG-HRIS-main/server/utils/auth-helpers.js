/**
 * Shared auth response helpers
 */
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const pool = require('../db');
const { createEmailVerificationService } = require('../modules/identity/email-verification-service');

const JWT_SECRET = process.env.JWT_SECRET;

// middleware/auth.js also fails fast on a missing secret, but keep the guard
// here as well since this module may be imported in isolation (tests, scripts).
if (!JWT_SECRET) {
  console.error('[Auth] FATAL: JWT_SECRET is not set. Add a long random secret to .env before starting the server.');
  process.exit(1);
}

async function fetchUserProfile(empId) {
  const result = await pool.query(
    `SELECT u.emp_id, u.role, u.email_verified, u.must_change_password,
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
    must_change_password: Boolean(row.must_change_password),
    leave_balances: {
      vacation_leave: parseFloat(row.vacation_leave || 0),
      sick_leave: parseFloat(row.sick_leave || 0),
    },
  };
}

function signSessionToken(empId, role, sessionVersion) {
  return jwt.sign({ emp_id: empId, role, session_version: sessionVersion }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '8h' });
}

function signEmailVerificationToken(empId, email, sessionVersion) {
  return jwt.sign({ emp_id: empId, email, session_version: sessionVersion, purpose: 'email_verify' }, JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '24h', jwtid: crypto.randomBytes(16).toString('hex') });
}

async function issueEmailVerification(empId, email, firstName, options) {
  const { sendEmailVerificationEmail } = require('./email');
  return createEmailVerificationService(pool, {
    signToken: signEmailVerificationToken,
    verifyToken: token => {
      try {
        return jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
      } catch (error) {
        if (error instanceof jwt.JsonWebTokenError) return null;
        throw error;
      }
    },
    sendEmail: sendEmailVerificationEmail,
  }).issue(empId, email, firstName, options);
}

module.exports = {
  fetchUserProfile,
  signSessionToken,
  signEmailVerificationToken,
  issueEmailVerification,
  JWT_SECRET,
};
