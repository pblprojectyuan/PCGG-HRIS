const MAX_OVERLAP_MS = 24 * 60 * 60 * 1000;

function previousSecret(prefix, env = process.env, now = Date.now()) {
  const secret = env[`${prefix}_PREVIOUS_SECRET`];
  const until = env[`${prefix}_PREVIOUS_SECRET_VALID_UNTIL`];
  if (!secret && !until) return null;
  const expires = typeof until === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(until)
    ? Date.parse(until) : NaN;
  if (!secret || !Number.isFinite(expires) || expires > now + MAX_OVERLAP_MS) {
    throw new Error(`${prefix} rotation requires a previous secret and an explicit expiry within 24 hours.`);
  }
  return expires > now ? secret : null;
}

module.exports = { previousSecret };
