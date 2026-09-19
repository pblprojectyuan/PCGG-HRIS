/**
 * TOTP helpers — compatible with Google Authenticator, Microsoft Authenticator, etc.
 */
const speakeasy = require('speakeasy');
const QRCode = require('qrcode');

const ISSUER = process.env.MFA_ISSUER || 'PCGG HRIS';

function generateSecret(empId) {
  return speakeasy.generateSecret({
    name: `${ISSUER} (${empId})`,
    issuer: ISSUER,
    length: 32,
  });
}

function verifyTotp(secret, token) {
  if (!secret || !token) return false;
  const code = String(token).replace(/\s/g, '');
  return speakeasy.totp.verify({
    secret,
    encoding: 'base32',
    token: code,
    window: 1,
  });
}

async function qrDataUrl(otpauthUrl) {
  return QRCode.toDataURL(otpauthUrl, { margin: 2, width: 220 });
}

module.exports = { generateSecret, verifyTotp, qrDataUrl, ISSUER };
