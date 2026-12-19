const { devOnlyRefusal } = require('./dev-only-guard');

test('allows local dummy databases', () => {
  expect(devOnlyRefusal('seed.js', { DATABASE_URL: 'postgresql://u:p@localhost:5432/pcgg_hris_local' })).toBeNull();
  expect(devOnlyRefusal('seed.js', { DATABASE_URL: 'postgresql://u:p@127.0.0.1/x' })).toBeNull();
  expect(devOnlyRefusal('seed.js', {})).toBeNull();
});

test('refuses production and remote databases unless this exact script is allowed', () => {
  expect(devOnlyRefusal('seed.js', { NODE_ENV: 'production' })).toMatch(/production/);
  expect(devOnlyRefusal('seed.js', { DATABASE_URL: 'postgresql://u:p@ep-x.neon.tech/db' })).toMatch(/non-local host \(ep-x\.neon\.tech\)/);
  expect(devOnlyRefusal('seed.js', { NODE_ENV: 'production', HRIS_ALLOW_DEV_SCRIPT: 'seed.js' })).toBeNull();
  expect(devOnlyRefusal('seed.js', { NODE_ENV: 'production', HRIS_ALLOW_DEV_SCRIPT: 'other.js' })).toMatch(/production/);
});
