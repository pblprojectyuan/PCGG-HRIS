function integerSetting(env, name, fallback, min, max) {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  if (!/^\d+$/.test(String(raw))) throw new Error(`${name} must be an integer.`);
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be between ${min} and ${max}.`);
  }
  return value;
}

function capacityError() {
  const error = new Error('Service capacity is temporarily exhausted. Please try again.');
  error.status = 503;
  error.code = 'UNAVAILABLE';
  return error;
}

module.exports = { integerSetting, capacityError };
