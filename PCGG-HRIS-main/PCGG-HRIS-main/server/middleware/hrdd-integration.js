/**
 * HRDD Integration Auth Middleware
 *
 * Verifies inbound webhook calls from the external HRDD leave/CTO system
 * using a shared API key rather than a user JWT — this is a service-to-service
 * call, there is no logged-in HRIS user on the other end.
 *
 * Expected header: X-HRDD-Api-Key: <key>
 * Configure the expected key via the HRDD_API_KEY environment variable.
 */
const crypto = require('crypto');
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env') });

function verifyHrddApiKey(req, res, next) {
  const expected = process.env.HRDD_API_KEY;
  if (!expected) {
    console.error('[HRDD Integration] HRDD_API_KEY is not configured on the server.');
    return res.status(503).json({ error: 'HRDD integration is not configured.' });
  }

  const provided = req.headers['x-hrdd-api-key'];
  if (!provided) {
    return res.status(401).json({ error: 'Missing X-HRDD-Api-Key header.' });
  }

  // Constant-time comparison to avoid leaking the key via response-time
  // differences. Buffers must match in length before comparing, since
  // timingSafeEqual throws on mismatched lengths.
  const providedBuf = Buffer.from(provided);
  const expectedBuf = Buffer.from(expected);
  const valid =
    providedBuf.length === expectedBuf.length &&
    crypto.timingSafeEqual(providedBuf, expectedBuf);

  if (!valid) {
    return res.status(401).json({ error: 'Invalid API key.' });
  }

  next();
}

module.exports = { verifyHrddApiKey };
