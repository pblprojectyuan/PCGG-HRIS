const fs = require('fs');
const path = require('path');

const MODULES_DIR = path.join(__dirname, 'modules');

// Known cross-module imports, recorded when the DDD migration started
// (docs/architecture/DDD-MODULAR-MONOLITH.md). The list may only shrink:
// replace an entry with an event or an injected port, then delete it here.
const ALLOWED_CROSS_MODULE_IMPORTS = new Set([
  'communications/announcement-service.js -> compliance-records/document-file-rules',
  'core-hr/dashboard-updates-service.js -> compliance-records/pds-proof-rules',
  'core-hr/employee-provisioning-service.js -> compliance-records/pds-compliance-service',
  'core-hr/employee-lifecycle-service.js -> identity/account-roles',
  'core-hr/employee-provisioning-service.js -> identity/account-roles',
  'core-hr/employee-update-service.js -> identity/account-roles',
  'core-hr/employment-actions-service.js -> identity/account-roles',
  'core-hr/employment-actions-service.js -> identity/identity-service',
  'events/live-refresh.js -> identity/session-security-service',
  'identity/profile-photo-service.js -> compliance-records/document-file-rules',
  'integrations/crosschex-integration-service.js -> attendance/punch-ingestion-service',
]);

// Modules reaching into the HTTP middleware layer invert the dependency
// direction. Existing cases are tolerated; new ones are not.
const ALLOWED_MIDDLEWARE_IMPORTS = new Set([
  'attendance/attendance-service.js',
  'compensation/deduction-service.js',
  'compensation/earning-service.js',
  'compliance-records/document-service.js',
  'compliance-records/pds-compliance-service.js',
  'core-hr/dashboard-updates-service.js',
  'core-hr/employee-directory-service.js',
]);

function sourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return entry.name.endsWith('.js') && !entry.name.endsWith('.test.js') ? [full] : [];
  });
}

function requires(file) {
  const source = fs.readFileSync(file, 'utf8');
  return [...source.matchAll(/require\(\s*['"](\.[^'"]+)['"]\s*\)/g)].map(match => match[1]);
}

const posix = value => value.split(path.sep).join('/');
const files = sourceFiles(MODULES_DIR);

describe('module boundaries', () => {
  test('modules import another module only through the recorded allowlist', () => {
    const found = [];
    for (const file of files) {
      const from = posix(path.relative(MODULES_DIR, file));
      for (const target of requires(file)) {
        const resolved = path.resolve(path.dirname(file), target);
        const relative = path.relative(MODULES_DIR, resolved);
        if (relative.startsWith('..')) continue;
        const [fromModule] = from.split('/');
        const [toModule] = posix(relative).split('/');
        if (fromModule !== toModule) found.push(`${from} -> ${posix(relative)}`);
      }
    }
    expect(found.filter(edge => !ALLOWED_CROSS_MODULE_IMPORTS.has(edge))).toEqual([]);
  });

  test('the allowlist contains no stale entries', () => {
    const present = new Set();
    for (const file of files) {
      const from = posix(path.relative(MODULES_DIR, file));
      for (const target of requires(file)) {
        const relative = posix(path.relative(MODULES_DIR, path.resolve(path.dirname(file), target)));
        present.add(`${from} -> ${relative}`);
      }
    }
    expect([...ALLOWED_CROSS_MODULE_IMPORTS].filter(edge => !present.has(edge))).toEqual([]);
  });

  test('modules never import the database pool', () => {
    const offenders = files.filter(file => requires(file).some(target => /(^|\/)db(\.js)?$/.test(target)));
    expect(offenders.map(file => posix(path.relative(MODULES_DIR, file)))).toEqual([]);
  });

  test('modules do not add new dependencies on the HTTP middleware layer', () => {
    const offenders = files
      .filter(file => requires(file).some(target => /(^|\/)middleware\//.test(target)))
      .map(file => posix(path.relative(MODULES_DIR, file)))
      .filter(file => !ALLOWED_MIDDLEWARE_IMPORTS.has(file));
    expect(offenders).toEqual([]);
  });
});
