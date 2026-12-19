/**
 * Guard for dev-only seed/reset scripts (security rules: "seed scripts lacking
 * a production guard"). Call at the very top of a script:
 *
 *   require('./utils/dev-only-guard').assertDevOnly(module, __filename)
 *
 * When the script is run directly (not imported by a test), it refuses to run
 * if NODE_ENV=production or DATABASE_URL points anywhere but a local database,
 * unless HRIS_ALLOW_DEV_SCRIPT names this exact script (deliberate override).
 * No SQL here; it only inspects the environment.
 */
const path = require('path');

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', 'db', 'host.docker.internal']);

function databaseHost(url) {
  if (!url) return null;
  try { return new URL(url).hostname; } catch { return 'unparseable'; }
}

function devOnlyRefusal(scriptName, env = process.env) {
  if (env.HRIS_ALLOW_DEV_SCRIPT === scriptName) return null;
  if (env.NODE_ENV === 'production') return 'NODE_ENV is production';
  const host = databaseHost(env.DATABASE_URL);
  if (host && !LOCAL_HOSTS.has(host)) return `DATABASE_URL points at a non-local host (${host})`;
  return null;
}

function assertDevOnly(callerModule, filename) {
  if (require.main !== callerModule) return; // imported (e.g. by a test): do nothing
  require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });
  const scriptName = path.basename(filename);
  const reason = devOnlyRefusal(scriptName);
  if (reason) {
    console.error(`[dev-only] Refusing to run ${scriptName}: ${reason}.`);
    console.error('[dev-only] Seed/reset scripts are for the dummy database only (AGENTS.md §6).');
    console.error(`[dev-only] To override deliberately: HRIS_ALLOW_DEV_SCRIPT=${scriptName}`);
    process.exit(1);
  }
}

module.exports = { assertDevOnly, devOnlyRefusal, LOCAL_HOSTS };
