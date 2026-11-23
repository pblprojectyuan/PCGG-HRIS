const fs = require('fs');
const path = require('path');
const express = require('express');
const request = require('supertest');
const { createAttachmentUpload } = require('./attachment-upload');
const { ANNOUNCEMENT_FILE_TYPES, DTR_FILE_TYPES, MAX_FILE_SIZE } = require('./document-file-rules');
const { createDocumentStorage } = require('./document-storage');
const multer = require('multer');

const fixtures = {
  '.pdf': Buffer.from('%PDF-1.7'),
  '.png': Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  '.jpg': Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  '.jpeg': Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  '.doc': Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
  '.docx': Buffer.from([0x50, 0x4b, 0x03, 0x04]),
  '.xls': Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
  '.xlsx': Buffer.from([0x50, 0x4b, 0x03, 0x04]),
};

describe('attachment uploads', () => {
  let base;
  let app;
  let accepted;

  beforeEach(async () => {
    base = await fs.promises.mkdtemp(path.join(__dirname, '.attachment-test-'));
    app = express();
    accepted = jest.fn(file => ({ mimetype: file.mimetype, filename: file.filename }));
    for (const [kind, fileTypes, maxFileSize] of [
      ['announcements', ANNOUNCEMENT_FILE_TYPES, 10 * 1024 * 1024],
      ['dtr', DTR_FILE_TYPES, MAX_FILE_SIZE],
    ]) {
      const upload = createAttachmentUpload({
        directory: path.join(base, kind), fileTypes, maxFileSize,
        invalidTypeMessage: 'Invalid file type.',
      });
      app.post(`/${kind}`, upload.single('file'), (req, res) => res.json(accepted(req.file)));
    }
    app.use((err, req, res, next) => res.status(400).json({ error: err.message, code: err.code }));
  });

  afterEach(async () => {
    await fs.promises.rm(base, { recursive: true, force: true });
  });

  test.each([
    ...Object.keys(ANNOUNCEMENT_FILE_TYPES).map(extension => ['announcements', extension]),
    ...Object.keys(DTR_FILE_TYPES).map(extension => ['dtr', extension]),
  ])('%s accepts valid %s with generic, empty or incorrect browser MIME and normalizes it', async (kind, extension) => {
    const types = kind === 'dtr' ? DTR_FILE_TYPES : ANNOUNCEMENT_FILE_TYPES;
    for (const contentType of ['', 'application/octet-stream', 'text/plain']) {
      const result = await request(app).post(`/${kind}`).attach('file', fixtures[extension], {
        filename: `scan${extension.toUpperCase()}`, contentType,
      });
      expect(result.status).toBe(200);
      expect(result.body.mimetype).toBe(types[extension].mime);
      const saved = path.join(base, kind, result.body.filename);
      expect(await fs.promises.readFile(saved)).toEqual(fixtures[extension]);
    }
  });

  test.each(['announcements', 'dtr'])('%s rejects forged MIME, signature mismatches and truncated content, cleaning disk', async kind => {
    for (const [filename, buffer, contentType] of [
      ['scan.pdf', Buffer.from('not a PDF'), 'application/pdf'],
      ['scan.png', fixtures['.pdf'], 'image/png'],
      ['scan.pdf', Buffer.from('%PD'), 'application/octet-stream'],
      ['scan.pdf', Buffer.alloc(0), 'application/pdf'],
      ['script.exe', fixtures['.pdf'], 'application/pdf'],
      ['scan', fixtures['.pdf'], 'application/pdf'],
    ]) {
      const result = await request(app).post(`/${kind}`).attach('file', buffer, { filename, contentType });
      expect(result.status).toBe(400);
      expect(result.body.error).toContain('Invalid file type');
    }
    expect(accepted).not.toHaveBeenCalled();
    expect(await fs.promises.readdir(path.join(base, kind))).toEqual([]);
  });

  test.each(['.doc', '.docx', '.xls', '.xlsx'])('DTR still rejects %s even with valid content', async extension => {
    const result = await request(app).post('/dtr').attach('file', fixtures[extension], {
      filename: `scan${extension}`, contentType: 'application/pdf',
    });
    expect(result.status).toBe(400);
    expect(accepted).not.toHaveBeenCalled();
  });

  test.each([['announcements', 10], ['dtr', 10]])('%s enforces its %s MB limit and cleans rejected files', async (kind, size) => {
    const buffer = Buffer.alloc(size * 1024 * 1024 + 1);
    fixtures['.pdf'].copy(buffer);
    const result = await request(app).post(`/${kind}`).attach('file', buffer, {
      filename: 'scan.pdf', contentType: 'application/octet-stream',
    });
    expect(result.status).toBe(400);
    expect(result.body.code).toBe('LIMIT_FILE_SIZE');
    expect(accepted).not.toHaveBeenCalled();
    expect(await fs.promises.readdir(path.join(base, kind))).toEqual([]);
  });

  test('an explicitly empty browser MIME is ignored before content validation', async () => {
    const upload = createAttachmentUpload({
      directory: path.join(base, 'empty-mime'), fileTypes: DTR_FILE_TYPES, maxFileSize: 1024,
      invalidTypeMessage: 'Invalid file type.',
    });
    const header = Buffer.from(
      '--test-boundary\r\nContent-Disposition: form-data; name="file"; filename="scan.pdf"\r\nContent-Type: \r\n\r\n'
    );
    const body = Buffer.concat([header, fixtures['.pdf'], Buffer.from('\r\n--test-boundary--\r\n')]);
    const emptyApp = express();
    emptyApp.post('/', upload.single('file'), (req, res) => res.json({ mimetype: req.file.mimetype }));
    const result = await request(emptyApp).post('/').set('Content-Type', 'multipart/form-data; boundary=test-boundary').send(body);
    expect(result.status).toBe(200);
    expect(result.body.mimetype).toBe('application/pdf');
  });

  test('document staging receives the first upload on a nonexistent storage root', async () => {
    const storage = createDocumentStorage({ rootDir: path.join(base, 'fresh-documents') });
    const upload = multer({
      storage: multer.diskStorage({
        destination: (req, file, cb) => storage.ensureIncomingDir().then(directory => cb(null, directory), cb),
        filename: (req, file, cb) => cb(null, 'first-file'),
      }),
    });
    const documentApp = express();
    documentApp.post('/', upload.single('file'), (req, res) => res.json({ path: req.file.path }));
    const result = await request(documentApp).post('/').attach('file', fixtures['.pdf'], 'scan.pdf');
    expect(result.status).toBe(200);
    expect(result.body.path).toBe(path.join(storage.incomingDir(), 'first-file'));
    expect(await fs.promises.readFile(result.body.path)).toEqual(fixtures['.pdf']);
  });
});
