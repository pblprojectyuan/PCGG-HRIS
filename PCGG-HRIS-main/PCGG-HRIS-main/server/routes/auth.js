/**
 * Auth Routes
 * 
 * POST /api/auth/login   — Login with emp_id + password
 * GET  /api/auth/me       — Get current user info from token
 */
const express = require('express');
const { setSessionCookie, clearSessionCookie } = require('../middleware/session-cookie');
const router = express.Router();
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const pool = require('../db');
const { authenticate, requireRole } = require('../middleware/auth');
const { sendPasswordVerificationCode } = require('../utils/email');
const { getIdentityBudgets } = require('../middleware/identity-budgets');
const { passwordWork } = require('../middleware/request-budgets');
const { validateLogin, validateResetRequest } = require('../middleware/validate');
const {
  fetchUserProfile,
  signSessionToken,
  issueEmailVerification,
  JWT_SECRET,
} = require('../utils/auth-helpers');
const { createAuthService } = require('../modules/identity/auth-service');
const { createEmailActionsService } = require('../modules/identity/email-actions-service');
const { createPasswordSecurityService } = require('../modules/identity/password-security-service');
const { HR_ROLES } = require('../middleware/access');

const authService = createAuthService(pool, {
  comparePassword: (plain, hash) => passwordWork(() => bcrypt.compare(plain, hash)),
  fetchUserProfile,
  signSessionToken,
});

const budgets = getIdentityBudgets();
const emailActions = createEmailActionsService(pool, { jwt, jwtSecret: JWT_SECRET, issueEmailVerification });
const passwordSecurity = createPasswordSecurityService(pool, {
  comparePassword: (plain, hash) => passwordWork(() => bcrypt.compare(plain, hash)),
  hashPassword: (plain, rounds) => passwordWork(() => bcrypt.hash(plain, rounds)),
  sendCode: sendPasswordVerificationCode,
  secret: JWT_SECRET,
});
router.use(...budgets.bodyGuard);

// POST /api/auth/login
router.post('/login', validateLogin, budgets.login, async (req, res) => {
  try {
    const result = await authService.login(req.body, {
      ip: req.ip,
      remoteAddress: req.connection.remoteAddress,
      userAgent: req.headers['user-agent'],
    });
    // Browsers keep the session in an HttpOnly cookie (scripts cannot read it).
    // The token stays in the body for API clients and split-origin deploys.
    if (result && result.success && result.token) setSessionCookie(res, result.token);
    res.json(result);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ success: false, error: err.message });
    console.error('Login error:', err);
    res.status(500).json({ success: false, error: 'Server error during login.' });
  }
});

// POST /api/auth/logout — Clear the browser session cookie. Public like login:
// it only expires the caller's own cookie and needs no valid session. The
// JWT itself expires after 8 h; password changes revoke it via session_version.
router.post('/logout', (req, res) => {
  clearSessionCookie(res);
  res.json({ success: true });
});

// GET /api/auth/me — Get current user from token
router.get('/me', authenticate, async (req, res) => {
  try {
    res.json(await authService.getProfile(req.user.emp_id));
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('Auth/me error:', err);
    res.status(500).json({ error: 'Server error.' });
  }
});

// POST /api/auth/request-reset — Request password reset
router.post('/request-reset', validateResetRequest, budgets.resetRequest, async (req, res) => {
  try {
    res.json(await passwordSecurity.requestReset(req.body));
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('Request reset error:', err);
    res.status(500).json({ error: 'Server error during password reset request.' });
  }
});

// POST /api/auth/reset-password — Reset password with token
router.post('/reset-password', budgets.resetPassword, async (req, res) => {
  try {
    res.json(await passwordSecurity.resetPassword(req.body));
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('Reset password error:', err);
    res.status(500).json({ error: 'Server error during password reset.' });
  }
});

// POST /api/auth/change-password — Logged-in user changes their own password
router.post('/verify-password-change-code', authenticate, budgets.sensitiveAction, async (req, res) => {
  try {
    res.json(await passwordSecurity.verifyChangeCode(req.user.emp_id, req.body));
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('Password change verification error:', err);
    res.status(500).json({ error: 'Could not verify the email code.' });
  }
});

router.post('/change-password', authenticate, budgets.sensitiveAction, async (req, res) => {
  try {
    res.json(await passwordSecurity.changePassword(req.user.emp_id, req.body));
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('Change password error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

router.post('/password-change-code', authenticate, budgets.sensitiveAction, async (req, res) => {
  try {
    res.json(await passwordSecurity.sendChangeCode(req.user.emp_id, req.body));
  } catch (err) {
    if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
    console.error('Password verification email error:', err);
    res.status(503).json({ error: 'Could not send verification email.' });
  }
});

router.get('/password-reset-requests', authenticate, requireRole(...HR_ROLES), async (req, res) => {
  try {
    res.json(await passwordSecurity.listRequests());
  } catch (err) {
    console.error('List password reset requests error:', err);
    res.status(500).json({ error: 'Could not load password reset requests.' });
  }
});

router.post('/password-reset-requests/:id/review', authenticate, requireRole(...HR_ROLES), budgets.sensitiveAction, async (req, res) => {
  try {
    res.json(await passwordSecurity.reviewRequest(req.params.id, req.user.emp_id, req.body && req.body.decision));
  } catch (err) {
    if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
    console.error('Review password reset request error:', err);
    res.status(503).json({ error: 'Could not review password reset request or send verification email.' });
  }
});

router.post('/verify-email', budgets.verifyEmail, async (req, res) => {
  try {
    res.json(await emailActions.verifyEmail(req.body));
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('verify-email error:', err);
    res.status(500).json({ error: 'Server error during email verification.' });
  }
});

router.post('/resend-verification', authenticate, budgets.resend, async (req, res) => {
  try {
    res.json(await emailActions.resendVerification(req.user.emp_id, req.body));
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('resend-verification error:', err);
    res.status(500).json({ error: 'Server error.' });
  }
});

module.exports = router;
