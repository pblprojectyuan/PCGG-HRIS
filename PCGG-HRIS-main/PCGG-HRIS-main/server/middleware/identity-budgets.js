const express = require('express');
const jwt = require('../utils/rotating-jwt');
const { ipKeyGenerator } = require('express-rate-limit');
const { getRateLimitRegistry } = require('./rate-limits');

function createIdentityBudgets(registry = getRateLimitRegistry(), jwtSecret = process.env.JWT_SECRET) {
  const loginMessage = { success: false, error: 'Too many login attempts. Please wait 15 minutes before trying again.' };
  const resetMessage = { error: 'Too many password reset requests. Please wait 1 hour before trying again.' };
  const mfaMessage = { success: false, error: 'Too many MFA attempts. Try again later.' };
  const ingress = registry.limiter('identity-ingress', { limit: 60 });
  const ipLimits = new Map([
    ['/login', registry.limiter('login-ip', { windowMs: 900000, limit: 10, skipSuccessfulRequests: true, message: loginMessage })],
    ['/request-reset', registry.limiter('reset-ip', { windowMs: 3600000, limit: 5, message: resetMessage })],
    ['/login/mfa-verify', registry.limiter('mfa-ip', { windowMs: 900000, limit: 20, message: mfaMessage })],
  ]);
  const json = express.json({ limit: '32kb' });
  const bodyGuard = [
    ingress,
    (req, res, next) => {
      const pathname = req.path.replace(/\/+$/, '').toLowerCase();
      const limiter = req.method === 'POST' && ipLimits.get(pathname);
      return limiter ? limiter(req, res, next) : next();
    },
    json,
  ];
  const employeeKey = req => registry.subjectKey(req.body.emp_id);
  const verifiedKey = (field, purpose) => req => {
    const token = req.body && req.body[field];
    if (typeof token === 'string') {
      try {
        const decoded = jwt.verify(token, jwtSecret, { algorithms: ['HS256'] });
        if (decoded.purpose === purpose && typeof decoded.emp_id === 'string') {
          return registry.subjectKey(decoded.emp_id);
        }
      } catch (error) {
        if (!(error instanceof jwt.JsonWebTokenError)) throw error;
      }
    }
    return `invalid:${ipKeyGenerator(req.ip)}`;
  };
  return {
    bodyGuard,
    login: registry.limiter('login-account', { windowMs: 900000, limit: 30, keyGenerator: employeeKey, message: loginMessage }),
    resetRequest: registry.limiter('reset-account', { windowMs: 3600000, limit: 3, keyGenerator: employeeKey, message: resetMessage }),
    resetPassword: registry.limiter('reset-token-account', { windowMs: 900000, limit: 5, keyGenerator: verifiedKey('token', 'password_reset') }),
    mfa: registry.limiter('mfa-account', { windowMs: 900000, limit: 20, keyGenerator: verifiedKey('mfaToken', 'mfa_challenge'), message: mfaMessage }),
    verifyEmail: registry.limiter('verify-email-account', { windowMs: 900000, limit: 20, keyGenerator: verifiedKey('token', 'email_verify') }),
    sensitiveAction: registry.limiter('identity-action', { limit: 5, keyGenerator: req => registry.subjectKey(req.user.emp_id) }),
    resend: registry.limiter('verification-resend', { windowMs: 3600000, limit: 3, keyGenerator: req => registry.subjectKey(req.user.emp_id) }),
  };
}

let budgets;
function getIdentityBudgets() {
  if (!budgets) budgets = createIdentityBudgets();
  return budgets;
}

module.exports = { createIdentityBudgets, getIdentityBudgets };
