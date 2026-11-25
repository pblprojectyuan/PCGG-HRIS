const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const request = require('supertest');
const { MAX_FILE_SIZE } = require('../modules/compliance-records/document-file-rules');

let mockUploadDirectory;
jest.mock('../db', () => ({}));
jest.mock('../middleware/auth', () => ({
  authenticate: (req, res, next) => { req.user = { emp_id: 'EMP-TEST', role: 'Regular Employee' }; next(); },
  requireRole: () => (req, res, next) => next(),
}));
jest.mock('../modules/attendance/dtr-correction-service', () => ({
  createDtrCorrectionService: () => ({
    attachSupportingDocument: async (user, id, filename) => ({ filename }),
  }),
}));
jest.mock('../modules/compliance-records/attachment-upload', () => ({
  createAttachmentUpload: options => jest.requireActual('../modules/compliance-records/attachment-upload')
    .createAttachmentUpload({ ...options, directory: mockUploadDirectory }),
}));

let app;
beforeAll(() => {
  mockUploadDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'dtr-upload-test-'));
  app = express();
  app.use('/dtr-corrections', require('./dtr-corrections'));
});
afterAll(() => fs.rmSync(mockUploadDirectory, { recursive: true, force: true }));

test.each([5 * 1024 * 1024 + 1, MAX_FILE_SIZE])('accepts a valid PDF of %i bytes', async size => {
  const buffer = Buffer.alloc(size);
  Buffer.from('%PDF-1.7').copy(buffer);
  const response = await request(app).post('/dtr-corrections/1/upload').attach('file', buffer, 'evidence.pdf');
  expect(response.status).toBe(200);
  expect((await fs.promises.stat(path.join(mockUploadDirectory, response.body.filename))).size).toBe(size);
});

test('rejects files larger than 10 MiB and cleans up the upload', async () => {
  const buffer = Buffer.alloc(MAX_FILE_SIZE + 1);
  Buffer.from('%PDF-1.7').copy(buffer);
  const before = await fs.promises.readdir(mockUploadDirectory);
  const response = await request(app).post('/dtr-corrections/1/upload').attach('file', buffer, 'large.pdf');
  expect(response.status).toBe(400);
  expect(response.body.error).toBe('File size must not exceed 10 MB.');
  expect(await fs.promises.readdir(mockUploadDirectory)).toEqual(before);
});

test.each([
  ['fake.jpg', Buffer.from('%PDF-1.7')],
  ['unsupported.doc', Buffer.from([0xd0, 0xcf, 0x11, 0xe0])],
  ['empty.png', Buffer.alloc(0)],
])('rejects unsupported, mismatched and empty files (%s)', async (filename, buffer) => {
  const response = await request(app).post('/dtr-corrections/1/upload').attach('file', buffer, filename);
  expect(response.status).toBe(400);
  expect(response.body.error).toContain('Invalid file type');
});
