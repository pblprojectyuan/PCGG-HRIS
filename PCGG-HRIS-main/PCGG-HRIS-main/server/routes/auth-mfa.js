/**
 * MFA + Email verification routes (mounted on /api/auth)
 */
const bcrypt = require('bcrypt');
const jwt = require('../utils/rotating-jwt');
const { getIdentityBudgets } = require('../middleware/identity-budgets');
const { passwordWork } = require('../middleware/request-budgets');
const pool = require('../db');
const { authenticate } = require('../middleware/auth');
const { generateSecret, verifyTotp, qrDataUrl } = require('../utils/mfa');
const {
  fetchUserProfile,
  signSessionToken,
  issueEmailVerification,
  JWT_SECRET,
} = require('../utils/auth-helpers');
const { createIdentityMfaService } = require('../modules/identity/identity-mfa-service');

const mfaService = createIdentityMfaService(pool, {
  comparePassword: (plain, hash) => passwordWork(() => bcrypt.compare(plain, hash)),
  jwt,
  jwtSecret: JWT_SECRET,
  verifyTotp,
  generateSecret,
  qrDataUrl,
  fetchUserProfile,
  signSessionToken,
  issueEmailVerification,
});

const budgets = getIdentityBudgets();

module.exports = function registerMfaRoutes(router) {
  // POST /api/auth/login/mfa-verify — complete login after TOTP
  router.post('/login/mfa-verify', budgets.mfa, async (req, res) => {
    try {
      res.json(await mfaService.verifyMfaLogin(req.body, { ip: req.ip }));
    } catch (err) {
      if (err.status) return res.status(err.status).json({ success: false, error: err.message });
      console.error('MFA verify error:', err);
      res.status(500).json({ success: false, error: 'Server error during MFA verification.' });
    }
  });

  // POST /api/auth/verify-email
  router.post('/verify-email', budgets.verifyEmail, async (req, res) => {
    try {
      res.json(await mfaService.verifyEmail(req.body));
    } catch (err) {
      if (err.status) return res.status(err.status).json({ error: err.message });
      console.error('verify-email error:', err);
      res.status(500).json({ error: 'Server error during email verification.' });
    }
  });

  // POST /api/auth/resend-verification
  router.post('/resend-verification', authenticate, budgets.resend, async (req, res) => {
    try {
      res.json(await mfaService.resendVerification(req.user.emp_id));
    } catch (err) {
      if (err.status) return res.status(err.status).json({ error: err.message });
      console.error('resend-verification error:', err);
      res.status(500).json({ error: 'Server error.' });
    }
  });

  // GET /api/auth/mfa/setup — start Google Authenticator enrollment
  router.get('/mfa/setup', authenticate, budgets.sensitiveAction, async (req, res) => {
    try {
      res.json(await mfaService.startSetup(req.user.emp_id));
    } catch (err) {
      console.error('mfa/setup error:', err);
      res.status(500).json({ error: 'Could not start MFA setup.' });
    }
  });

  // POST /api/auth/mfa/enable
  router.post('/mfa/enable', authenticate, budgets.sensitiveAction, async (req, res) => {
    try {
      res.json(await mfaService.enable(req.user.emp_id, req.body));
    } catch (err) {
      if (err.status) return res.status(err.status).json({ error: err.message });
      console.error('mfa/enable error:', err);
      res.status(500).json({ error: 'Server error.' });
    }
  });

  // POST /api/auth/mfa/disable
  router.post('/mfa/disable', authenticate, budgets.sensitiveAction, async (req, res) => {
    try {
      res.json(await mfaService.disable(req.user.emp_id, req.body));
    } catch (err) {
      if (err.status) return res.status(err.status).json({ error: err.message });
      console.error('mfa/disable error:', err);
      res.status(500).json({ error: 'Server error.' });
    }
  });

  // GET /api/auth/mfa/status
  router.get('/mfa/status', authenticate, async (req, res) => {
    try {
      res.json(await mfaService.getStatus(req.user.emp_id));
    } catch (err) {
      if (err.status) return res.status(err.status).json({ error: err.message });
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  });
};
