/**
 * JWT Authentication Middleware
 * 
 * Verifies the JWT token from the Authorization header.
 * Attach to any route that requires a logged-in user.
 */
const jwt = require('../utils/rotating-jwt');
const { createAuthenticatedBudgets } = require('./request-budgets');
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });
require('../utils/secret-rotation').previousSecret('JWT');

const JWT_SECRET = process.env.JWT_SECRET;

// Fail fast: signing/verifying with an undefined secret silently throws inside
// request handlers and, worse, an empty/known secret would let anyone forge
// tokens. Refuse to start rather than run unauthenticated-able.
if (!JWT_SECRET) {
  console.error('[Auth] FATAL: JWT_SECRET is not set. Add a long random secret to .env before starting the server.');
  process.exit(1);
}
const requestBudgets = createAuthenticatedBudgets();

function authenticate(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'No token provided. Please log in.' });
  }

  const token = authHeader.split(' ')[1];

  try {
    const decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });

    // Token-confusion guard: one-shot tokens (password reset, email verify,
    // MFA challenge) are signed with the same secret but are NOT session
    // credentials. Reject them here so a leaked reset/verify link can't be
    // replayed as a Bearer token against self-service endpoints.
    if (decoded.purpose || !decoded.emp_id || !decoded.role) {
      return res.status(401).json({ error: 'Invalid or expired token.' });
    }

    req.user = decoded;
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token.' });
  }

  return requestBudgets(req, res, next);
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
