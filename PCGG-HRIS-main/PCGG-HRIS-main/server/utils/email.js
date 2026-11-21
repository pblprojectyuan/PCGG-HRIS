/**
 * Email Service — PCGG HRIS
 * Uses a configurable SMTP relay or a Google Apps Script HTTPS endpoint.
 *
 * Configuration via environment variables:
 *   SMTP_HOST, SMTP_PORT, SMTP_TLS — relay host, port and tls/starttls mode
 *   SMTP_USER, SMTP_PASS — relay credentials (optional for trusted relays)
 *   SMTP_FROM — authorized sender address
 *   EMAIL_TRANSPORT — smtp (default) or apps-script
 *   APPS_SCRIPT_MAIL_URL, APPS_SCRIPT_MAIL_SECRET — web app URL and shared secret
 *   APP_URL   — Base URL of the app (e.g. http://192.168.1.7:3000)
 */
const nodemailer = require('nodemailer');
const axios = require('axios');

const transportMode = process.env.EMAIL_TRANSPORT || 'smtp';
if (!['smtp', 'apps-script'].includes(transportMode)) {
  throw new Error('EMAIL_TRANSPORT must be smtp or apps-script.');
}
let transporter;
let appsScriptUrl;
if (transportMode === 'smtp') {
  const smtpMode = process.env.SMTP_TLS || 'starttls';
  if (!['tls', 'starttls', 'none'].includes(smtpMode)) {
    throw new Error('SMTP_TLS must be tls, starttls, or none.');
  }
  const smtpPort = Number(process.env.SMTP_PORT || (smtpMode === 'tls' ? 465 : 587));
  if (!Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535) {
    throw new Error('SMTP_PORT must be a valid port number.');
  }
  if (Boolean(process.env.SMTP_USER) !== Boolean(process.env.SMTP_PASS)) {
    throw new Error('SMTP_USER and SMTP_PASS must be configured together.');
  }
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: smtpPort,
    secure: smtpMode === 'tls',
    requireTLS: smtpMode === 'starttls',
    ...(smtpMode === 'none' ? { ignoreTLS: true } : {}),
    ...(process.env.SMTP_USER ? {
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    } : {}),
  });

  transporter.verify((err) => {
    if (err) {
      console.warn('[Email] SMTP connection failed:', err.message);
      console.warn('[Email] Password reset emails will not be sent until SMTP is configured.');
    } else {
      console.log('[Email] SMTP ready — using', process.env.SMTP_USER);
    }
  });
} else {
  try {
    appsScriptUrl = new URL(process.env.APPS_SCRIPT_MAIL_URL);
  } catch {
    throw new Error('APPS_SCRIPT_MAIL_URL must be a valid Google Apps Script web app URL.');
  }
  if (appsScriptUrl.protocol !== 'https:' || appsScriptUrl.hostname !== 'script.google.com' ||
      appsScriptUrl.port || appsScriptUrl.username || appsScriptUrl.password ||
      appsScriptUrl.search || appsScriptUrl.hash ||
      !/^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(appsScriptUrl.pathname)) {
    throw new Error('APPS_SCRIPT_MAIL_URL must be a valid Google Apps Script web app URL.');
  }
  if (!process.env.APPS_SCRIPT_MAIL_SECRET) {
    throw new Error('APPS_SCRIPT_MAIL_SECRET is required for Apps Script email.');
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────────
const APP_URL  = process.env.APP_URL  || 'http://localhost:3000';
const FROM     = process.env.SMTP_FROM || process.env.SMTP_USER || '';

async function sendMail(message) {
  if (transportMode === 'smtp') return transporter.sendMail(message);

  try {
    const options = { timeout: 15000, maxRedirects: 0, maxContentLength: 65536,
      validateStatus: status => status >= 200 && status < 400 };
    let response = await axios.post(appsScriptUrl.href, {
      secret: process.env.APPS_SCRIPT_MAIL_SECRET,
      to: message.to, subject: message.subject, text: message.text, html: message.html,
    }, options);
    if (response.status === 302 || response.status === 303) {
      const redirect = new URL(response.headers.location);
      if (redirect.protocol !== 'https:' || redirect.hostname !== 'script.googleusercontent.com' ||
          redirect.port || redirect.username || redirect.password) {
        throw new Error('Invalid response redirect.');
      }
      response = await axios.get(redirect.href, options);
    }
    if (response.status !== 200 || response.data?.ok !== true) {
      throw new Error('The email endpoint did not confirm sending.');
    }
  } catch {
    throw new Error('Apps Script email sending failed. Check the endpoint, secret, authorization and Google quota.');
  }
}

// Escape user-supplied values before embedding them in HTML email bodies.
function escHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Send a password reset email.
 *
 * @param {string} toEmail     — Recipient email address
 * @param {string} firstName   — Recipient's first name (for personalisation)
 * @param {string} resetToken  — JWT reset token
 * @returns {Promise<void>}
 */
async function sendPasswordResetEmail(toEmail, firstName, resetToken) {
  const resetLink = `${APP_URL}/password-reset?token=${encodeURIComponent(resetToken)}`;

  const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Password Reset — PCGG HRIS</title>
</head>
<body style="margin:0;padding:0;background:#DEDFE9;font-family:'Segoe UI',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#DEDFE9;padding:32px 0;">
    <tr>
      <td align="center">
        <table width="520" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 2px 12px rgba(0,0,0,0.08);">

          <!-- Header -->
          <tr>
            <td style="background:linear-gradient(180deg,#0A1F33 0%,#0F2F4F 100%);padding:32px 40px;text-align:center;">
              <p style="color:#94A3B8;font-size:12px;margin:0 0 8px;letter-spacing:2px;text-transform:uppercase;">Presidential Commission on Good Government</p>
              <h1 style="color:#FFFFFF;font-size:22px;font-weight:800;margin:0 0 4px;">PCGG HRIS</h1>
              <p style="color:#94A3B8;font-size:12px;margin:0;">Human Resources Information System</p>
              <div style="width:40px;height:3px;background:#D9B12E;border-radius:2px;margin:16px auto 0;"></div>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding:36px 40px;">
              <h2 style="color:#0F2F4F;font-size:18px;font-weight:700;margin:0 0 8px;">Password Reset Request</h2>
              <p style="color:#475569;font-size:14px;line-height:1.6;margin:0 0 24px;">
                Hello <strong>${escHtml(firstName)}</strong>,<br><br>
                We received a request to reset your PCGG HRIS password. Click the button below to set a new password, or copy the token and use it on the HRIS system. This link is valid for <strong>1 hour</strong>.
              </p>

              <!-- CTA Button -->
              <table width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td align="center" style="padding:8px 0 20px;">
                    <a href="${resetLink}"
                       style="display:inline-block;background:#D9B12E;color:#0A1F33;font-size:15px;font-weight:700;text-decoration:none;padding:13px 36px;border-radius:8px;letter-spacing:0.02em;">
                      Reset My Password
                    </a>
                  </td>
                </tr>
              </table>

              <!-- Note for LAN users -->
              <div style="background:#e0f2fe;border-left:3px solid #0369a1;border-radius:4px;padding:12px 16px;margin-bottom:20px;">
                <p style="color:#0c4a6e;font-size:12px;margin:0;line-height:1.5;">
                  <strong>Note:</strong> The button above only works when you are connected to the PCGG office network. If you are outside the office, copy the <strong>Reset Token</strong> below and enter it manually on the HRIS login page → Forgot Password.
                </p>
              </div>

              <!-- Token for manual entry -->
              <p style="color:#64748B;font-size:12px;margin:0 0 6px;font-weight:600;">Your Reset Token (valid for 1 hour):</p>
              <p style="background:#f1f5f9;border-radius:6px;padding:10px 14px;font-size:11px;color:#0F2F4F;word-break:break-all;margin:0 0 24px;font-family:monospace;font-weight:600;letter-spacing:0.03em;">
                ${resetToken}
              </p>

              <!-- Security note -->
              <div style="background:#fef3c7;border-left:3px solid #D9B12E;border-radius:4px;padding:12px 16px;">
                <p style="color:#92400e;font-size:12px;margin:0;line-height:1.5;">
                  <strong>Security notice:</strong> If you did not request a password reset, please ignore this email. Your password will not change unless you click the link above.
                </p>
              </div>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background:#f8fafc;padding:20px 40px;border-top:1px solid #e2e8f0;text-align:center;">
              <p style="color:#94A3B8;font-size:11px;margin:0;">
                © ${new Date().getFullYear()} Presidential Commission on Good Government<br>
                21st &amp; 22nd Floors, JMT Corporate Condominium, Ortigas Center, Pasig City
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `.trim();

  const text = `
PCGG HRIS — Password Reset

Hello ${firstName},

We received a request to reset your PCGG HRIS password.

If you are on the office network, click this link to reset your password (valid for 1 hour):
${resetLink}

If you are outside the office network, copy the token below and enter it manually
on the HRIS login page → Forgot Password → "I already have a reset token":

Reset Token: ${resetToken}

This token expires in 1 hour.

If you did not request a password reset, please ignore this email.

— PCGG Human Resources Information System
  `.trim();

  await sendMail({
    from: FROM,
    to: toEmail,
    subject: 'PCGG HRIS — Password Reset Request',
    text,
    html,
  });
}

/**
 * Send email address verification link.
 */
async function sendEmailVerificationEmail(toEmail, firstName, verifyToken) {
  const verifyLink = `${APP_URL}/verify-email?token=${encodeURIComponent(verifyToken)}`;

  const html = `
<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Verify Email — PCGG HRIS</title></head>
<body style="margin:0;padding:32px 0;background:#DEDFE9;font-family:'Segoe UI',Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
    <table width="520" style="background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 2px 12px rgba(0,0,0,0.08);">
      <tr><td style="background:#0F2F4F;padding:28px 40px;text-align:center;">
        <h1 style="color:#fff;font-size:20px;margin:0;">PCGG HRIS</h1>
        <p style="color:#94A3B8;font-size:12px;margin:8px 0 0;">Verify your email address</p>
      </td></tr>
      <tr><td style="padding:32px 40px;">
        <p style="color:#475569;font-size:14px;line-height:1.6;">Hello <strong>${escHtml(firstName)}</strong>,</p>
        <p style="color:#475569;font-size:14px;line-height:1.6;">Please confirm your email to activate full access to the HRIS. This link expires in <strong>24 hours</strong>.</p>
        <p style="text-align:center;margin:24px 0;">
          <a href="${verifyLink}" style="display:inline-block;background:#D9B12E;color:#0A1F33;font-weight:700;text-decoration:none;padding:12px 32px;border-radius:8px;">Verify Email</a>
        </p>
        <p style="color:#64748B;font-size:11px;word-break:break-all;font-family:monospace;">${verifyToken}</p>
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`.trim();

  const text = `Hello ${firstName},\n\nVerify your PCGG HRIS email (24h):\n${verifyLink}\n\nToken: ${verifyToken}\n`;

  await sendMail({
    from: FROM,
    to: toEmail,
    subject: 'PCGG HRIS — Verify Your Email Address',
    text,
    html,
  });
}

async function sendPasswordVerificationCode(toEmail, firstName, code, purpose) {
  const action = purpose === 'reset' ? 'reset your password' : 'change your password';
  await sendMail({
    from: FROM,
    to: toEmail,
    subject: 'PCGG HRIS - Password verification code',
    text: `Hello ${firstName},\n\nYour code to ${action} is ${code}. It expires in 15 minutes. Do not share it.\n\nIf you did not request this, contact HR.`,
    html: `<p>Hello ${escHtml(firstName)},</p><p>Your code to ${action} is <strong>${code}</strong>. It expires in 15 minutes. Do not share it.</p><p>If you did not request this, contact HR.</p>`,
  });
}

module.exports = { sendPasswordResetEmail, sendEmailVerificationEmail, sendPasswordVerificationCode };
