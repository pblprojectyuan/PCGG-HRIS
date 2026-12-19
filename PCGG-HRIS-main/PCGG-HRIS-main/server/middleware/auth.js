/**
 * JWT Authentication Middleware
 * 
 * Verifies the JWT token from the Authorization header.
 * Attach to any route that requires a logged-in user.
 */
const jwt = require('jsonwebtoken');
const { readSessionCookie, passesCsrfCheck } = require('./session-cookie');
const { createAuthenticatedBudgets } = require('./request-budgets');
const pool = require('../db');
const { createSessionSecurityService } = require('../modules/identity/session-security-service');
const { isStaffRole } = require('../modules/identity/access-policy');
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });

const JWT_SECRET = process.env.JWT_SECRET;

// Fail fast: signing/verifying with an undefined secret silently throws inside
// request handlers and, worse, an empty/known secret would let anyone forge
// tokens. Refuse to start rather than run unauthenticated-able.
if (!JWT_SECRET) {
  console.error('[Auth] FATAL: JWT_SECRET is not set. Add a long random secret to .env before starting the server.');
  process.exit(1);
}
const requestBudgets = createAuthenticatedBudgets();
const sessionSecurity = createSessionSecurityService(pool);
const checkedSession = Symbol('checkedSession');
const unverifiedPaths = new Set(['/api/auth/me', '/api/auth/resend-verification']);
const restrictedPaths = new Set([
  '/api/auth/me', '/api/auth/resend-verification',
  '/api/auth/password-change-code', '/api/auth/verify-password-change-code', '/api/auth/change-password',
]);

async function authenticate(req, res, next) {
  if (req[checkedSession]) return next();
  const authHeader = req.headers.authorization;
  // Bearer header (API clients, split-origin deploys) or the HttpOnly session
  // cookie (browser on the same origin). See middleware/session-cookie.js.
  let token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.split(' ')[1] : null;
  if (!token) {
    token = readSessionCookie(req);
    if (token && !passesCsrfCheck(req)) {
      return res.status(403).json({ error: 'Request blocked: missing request header. Reload the page and try again.', code: 'CSRF_HEADER_REQUIRED' });
    }
  }

  if (!token) {
    return res.status(401).json({ error: 'No token provided. Please log in.' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });

    // Token-confusion guard: one-shot tokens (password reset, email verify,
    // MFA challenge) are signed with the same secret but are NOT session
    // credentials. Reject them here so a leaked reset/verify link can't be
    // replayed as a Bearer token against self-service endpoints.
    if (decoded.purpose || !decoded.emp_id || !decoded.role || !Number.isInteger(decoded.session_version)) {
      return res.status(401).json({ error: 'Invalid or expired token.' });
    }

    // Every route behind `authenticate` is the staff API. Accounts without a
    // staff role (e.g. Applicants) are refused here until a route opts in.
    if (!isStaffRole(decoded.role)) {
      return res.status(403).json({ error: 'Insufficient permissions.' });
    }

    req.user = decoded;
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token.' });
  }

  try {
    const state = await sessionSecurity.getSessionState(req.user.emp_id);
    if (!state || !state.is_active || state.status === 'Inactive' ||
        state.role !== req.user.role || state.session_version !== req.user.session_version) {
      return res.status(401).json({ error: 'Session expired. Please log in again.' });
    }
    const pathname = req.originalUrl.split('?')[0].replace(/\/+$/, '').toLowerCase();
    if (state.email_verified === false && !unverifiedPaths.has(pathname)) {
      return res.status(403).json({ error: 'You must verify your email address before continuing.', code: 'EMAIL_VERIFICATION_REQUIRED' });
    }
    if (state.must_change_password && !restrictedPaths.has(pathname)) {
      return res.status(403).json({ error: 'You must change your password before continuing.', code: 'PASSWORD_CHANGE_REQUIRED' });
    }
    req.user.department = state.department;
    req[checkedSession] = true;
    return requestBudgets(req, res, next);
  } catch (error) {
    console.error('[Auth] Session state lookup failed:', error.message);
    return res.status(503).json({ error: 'Authentication is temporarily unavailable.' });
  }
}

// Role-based access: checks if the user has one of the allowed roles
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Not authenticated.' });
    }
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Insufficient permissions.' });
    }
    next();
  };
}

module.exports = { authenticate, requireRole };
