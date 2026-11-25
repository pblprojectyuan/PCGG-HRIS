const fs = require('fs');
const os = require('os');
const path = require('path');
const sharp = require('sharp');
const { createProfilePhotoService } = require('./profile-photo-service');
const { createDocumentStorage } = require('../compliance-records/document-storage');

let root;
let storage;
let state;
let working;
let failOn;
let client;
let pool;
let service;
let png;

beforeAll(async () => {
  png = await sharp({ create: { width: 1024, height: 768, channels: 3, background: '#123456' } }).png().toBuffer();
});
beforeEach(async () => {
  root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'hris-profile-photo-'));
  storage = createDocumentStorage({ rootDir: root });
  state = [];
  failOn = null;
  client = { release: jest.fn(), query: jest.fn(async (sql, values = []) => {
    if (failOn && sql.includes(failOn)) throw new Error('Test database failure');
    if (sql === 'BEGIN') { working = state.map(row => ({ ...row })); return { rows: [] }; }
    if (sql === 'COMMIT') { state = working; return { rows: [] }; }
    if (sql === 'ROLLBACK') return { rows: [] };
    if (sql.startsWith('SELECT emp_id FROM users')) return { rows: [{ emp_id: values[0] }] };
    if (sql.startsWith('UPDATE profile_photos')) {
      working.filter(row => row.emp_id === values[0] && !row.archived_at).forEach(row => { row.archived_at = new Date(); row.archived_by = values[0]; });
      return { rows: [] };
    }
    if (sql.includes('INSERT INTO profile_photos')) {
      const row = { id: values[0], emp_id: values[1], filepath: values[2], uploaded_at: new Date(), archived_at: null };
      working.push(row);
      return { rows: [row] };
    }
    return { rows: [] };
  }) };
  pool = {
    connect: jest.fn().mockResolvedValue(client),
    query: jest.fn(async (sql, values) => ({ rows: state.filter(row => row.emp_id === values[0] && !row.archived_at) })),
  };
  service = createProfilePhotoService({ pool, storage });
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
  await fs.promises.rm(root, { recursive: true, force: true });
  jest.restoreAllMocks();
});

test('normalizes a real PNG to a private JPEG, persists metadata and retains replaced photos', async () => {
  const first = await service.save('EMP-1', { originalname: 'face.PNG', mimetype: 'application/octet-stream', buffer: png });
  const firstPath = await service.getImage('EMP-1');
  const image = await sharp(firstPath).metadata();
  expect(image).toMatchObject({ format: 'jpeg', width: 512, height: 512 });
  expect(image.exif).toBeUndefined();
  const second = await service.save('EMP-1', { originalname: 'new.png', buffer: png });
  expect(second.photo.id).not.toBe(first.photo.id);
  expect(state[0]).toMatchObject({ archived_by: 'EMP-1' });
  expect(state[0].archived_at).toBeInstanceOf(Date);
  expect(await fs.promises.stat(firstPath)).toBeTruthy();
  expect(await service.getMetadata('EMP-1')).toEqual(second);
  expect(await service.getMetadata('EMP-OTHER')).toEqual({ photo: null });
  expect(client.query.mock.calls.some(([sql]) => sql.includes('FOR UPDATE'))).toBe(true);
  expect(client.query.mock.calls.filter(([sql]) => sql.includes('INSERT INTO audit_trail'))).toHaveLength(2);
});

test('no photo is a normal metadata state; image reads remain owned and unavailable files are explicit', async () => {
  expect(await service.getMetadata('EMP-1')).toEqual({ photo: null });
  await expect(service.getImage('EMP-1')).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
  await service.save('EMP-1', { originalname: 'photo.png', buffer: png });
  await expect(service.getImage('EMP-OTHER')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  state[0].filepath = '../outside.jpg';
  await expect(service.getImage('EMP-1')).rejects.toMatchObject({ code: 'FILE_MISSING' });
});

test.each([
  ['photo.jpg', Buffer.from('not a photo')],
  ['photo.svg', Buffer.from('<svg></svg>')],
  ['photo.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
  ['photo.png', Buffer.alloc(0)],
])('rejects invalid %s before writing files or opening a transaction', async (originalname, buffer) => {
  await expect(service.save('EMP-1', { originalname, buffer })).rejects.toMatchObject({ status: 400 });
  expect(pool.connect).not.toHaveBeenCalled();
  expect(await fs.promises.readdir(root)).toEqual([]);
});

test('accepts exactly 2 MiB and rejects a single byte more', async () => {
  const jpeg = await sharp(png).jpeg().toBuffer();
  const exact = Buffer.alloc(2 * 1024 * 1024);
  jpeg.copy(exact);
  await expect(service.save('EMP-1', { originalname: 'photo.jpg', buffer: exact })).resolves.toHaveProperty('photo.id');
  await expect(service.save('EMP-1', { originalname: 'photo.jpg', buffer: Buffer.concat([exact, Buffer.from([0])]) }))
    .rejects.toMatchObject({ status: 413, code: 'RESOURCE_LIMIT' });
});

test('enforces the decoded-pixel budget', async () => {
  const image = await sharp({ create: { width: 4096, height: 4096, channels: 3, background: '#123456' } }).png().toBuffer();
  await expect(service.save('EMP-1', { originalname: 'photo.png', buffer: image }))
    .rejects.toMatchObject({ status: 413, code: 'RESOURCE_LIMIT' });
  expect(pool.connect).not.toHaveBeenCalled();
});

test('failed auditing rolls back the replacement and removes only the uncommitted new file', async () => {
  await service.save('EMP-1', { originalname: 'photo.png', buffer: png });
  const original = await service.getImage('EMP-1');
  failOn = 'INSERT INTO audit_trail';
  await expect(service.save('EMP-1', { originalname: 'new.png', buffer: png })).rejects.toThrow('Test database failure');
  expect(await service.getImage('EMP-1')).toBe(original);
  expect(await fs.promises.readdir(path.dirname(original))).toEqual([path.basename(original)]);
  expect(client.query).toHaveBeenCalledWith('ROLLBACK');
});

test('an uncertain COMMIT never deletes the potentially committed photo', async () => {
  failOn = 'COMMIT';
  await expect(service.save('EMP-1', { originalname: 'photo.png', buffer: png })).rejects.toThrow('Test database failure');
  const uploaded = working[0];
  expect(await fs.promises.stat(storage.resolve(uploaded.filepath))).toBeTruthy();
  expect(client.release).toHaveBeenCalledTimes(1);
});
