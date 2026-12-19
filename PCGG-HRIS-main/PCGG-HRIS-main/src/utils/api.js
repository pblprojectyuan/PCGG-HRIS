/**
 * API Helper — Centralized fetch wrapper
 * 
 * All API calls go through here. Automatically:
 * - Adds the base URL
 * - Includes the JWT token in headers
 * - Parses JSON responses
 * - Handles errors
 */

// API base URL resolution (in priority order):
//   1. VITE_API_BASE build-time env var — explicit override (e.g. separate API host)
//   2. Relative '/api' — works in production (Express serves the SPA on the same
//      origin) AND in local dev (Vite proxies '/api' -> http://localhost:3001, see
//      vite.config.js). This avoids hardcoding a port/protocol and works over HTTPS.
const API_BASE = import.meta.env.VITE_API_BASE || '/api';
const PDS_COMPLIANCE_CHANGED = 'hris:pds-compliance-changed';
// Every request announces its start and end (detail: { id, phase }), so the
// shell can show a progress bar for slow, user-started requests.
const REQUEST_ACTIVITY = 'hris:request-activity';
let requestSeq = 0;

function trackRequest(promise) {
  if (typeof window === 'undefined' || typeof CustomEvent === 'undefined') return promise;
  const id = ++requestSeq;
  const emit = phase => window.dispatchEvent(new CustomEvent(REQUEST_ACTIVITY, { detail: { id, phase } }));
  emit('start');
  // then(end, end) rather than finally(): never creates an unhandled rejection.
  promise.then(() => emit('end'), () => emit('end'));
  return promise;
}

// ---- Session credential ----
// Same-origin API (the production single-origin deploy and local dev via the
// Vite proxy): the session lives in an HttpOnly cookie set by the server, so
// no script can read it. Only a non-secret "signed in" marker is kept here.
// Cross-origin API (split Vercel/Render deploy): a SameSite=Strict cookie
// cannot travel cross-site, so the bearer token is kept as before.
const SESSION_MARKER = 'cookie-session';
const COOKIE_SESSION = (() => {
  if (!/^https?:\/\//i.test(API_BASE)) return true;
  try { return typeof window !== 'undefined' && new URL(API_BASE).origin === window.location.origin; } catch { return false; }
})();

// Custom header required on cookie-authenticated writes (CSRF defence, see
// server/middleware/session-cookie.js). Harmless on bearer requests.
const CSRF_HEADERS = { 'X-HRIS-Request': '1' };

function getToken() {
  return sessionStorage.getItem('hris_token');
}

// The bearer token to send, or null when the cookie carries the session.
function bearerToken() {
  const token = getToken();
  return token && token !== SESSION_MARKER ? token : null;
}

function authHeaders() {
  const token = bearerToken();
  return { ...CSRF_HEADERS, ...(token ? { Authorization: `Bearer ${token}` } : {}) };
}

function setToken(token) {
  sessionStorage.setItem('hris_token', COOKIE_SESSION ? SESSION_MARKER : token);
}

function clearToken() {
  sessionStorage.removeItem('hris_token');
}

// True while the user is signed in (cookie marker or bearer token present).
function hasSession() {
  return Boolean(getToken());
}

function api(endpoint, options = {}) {
  return trackRequest(apiRequest(endpoint, options));
}

async function apiRequest(endpoint, options = {}) {
  const config = {
    credentials: 'same-origin',
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(),
      ...options.headers,
    },
  };

  // Handle FormData (for file uploads) - don't stringify and remove Content-Type header
  if (config.body instanceof FormData) {
    delete config.headers['Content-Type']; // Let browser set it with boundary
  }
  // Don't stringify body if it's already a string
  else if (config.body && typeof config.body !== 'string') {
    config.body = JSON.stringify(config.body);
  }

  const response = await fetch(`${API_BASE}${endpoint}`, config);

  // Handle 401 — token expired or invalid
  // Skip redirect for the login endpoint itself (wrong password returns 401 too)
  const isAuthFlow = /\/auth\/(login|verify-email)/.test(endpoint);
  if (response.status === 401 && !isAuthFlow) {
    clearToken();
    sessionStorage.removeItem('hris_user');
    window.location.href = '/login';
    throw new Error('Session expired. Please log in again.');
  }

  let data;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      data = await response.json();
    } catch (error) {
      data = {};
    }
  } else {
    const text = await response.text();
    data = text ? { error: text } : {};
  }

  if (!response.ok) {
    const rawMessage = typeof data?.error === 'string' ? data.error : '';
    const cleanMessage = rawMessage
      .replace(/<[^>]*>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    throw new Error(cleanMessage || `API error: ${response.status}` || 'Request failed.');
  }

  if ((config.method === 'PUT' && /^\/employees\/[^/]+$/.test(endpoint)) ||
    (config.method === 'POST' && ['/employees', '/documents/upload'].includes(endpoint)) ||
    (config.method === 'PUT' && /^\/documents\/[^/]+\/archive$/.test(endpoint))) {
    window.dispatchEvent(new Event(PDS_COMPLIANCE_CHANGED));
  }
  return data;
}

/**
 * Binary download helper — same auth + 401 handling as api(), but returns
 * a Blob instead of parsed JSON. For file downloads (templates, documents,
 * exports). Callers create an object URL and trigger the download.
 */
function apiBlob(endpoint, options = {}) {
  return trackRequest(apiBlobRequest(endpoint, options));
}

async function apiBlobRequest(endpoint, options = {}) {
  const response = await fetch(`${API_BASE}${endpoint}`, {
    credentials: 'same-origin',
    ...options,
    headers: {
      ...authHeaders(),
      ...options.headers,
    },
  });

  if (response.status === 401) {
    clearToken();
    sessionStorage.removeItem('hris_user');
    window.location.href = '/login';
    throw new Error('Session expired. Please log in again.');
  }

  if (!response.ok) {
    let message = `API error: ${response.status}`;
    try {
      const data = await response.clone().json();
      if (typeof data?.error === 'string' && data.error) message = data.error;
    } catch { /* non-JSON error body — keep status message */ }
    throw new Error(message);
  }

  return response.blob();
}

async function apiStream(endpoint, options = {}) {
  const response = await fetch(`${API_BASE}${endpoint}`, {
    credentials: 'same-origin',
    ...options,
    headers: {
      ...authHeaders(),
      ...options.headers,
    },
  });
  if (response.status === 401) {
    clearToken();
    sessionStorage.removeItem('hris_user');
    window.location.href = '/login';
    throw new Error('Session expired. Please log in again.');
  }
  return response;
}

/**
 * File upload with progress. fetch() cannot report upload progress, so this one
 * helper uses XMLHttpRequest; it keeps the same auth header, 401 handling, error
 * cleaning and PDS-compliance event as api(). onProgress receives
 * { loaded, total } in bytes as the request body is sent.
 */
function apiUpload(endpoint, body, { method = 'POST', onProgress, headers = {} } = {}) {
  return trackRequest(new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, `${API_BASE}${endpoint}`);
    for (const [name, value] of Object.entries(authHeaders())) xhr.setRequestHeader(name, value);
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
    if (!(body instanceof FormData)) xhr.setRequestHeader('Content-Type', 'application/json');

    if (onProgress && xhr.upload) {
      xhr.upload.onprogress = event => {
        if (event.lengthComputable) onProgress({ loaded: event.loaded, total: event.total });
      };
    }
    xhr.onerror = () => reject(new Error('The upload could not reach the server. Check your connection and try again.'));
    xhr.onabort = () => reject(new Error('The upload was cancelled.'));
    xhr.onload = () => {
      if (xhr.status === 401) {
        clearToken();
        sessionStorage.removeItem('hris_user');
        window.location.href = '/login';
        reject(new Error('Session expired. Please log in again.'));
        return;
      }
      let data = {};
      const contentType = xhr.getResponseHeader('content-type') || '';
      if (contentType.includes('application/json')) {
        try { data = JSON.parse(xhr.responseText || '{}'); } catch { data = {}; }
      } else if (xhr.responseText) {
        data = { error: xhr.responseText };
      }
      if (xhr.status < 200 || xhr.status >= 300) {
        const rawMessage = typeof data?.error === 'string' ? data.error : '';
        const cleanMessage = rawMessage.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
        reject(new Error(cleanMessage || `API error: ${xhr.status}`));
        return;
      }
      if (method === 'POST' && endpoint === '/documents/upload') {
        window.dispatchEvent(new Event(PDS_COMPLIANCE_CHANGED));
      }
      resolve(data);
    };
    xhr.send(body instanceof FormData || typeof body === 'string' ? body : JSON.stringify(body ?? {}));
  }));
}

// Convenience methods
const apiGet = (endpoint, options = {}) => api(endpoint, { ...options, method: 'GET' });

const apiPost = (endpoint, body) => api(endpoint, { method: 'POST', body });

const apiPut = (endpoint, body) => api(endpoint, { method: 'PUT', body });

const apiDelete = (endpoint) => api(endpoint, { method: 'DELETE' });

export { api, apiGet, apiPost, apiPut, apiDelete, apiBlob, apiStream, apiUpload, getToken, setToken, clearToken, hasSession, API_BASE, PDS_COMPLIANCE_CHANGED, REQUEST_ACTIVITY };

/**
 * Format a date value (ISO timestamp or date string) to YYYY-MM-DD
 * PostgreSQL returns dates as ISO timestamps like "2024-11-19T16:00:00.000Z"
 * This normalizes them to simple "2024-11-19" format.
 */
export function formatDate(dateVal) {
  if (!dateVal) return '—';
  const str = String(dateVal);
  // If already YYYY-MM-DD, return as-is
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  // If ISO timestamp, extract the date part
  if (str.includes('T')) return str.split('T')[0];
  return str;
}
