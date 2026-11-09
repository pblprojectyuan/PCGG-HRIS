const fs = require('fs');
const path = require('path');
const { createDocumentStorage } = require('./document-storage');

describe('document storage', () => {
  let root;
  let outside;
  let storage;

  beforeEach(async () => {
    const base = await fs.promises.mkdtemp(path.join(__dirname, '.pcgg-doc-test-'));
    root = path.join(base, 'documents');
    outside = path.join(base, 'outside.txt');
    await fs.promises.mkdir(root, { recursive: true });
    await fs.promises.writeFile(outside, 'secret');
    storage = createDocumentStorage({ rootDir: root });
  });

  afterEach(async () => {
    await fs.promises.rm(path.dirname(root), { recursive: true, force: true });
  });

  test('builds predictable per-employee subfolder paths', () => {
    expect(storage.folderPath('PCGG-2024-001', 2)).toBe('employees/PCGG-2024-001/subfolder-2');
  });

  test('rejects unsafe employee ids and slots', () => {
    for (const empId of ['../x', 'a/b', 'a\\b', '', ' ', 'a b', '.hidden', 'x'.repeat(21)]) {
      expect(() => storage.folderPath(empId, 1)).toThrow('Invalid employee ID.');
    }
    for (const slot of [0, -1, 1.5, NaN, '1']) {
      expect(() => storage.folderPath('EMP-1', slot)).toThrow('Invalid subfolder.');
    }
  });

  test('resolve keeps paths inside the root', () => {
    expect(storage.resolve('employees/EMP-1/subfolder-1/a.pdf')).toBe(path.join(root, 'employees', 'EMP-1', 'subfolder-1', 'a.pdf'));
    expect(storage.resolve('legacy-name.pdf')).toBe(path.join(root, 'legacy-name.pdf'));
    for (const bad of ['../outside.txt', 'employees/../../outside.txt', outside, '', null, undefined, '..', '.']) {
      expect(storage.resolve(bad)).toBeNull();
    }
  });

  test('save moves a temp file into employees/<id>/subfolder-<n>/ and creates folders', async () => {
    const temp = path.join(root, 'incoming-file');
    await fs.promises.writeFile(temp, '%PDF-1.7 content');

    const relative = await storage.save(temp, 'EMP-1', 3, 'abc-report.pdf');

    expect(relative).toBe('employees/EMP-1/subfolder-3/abc-report.pdf');
    expect(await fs.promises.readFile(path.join(root, relative), 'utf8')).toBe('%PDF-1.7 content');
    expect(fs.existsSync(temp)).toBe(false);
    expect(await storage.exists(relative)).toBe(true);
  });

  test('save never overwrites an existing file and rejects names with separators', async () => {
    const temp = path.join(root, 'incoming-file');
    await fs.promises.writeFile(temp, 'one');
    await storage.save(temp, 'EMP-1', 1, 'same.pdf');
    await fs.promises.writeFile(temp, 'two');

    await expect(storage.save(temp, 'EMP-1', 1, 'same.pdf')).rejects.toMatchObject({ status: 409 });
    await expect(storage.save(temp, 'EMP-1', 1, '../same.pdf')).rejects.toMatchObject({ status: 400 });
    expect(await fs.promises.readFile(path.join(root, 'employees/EMP-1/subfolder-1/same.pdf'), 'utf8')).toBe('one');
  });

  test('ensureFolder creates the subfolder directory', async () => {
    await storage.ensureFolder('EMP-2', 4);
    expect((await fs.promises.stat(path.join(root, 'employees', 'EMP-2', 'subfolder-4'))).isDirectory()).toBe(true);
  });

  test('move relocates a legacy file and refuses paths outside the root', async () => {
    await fs.promises.writeFile(path.join(root, 'legacy.pdf'), 'legacy');

    await storage.move('legacy.pdf', 'employees/EMP-1/subfolder-1/9-legacy.pdf');

    expect(await storage.exists('legacy.pdf')).toBe(false);
    expect(await storage.exists('employees/EMP-1/subfolder-1/9-legacy.pdf')).toBe(true);
    await expect(storage.move('../outside.txt', 'employees/EMP-1/subfolder-1/x.txt')).rejects.toMatchObject({ status: 400 });
    expect(fs.existsSync(outside)).toBe(true);
  });

  test('exists is false for missing files, directories and escaped paths', async () => {
    await storage.ensureFolder('EMP-1', 1);
    expect(await storage.exists('missing.pdf')).toBe(false);
    expect(await storage.exists('employees/EMP-1/subfolder-1')).toBe(false);
    expect(await storage.exists('../outside.txt')).toBe(false);
  });

  test('readHeader returns only the leading bytes', async () => {
    await fs.promises.writeFile(path.join(root, 'f.bin'), Buffer.from('%PDF-1.7 and more'));
    expect((await storage.readHeader(path.join(root, 'f.bin'), 5)).toString()).toBe('%PDF-');
    await fs.promises.writeFile(path.join(root, 'tiny.bin'), 'ab');
    expect((await storage.readHeader(path.join(root, 'tiny.bin'), 8)).length).toBe(2);
  });

  test('discard removes rejected temp files and ignores missing ones', async () => {
    const temp = path.join(root, 'tmp-file');
    await fs.promises.writeFile(temp, 'x');
    await storage.discard(temp);
    await storage.discard(temp);
    await storage.discard(undefined);
    expect(fs.existsSync(temp)).toBe(false);

    await storage.discardStored('../outside.txt');
    expect(fs.existsSync(outside)).toBe(true);
  });

  test('incomingDir is private to the storage root', () => {
    expect(storage.incomingDir()).toBe(path.join(root, '.incoming'));
  });

  test('creates an incoming directory on a fresh root and recreates it if removed', async () => {
    await fs.promises.rm(root, { recursive: true, force: true });
    expect(await storage.ensureIncomingDir()).toBe(path.join(root, '.incoming'));
    expect((await fs.promises.stat(storage.incomingDir())).isDirectory()).toBe(true);
    await Promise.all([storage.ensureIncomingDir(), storage.ensureIncomingDir()]);
    await fs.promises.rm(storage.incomingDir(), { recursive: true });
    await storage.ensureIncomingDir();
    expect((await fs.promises.stat(storage.incomingDir())).isDirectory()).toBe(true);
  });

  test('reports incoming directory creation errors', async () => {
    await fs.promises.writeFile(storage.incomingDir(), 'not a directory');
    await expect(storage.ensureIncomingDir()).rejects.toHaveProperty('code');
  });
});
