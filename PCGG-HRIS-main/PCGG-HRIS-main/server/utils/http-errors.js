/**
 * Shared route error mapping (audit B-05). Services throw errors with a
 * `.status`; 4xx messages are safe to show, anything else is logged here and
 * answered with the generic 500 message (never err.message — conformance 6).
 */
const INTERNAL_MESSAGE = 'An internal server error occurred.';

function sendError(res, err, label = 'Request') {
  const status = Number.isInteger(err?.status) ? err.status : 500;
  // status < 500 here, so err.status is an integer 4xx: its message is safe to show.
  if (status < 500) return res.status(err.status).json({ error: err.message });
  console.error(`${label} error:`, err);
  return res.status(500).json({ error: INTERNAL_MESSAGE });
}

module.exports = { sendError, INTERNAL_MESSAGE };
