// Every migration registered for startup must exist on disk, and every
// registered file must be listed once. A missing file is logged and skipped in
// development, but stops a production boot when MIGRATIONS_FAIL_FAST=true and
// leaves the schema behind otherwise (this broke the Render deploy once).
const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.join(__dirname, 'db.js'), 'utf8');
const block = source.slice(source.indexOf('STARTUP_MIGRATIONS = ['), source.indexOf('];', source.indexOf('STARTUP_MIGRATIONS = [')));
const registered = [...block.matchAll(/^\s*'([^']+\.sql)'/gm)].map(match => match[1]);

test('the startup migration list is not empty', () => {
  expect(registered.length).toBeGreaterThan(20);
});

test('every registered startup migration has a file', () => {
  const missing = registered.filter(file => !fs.existsSync(path.join(__dirname, 'migrations', file)));
  expect(missing).toEqual([]);
});

test('no migration is registered twice', () => {
  expect(registered.filter((file, index) => registered.indexOf(file) !== index)).toEqual([]);
});
