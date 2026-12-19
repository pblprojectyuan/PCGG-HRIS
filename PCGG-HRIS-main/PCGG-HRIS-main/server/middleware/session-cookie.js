/**
 * Browser session cookie (audit 2026-12-19 S-04).
 *
 * The session JWT is also delivered as an HttpOnly cookie so page scripts can
 * never read it (an XSS bug cannot steal the session). Bearer tokens still
 * work for API clients and for split-origin deployments.
 *
 * CSRF: the cookie is SameSite=Strict, and any state-changing request that is
 * authenticated by the cookie must also carry the custom header
 * `X-HRIS-Request: 1`. Browsers only let a cross-site page add a custom header
 * after a CORS preflight, which the CORS allow-list refuses — the OWASP
 * "custom request header" defence.
 */
const SESSION_COOKIE = 'hris_session';
const CSRF_HEADER = 'x-hris-request';
const SESSION_MAX_AGE_SECONDS = 8 * 60 * 60; // matches signSessionToken expiresIn: '8h'
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function secureCookies(env = process.env) {
  return env.NODE_ENV === 'production' || env.FORCE_HTTPS === 'true';
}

function serializeCookie(value, maxAgeSeconds, env = process.env) {
  const parts = [
    `${SESSION_COOKIE}=${value}`,
    'Path=/api',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (secureCookies(env)) parts.push('Secure');
  return parts.join('; ');
}

function setSessionCookie(res, token, env = process.env) {
  res.append('Set-Cookie', serializeCookie(token, SESSION_MAX_AGE_SECONDS, env));
}

function clearSessionCookie(res, env = process.env) {
  res.append('Set-Cookie', serializeCookie('', 0, env));
}

// Minimal parser: only the one cookie we need, no dependency.
function readSessionCookie(req) {
  const header = req.headers?.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    if (part.slice(0, index).trim() === SESSION_COOKIE) {
      const value = part.slice(index + 1).trim();
      return value || null;
    }
  }
  return null;
}

function passesCsrfCheck(req) {
  return SAFE_METHODS.has(req.method) || req.headers?.[CSRF_HEADER] === '1';
}

module.exports = {
  SESSION_COOKIE, CSRF_HEADER, SESSION_MAX_AGE_SECONDS,
  setSessionCookie, clearSessionCookie, readSessionCookie, passesCsrfCheck, serializeCookie,
};
