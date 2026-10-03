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
  const { emp_id, password } = req.body;

  if (!emp_id || !password) {
    return res.status(400).json({ success: false, error: 'Employee ID and password are required.' });
  }

  try {
    // Get user and employee info in one query (JOIN)
    const result = await pool.query(
      `SELECT u.emp_id, u.password_hash, u.role, u.is_active,
              u.email_verified, u.mfa_enabled, u.mfa_secret,
              e.first_name, e.last_name, e.email, e.department, e.position, 
              e.status, e.salary, e.biometric_id, e.date_hired
       FROM users u
       JOIN employees e ON u.emp_id = e.emp_id
       WHERE u.emp_id = $1`,
      [emp_id]
    );

    if (result.rows.length === 0) {
      console.warn(`[Auth] Failed login — unknown emp_id: ${emp_id} from ${req.ip}`);
      return res.status(401).json({ success: false, error: 'Invalid Employee ID or password.' });
    }

    const user = result.rows[0];

    // Check if user is active
    if (!user.is_active || user.status === 'Inactive') {
      return res.status(401).json({ success: false, error: 'Account is inactive. Contact HR.' });
    }

    // Verify password with bcrypt
    const validPassword = await bcrypt.compare(password, user.password_hash);
    if (!validPassword) {
      console.warn(`[Auth] Failed login — bad password for ${emp_id} from ${req.ip}`);
      return res.status(401).json({ success: false, error: 'Invalid Employee ID or password.' });
    }

    // MFA challenge (Google Authenticator / TOTP)
    if (user.mfa_enabled && user.mfa_secret) {
      const mfaToken = signMfaChallengeToken(user.emp_id);
      return res.json({
        success: true,
        mfaRequired: true,
        mfaToken,
        email: user.email,
      });
    }

    const token = signSessionToken(user.emp_id, user.role);
    const profile = await fetchUserProfile(user.emp_id);

    await pool.query('UPDATE users SET last_login = NOW() WHERE emp_id = $1', [emp_id]);

    try {
      await pool.query(
        `INSERT INTO audit_trail 
         (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [
          emp_id,
          'USER_LOGIN',
          'user',
          emp_id,
          JSON.stringify({
            ip_address: req.ip || req.connection.remoteAddress,
            user_agent: req.headers['user-agent'],
            mfa: false,
          }),
          emp_id,
        ]
      );
    } catch (auditError) {
      console.error('Error logging audit trail:', auditError);
    }

    const emailVerificationRequired = profile ? !profile.email_verified : false;
    res.json({
      success: true,
      token,
      user: profile,
      emailVerificationRequired,
    });

  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ success: false, error: 'Server error during login.' });
  }
});

// GET /api/auth/me — Get current user from token
router.get('/me', authenticate, async (req, res) => {
  try {
    const profile = await fetchUserProfile(req.user.emp_id);
    if (!profile) return res.status(404).json({ error: 'User not found.' });
    res.json(profile);
  } catch (err) {
    console.error('Auth/me error:', err);
    res.status(500).json({ error: 'Server error.' });
  }
});

// POST /api/auth/request-reset — Request password reset
router.post('/request-reset', resetLimiter, validateResetRequest, async (req, res) => {
  const { emp_id, email } = req.body;

  if (!emp_id || !email) {
    return res.status(400).json({ error: 'Employee ID and email are required.' });
  }

  // Always respond identically whether or not the emp_id/email pair exists —
  // a different response lets an attacker enumerate valid accounts.
  const GENERIC_RESPONSE = {
    success: true,
    message: 'If the Employee ID and email match our records, password reset instructions have been sent to that email.',
  };

  try {
    // Verify employee exists and email matches
    const result = await pool.query(
      `SELECT e.emp_id, e.first_name, e.last_name, e.email, u.is_active
       FROM employees e
       JOIN users u ON e.emp_id = u.emp_id
       WHERE e.emp_id = $1 AND LOWER(e.email) = LOWER($2)`,
      [emp_id, email]
    );

    if (result.rows.length === 0) {
      return res.json(GENERIC_RESPONSE);
    }

    const user = result.rows[0];

    if (!user.is_active) {
      return res.json(GENERIC_RESPONSE);
    }

    // Generate reset token (valid for 1 hour)
    const resetToken = jwt.sign(
      { emp_id: user.emp_id, purpose: 'password_reset' },
      JWT_SECRET,
      { algorithm: 'HS256', expiresIn: '1h' }
    );

    // Store reset token in database
    await pool.query(
      `INSERT INTO password_reset_tokens (emp_id, token, expires_at)
       VALUES ($1, $2, NOW() + INTERVAL '1 hour')
       ON CONFLICT (emp_id) DO UPDATE SET
         token = EXCLUDED.token,
         expires_at = EXCLUDED.expires_at,
         used = FALSE`,
      [user.emp_id, resetToken]
    );

    // Send password reset email with the token link
    try {
      await sendPasswordResetEmail(user.email, user.first_name, resetToken);
    } catch (emailErr) {
      console.error('[Auth] Failed to send reset email:', emailErr.message);
      // Don't expose email failure to the client — the token is still valid in the DB
      // HR can retrieve it manually if needed
    }

    res.json(GENERIC_RESPONSE);

  } catch (err) {
    console.error('Request reset error:', err);
    res.status(500).json({ error: 'Server error during password reset request.' });
  }
});

// POST /api/auth/reset-password — Reset password with token
router.post('/reset-password', validateNewPassword, async (req, res) => {
  const { token, new_password } = req.body;

  if (!token || !new_password) {
    return res.status(400).json({ error: 'Token and new password are required.' });
  }

  if (new_password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
  }

  try {
    // Verify token
    let decoded;
    try {
      decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
    } catch (err) {
      return res.status(401).json({ error: 'Invalid or expired reset token.' });
    }

    if (decoded.purpose !== 'password_reset') {
      return res.status(401).json({ error: 'Invalid token purpose.' });
    }

    // Check if token exists and is not used
    const tokenResult = await pool.query(
      `SELECT * FROM password_reset_tokens 
       WHERE emp_id = $1 AND token = $2 AND used = FALSE AND expires_at > NOW()`,
      [decoded.emp_id, token]
    );

    if (tokenResult.rows.length === 0) {
      return res.status(401).json({ error: 'Invalid, expired, or already used reset token.' });
    }

    // Hash new password
    const hashedPassword = await bcrypt.hash(new_password, 12);

    // Update password
    await pool.query(
      'UPDATE users SET password_hash = $1 WHERE emp_id = $2',
      [hashedPassword, decoded.emp_id]
    );

    // Mark token as used
    await pool.query(
      'UPDATE password_reset_tokens SET used = TRUE WHERE emp_id = $1 AND token = $2',
      [decoded.emp_id, token]
    );

    res.json({
      success: true,
      message: 'Password has been reset successfully. You can now login with your new password.'
    });

  } catch (err) {
    console.error('Reset password error:', err);
    res.status(500).json({ error: 'Server error during password reset.' });
  }
});

// POST /api/auth/change-password — Logged-in user changes their own password
router.post('/change-password', authenticate, async (req, res) => {
  const { current_password, new_password } = req.body;

  if (!current_password || !new_password) {
    return res.status(400).json({ error: 'Current password and new password are required.' });
  }
  if (new_password.length < 8) {
    return res.status(400).json({ error: 'New password must be at least 8 characters long.' });
  }
  if (new_password.length > 128) {
    return res.status(400).json({ error: 'New password must not exceed 128 characters.' });
  }
  if (current_password === new_password) {
    return res.status(400).json({ error: 'New password must be different from your current password.' });
  }

  try {
    // Get current password hash
    const result = await pool.query(
      'SELECT password_hash FROM users WHERE emp_id = $1',
      [req.user.emp_id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'User not found.' });
    }

    // Verify current password
    const valid = await bcrypt.compare(current_password, result.rows[0].password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Current password is incorrect.' });
    }

    // Hash and save new password
    const hashed = await bcrypt.hash(new_password, 12);
    await pool.query('UPDATE users SET password_hash = $1 WHERE emp_id = $2', [hashed, req.user.emp_id]);

    // Audit log
    try {
      await pool.query(
        `INSERT INTO audit_trail (emp_id, action, entity_type, entity_id, details, performed_by, created_at)
         VALUES ($1, 'PASSWORD_CHANGED', 'user', $1, $2, $1, NOW())`,
        [req.user.emp_id, JSON.stringify({ method: 'self_service' })]
      );
    } catch { /* non-fatal */ }

    res.json({ success: true, message: 'Password changed successfully.' });
  } catch (err) {
    console.error('Change password error:', err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  }
});

require('./auth-mfa')(router);

module.exports = router;

