/**
 * MFA + Email verification routes (mounted on /api/auth)
 */
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const rateLimit = require('express-rate-limit');
const pool = require('../db');
const { authenticate } = require('../middleware/auth');
const { generateSecret, verifyTotp, qrDataUrl } = require('../utils/mfa');
const {
  fetchUserProfile,
  signSessionToken,
  signMfaChallengeToken,
  issueEmailVerification,
  JWT_SECRET,
} = require('../utils/auth-helpers');

const mfaVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: { success: false, error: 'Too many MFA attempts. Try again later.' },
});

module.exports = function registerMfaRoutes(router) {
  // POST /api/auth/login/mfa-verify — complete login after TOTP
  router.post('/login/mfa-verify', mfaVerifyLimiter, async (req, res) => {
    const { mfaToken, code } = req.body;
    if (!mfaToken || !code) {
      return res.status(400).json({ success: false, error: 'MFA token and code are required.' });
    }

    try {
      let decoded;
      try {
        decoded = jwt.verify(mfaToken, JWT_SECRET, { algorithms: ['HS256'] });
      } catch {
        return res.status(401).json({ success: false, error: 'MFA session expired. Please log in again.' });
      }
      if (decoded.purpose !== 'mfa_challenge') {
        return res.status(401).json({ success: false, error: 'Invalid MFA session.' });
      }

      const userResult = await pool.query(
        'SELECT mfa_secret, mfa_enabled, role FROM users WHERE emp_id = $1',
        [decoded.emp_id]
      );
      if (userResult.rows.length === 0 || !userResult.rows[0].mfa_enabled) {
        return res.status(401).json({ success: false, error: 'MFA is not enabled for this account.' });
      }

      if (!verifyTotp(userResult.rows[0].mfa_secret, code)) {
        console.warn(`[Auth] MFA failed for ${decoded.emp_id} from ${req.ip}`);
        return res.status(401).json({ success: false, error: 'Invalid authenticator code.' });
      }

      const profile = await fetchUserProfile(decoded.emp_id);
      if (!profile) {
        return res.status(404).json({ success: false, error: 'User not found.' });
      }

      const token = signSessionToken(profile.emp_id, profile.role);
      await pool.query('UPDATE users SET last_login = NOW() WHERE emp_id = $1', [profile.emp_id]);

      res.json({
        success: true,
        token,
        user: profile,
        emailVerificationRequired: !profile.email_verified,
      });
    } catch (err) {
      console.error('MFA verify error:', err);
      res.status(500).json({ success: false, error: 'Server error during MFA verification.' });
    }
  });

  // POST /api/auth/verify-email
  router.post('/verify-email', async (req, res) => {
    const { token } = req.body;
    if (!token) return res.status(400).json({ error: 'Verification token is required.' });

    try {
      let decoded;
      try {
        decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
      } catch {
        return res.status(401).json({ error: 'Invalid or expired verification token.' });
      }
      if (decoded.purpose !== 'email_verify') {
        return res.status(401).json({ error: 'Invalid token purpose.' });
      }

      const row = await pool.query(
        `SELECT * FROM email_verification_tokens
         WHERE emp_id = $1 AND token = $2 AND used = FALSE AND expires_at > NOW()`,
        [decoded.emp_id, token]
      );
      if (row.rows.length === 0) {
        return res.status(401).json({ error: 'Invalid, expired, or already used token.' });
      }

      await pool.query('UPDATE users SET email_verified = TRUE WHERE emp_id = $1', [decoded.emp_id]);
      await pool.query(
        'UPDATE email_verification_tokens SET used = TRUE WHERE emp_id = $1',
        [decoded.emp_id]
      );

      res.json({ success: true, message: 'Email verified successfully.' });
    } catch (err) {
      console.error('verify-email error:', err);
      res.status(500).json({ error: 'Server error during email verification.' });
    }
  });

  // POST /api/auth/resend-verification
  router.post('/resend-verification', authenticate, async (req, res) => {
    try {
      const row = await pool.query(
        `SELECT e.email, e.first_name, u.email_verified
         FROM users u JOIN employees e ON e.emp_id = u.emp_id
         WHERE u.emp_id = $1`,
        [req.user.emp_id]
      );
      if (row.rows.length === 0) return res.status(404).json({ error: 'User not found.' });
      if (row.rows[0].email_verified) {
        return res.json({ success: true, message: 'Email is already verified.' });
      }

      await issueEmailVerification(
        req.user.emp_id,
        row.rows[0].email,
        row.rows[0].first_name
      );
      res.json({ success: true, message: 'Verification email sent.' });
    } catch (err) {
      console.error('resend-verification error:', err);
      res.status(500).json({ error: 'Server error.' });
    }
  });

  // GET /api/auth/mfa/setup — start Google Authenticator enrollment
  router.get('/mfa/setup', authenticate, async (req, res) => {
    try {
      const secret = generateSecret(req.user.emp_id);
      await pool.query(
        `UPDATE users SET mfa_pending_secret = $2, mfa_secret = NULL, mfa_enabled = FALSE
         WHERE emp_id = $1`,
        [req.user.emp_id, secret.base32]
      );

      const qr = await qrDataUrl(secret.otpauth_url);
      res.json({
        qrDataUrl: qr,
        manualEntryKey: secret.base32,
        issuer: secret.issuer,
      });
    } catch (err) {
      console.error('mfa/setup error:', err);
      res.status(500).json({ error: 'Could not start MFA setup.' });
    }
  });

  // POST /api/auth/mfa/enable
  router.post('/mfa/enable', authenticate, async (req, res) => {
    const { code } = req.body;
    if (!code) return res.status(400).json({ error: 'Authenticator code is required.' });

    try {
      const row = await pool.query(
        'SELECT mfa_pending_secret FROM users WHERE emp_id = $1',
        [req.user.emp_id]
      );
      if (!row.rows[0]?.mfa_pending_secret) {
        return res.status(400).json({ error: 'Start MFA setup first.' });
      }
      if (!verifyTotp(row.rows[0].mfa_pending_secret, code)) {
        return res.status(401).json({ error: 'Invalid code. Check your authenticator app and try again.' });
      }

      await pool.query(
        `UPDATE users SET mfa_secret = mfa_pending_secret, mfa_pending_secret = NULL,
         mfa_enabled = TRUE WHERE emp_id = $1`,
        [req.user.emp_id]
      );

      res.json({ success: true, message: 'Authenticator app enabled.' });
    } catch (err) {
      console.error('mfa/enable error:', err);
      res.status(500).json({ error: 'Server error.' });
    }
  });

  // POST /api/auth/mfa/disable
  router.post('/mfa/disable', authenticate, async (req, res) => {
    const { password, code } = req.body;
    if (!password || !code) {
      return res.status(400).json({ error: 'Password and authenticator code are required.' });
    }

    try {
      const row = await pool.query(
        'SELECT password_hash, mfa_secret, mfa_enabled FROM users WHERE emp_id = $1',
        [req.user.emp_id]
      );
      if (!row.rows[0]?.mfa_enabled) {
        return res.status(400).json({ error: 'MFA is not enabled.' });
      }

      const valid = await bcrypt.compare(password, row.rows[0].password_hash);
      if (!valid) return res.status(401).json({ error: 'Incorrect password.' });
      if (!verifyTotp(row.rows[0].mfa_secret, code)) {
        return res.status(401).json({ error: 'Invalid authenticator code.' });
      }

      await pool.query(
        `UPDATE users SET mfa_enabled = FALSE, mfa_secret = NULL, mfa_pending_secret = NULL
         WHERE emp_id = $1`,
        [req.user.emp_id]
      );

      res.json({ success: true, message: 'Authenticator app disabled.' });
    } catch (err) {
      console.error('mfa/disable error:', err);
      res.status(500).json({ error: 'Server error.' });
    }
  });

  // GET /api/auth/mfa/status
  router.get('/mfa/status', authenticate, async (req, res) => {
    try {
      const row = await pool.query(
        `SELECT email_verified, mfa_enabled,
                mfa_pending_secret IS NOT NULL AS mfa_setup_pending
         FROM users WHERE emp_id = $1`,
        [req.user.emp_id]
      );
      if (row.rows.length === 0) return res.status(404).json({ error: 'User not found.' });
      res.json(row.rows[0]);
    } catch (err) {
      res.status(500).json({ error: 'An internal server error occurred.' });
    }
  });
};
