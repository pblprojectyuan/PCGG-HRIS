/**
 * CrossChex Cloud Integration Auth Middleware
 *
 * Verifies inbound webhook calls from Anviz CrossChex Cloud using a shared
 * secret rather than a user JWT — this is a service-to-service call, there
 * is no logged-in HRIS user on the other end.
 *
 * Configure the expected secret via the CROSSCHEX_WEBHOOK_SECRET env var.
 *
 * The exact mechanism CrossChex uses to authenticate webhook deliveries is
 * not yet verified against a live account (community docs are unclear), so
 * the secret is accepted from several HEADER placements — tighten this to the
 * real mechanism once observed in crosschex_webhook_log:
 *   - Header  X-CrossChex-Secret: <secret>
 *   - Header  X-Api-Key: <secret>
 *   - Header  Authorization: Bearer <secret>
 *
 * Secrets are never accepted from the URL query or the request body
 * (AGENTS.md §7.1): query secrets land in proxy/server access logs.
 */
const crypto = require('crypto');
const { previousSecret } = require('../utils/secret-rotation');
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });

function extractProvidedSecret(req) {
  const h = req.headers;
  if (h['x-crosschex-secret']) return h['x-crosschex-secret'];
  if (h['x-api-key']) return h['x-api-key'];
  const auth = h['authorization'];
  if (auth && /^Bearer\s+/i.test(auth)) return auth.replace(/^Bearer\s+/i, '').trim();
  return null;
}

function verifyCrosschexWebhook(req, res, next) {
  const expected = process.env.CROSSCHEX_WEBHOOK_SECRET;
  if (!expected) {
    console.error('[CrossChex Integration] CROSSCHEX_WEBHOOK_SECRET is not configured on the server.');
    return res.status(503).json({ error: 'CrossChex integration is not configured.' });
  }

  let previous;
  try {
    previous = previousSecret('CROSSCHEX_WEBHOOK');
  } catch {
    console.error('[CrossChex Integration] Invalid webhook secret rotation configuration.');
    return res.status(503).json({ error: 'CrossChex integration is not configured.' });
  }
  const provided = extractProvidedSecret(req);
  if (!provided) {
    return res.status(401).json({ error: 'Missing CrossChex webhook secret.' });
  }

  // Constant-time comparison to avoid leaking the secret via response-time
  // differences. Buffers must match in length before comparing, since
  // timingSafeEqual throws on mismatched lengths.
  const providedBuf = Buffer.from(String(provided));
  const valid = [expected, previous].filter(Boolean).map(secret => {
    const expectedBuf = Buffer.from(secret);
    return providedBuf.length === expectedBuf.length && crypto.timingSafeEqual(providedBuf, expectedBuf);
  }).some(Boolean);

  if (!valid) {
    return res.status(401).json({ error: 'Invalid webhook secret.' });
  }

  next();
}

// verifyCrosschexWebhook is the 3.5 spec name (AGENTS.md §4). The
// verifyCrosschexSecret alias remains for callers written against the
// earlier implementation.
module.exports = { verifyCrosschexWebhook, verifyCrosschexSecret: verifyCrosschexWebhook };
