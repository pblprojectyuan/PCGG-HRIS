/**
 * Auth Routes
 * 
 * POST /api/auth/login   — Login with emp_id + password
 * GET  /api/auth/me       — Get current user info from token
 */
const express = require('express');
const router = express.Router();
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const pool = require('../db');
const { authenticate } = require('../middleware/auth');
const { sendPasswordResetEmail } = require('../utils/email');
const rateLimit = require('express-rate-limit');
const { validateLogin, validateResetRequest, validateNewPassword } = require('../middleware/validate');
const {
  fetchUserProfile,
  signSessionToken,
  signMfaChallengeToken,
  JWT_SECRET,
} = require('../utils/auth-helpers');
const { createAuthService } = require('../modules/identity/auth-service');

const authService = createAuthService(pool, {
  comparePassword: (plain, hash) => bcrypt.compare(plain, hash),
  hashPassword: (plain, rounds) => bcrypt.hash(plain, rounds),
  jwt,
  jwtSecret: JWT_SECRET,
  fetchUserProfile,
  signSessionToken,
  signMfaChallengeToken,
  sendPasswordResetEmail,
});

// ── Rate limiters (B1, B2) ────────────────────────────────────────────────────
// Applied directly on the routes so they work regardless of how the router is mounted

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Too many login attempts. Please wait 15 minutes before trying again.' },
  skipSuccessfulRequests: true,
});

const resetLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many password reset requests. Please wait 1 hour before trying again.' },
});

// POST /api/auth/login
router.post('/login', loginLimiter, validateLogin, async (req, res) => {
  try {
    const result = await authService.login(req.body, {
      ip: req.ip,
      remoteAddress: req.connection.remoteAddress,
      userAgent: req.headers['user-agent'],
    });
    res.json(result);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ success: false, error: err.message });
    console.error('Login error:', err);
    res.status(500).json({ success: false, error: 'Server error during login.' });
  }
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
router.post('/request-reset', resetLimiter, validateResetRequest, async (req, res) => {
  try {
    res.json(await authService.requestPasswordReset(req.body));
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('Request reset error:', err);
    res.status(500).json({ error: 'Server error during password reset request.' });
  }
});

// POST /api/auth/reset-password — Reset password with token
router.post('/reset-password', validateNewPassword, async (req, res) => {
  try {
    res.json(await authService.resetPassword(req.body));
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('Reset password error:', err);
    res.status(500).json({ error: 'Server error during password reset.' });
  }
});

// POST /api/auth/change-password — Logged-in user changes their own password
router.post('/change-password', authenticate, async (req, res) => {
  try {
    res.json(await authService.changePassword(req.user.emp_id, req.body));
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('Change password error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

require('./auth-mfa')(router);

module.exports = router;
