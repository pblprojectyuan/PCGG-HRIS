jest.mock('dotenv', () => ({ config: jest.fn() }));

const fs = require('fs');

const pdsMigrations = [
  'add-pds-compliance-deadlines.sql',
  'add-pds-xlsx-import-source.sql',
  'add-pds-records.sql',
  'add-pds-source-workbook.sql',
  'relax-pds-tin-range.sql',
  'link-pds-records-to-employees.sql',
];

const originalSetting = process.env.PDS_MIGRATIONS_MANAGED_EXTERNALLY;

afterEach(() => {
  if (originalSetting === undefined) delete process.env.PDS_MIGRATIONS_MANAGED_EXTERNALLY;
  else process.env.PDS_MIGRATIONS_MANAGED_EXTERNALLY = originalSetting;
  jest.restoreAllMocks();
  jest.resetModules();
});

async function bootDatabase(setting) {
  if (setting === undefined) delete process.env.PDS_MIGRATIONS_MANAGED_EXTERNALLY;
  else process.env.PDS_MIGRATIONS_MANAGED_EXTERNALLY = setting;
  const reads = [];
  const readFileSync = fs.readFileSync;
  jest.spyOn(fs, 'readFileSync').mockImplementation((file, ...args) => {
    if (!String(file).endsWith('.sql')) return readFileSync(file, ...args);
    reads.push(require('path').basename(file));
    return 'SELECT 1';
  });
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.doMock('pg', () => ({
    types: { setTypeParser: jest.fn() },
    Pool: class {
      constructor(options) { this.options = options; }
      on() {}
      async query() { return { rows: [{ now: '2026-11-24' }] }; }
      async end() {}
    },
  }));
  const pool = require('./db');
  await pool.ready;
  return reads;
}

test('externally managed PDS migrations are skipped without disabling other migrations', async () => {
  const reads = await bootDatabase('true');
  expect(reads.filter(file => pdsMigrations.includes(file))).toEqual([]);
  expect(reads).toEqual(expect.arrayContaining(['add-live-refresh.sql', 'add-qmodsim-observations.sql']));
  expect(console.log).toHaveBeenCalledWith(
    '[DB] Migration managed externally: add-pds-compliance-deadlines.sql'
  );
});

test.each([undefined, 'false'])('PDS migrations still run by default or when explicitly enabled (%s)', async setting => {
  const reads = await bootDatabase(setting);
  expect(reads.filter(file => pdsMigrations.includes(file))).toEqual(pdsMigrations);
});
