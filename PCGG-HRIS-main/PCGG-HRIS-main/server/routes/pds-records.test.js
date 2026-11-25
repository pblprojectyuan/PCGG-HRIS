jest.mock('../db', () => ({ query: jest.fn() }));
jest.mock('../middleware/auth', () => ({
  authenticate: (req, res, next) => { req.user = { emp_id: 'HR-1', role: 'Super Administrator' }; next(); },
  requireRole: () => (req, res, next) => next(),
}));
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const request = require('supertest');
const pool = require('../db');
const router = require('./pds-records');

const app = express();
app.use('/api/pds-records', router);
const template = fs.readFileSync(path.resolve(__dirname, '../../docs/file_formats/CS-Form-No.-212-Revised-2026-Personal-Data-Sheet-PDS (1).xlsx'));
const binaryParser = (response, callback) => {
  const chunks = [];
  response.on('data', chunk => chunks.push(chunk));
  response.on('end', () => callback(null, Buffer.concat(chunks)));
};

beforeEach(() => pool.query.mockReset());

test('dry-run extracts the document but does not touch PostgreSQL', async () => {
  const response = await request(app).post('/api/pds-records/import?dry_run=true')
    .attach('file', template, { filename: 'blank-pds.xlsx', contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({ dry_run: true, data: { form: 'CS Form 212 (Revised 2026)' } });
  expect(pool.query).not.toHaveBeenCalled();
});

test('import hashes and upserts only parsed JSON, never workbook bytes', async () => {
  pool.query.mockResolvedValue({ rows: [{ id: '1', source_sha256: crypto.createHash('sha256').update(template).digest('hex') }] });
  const response = await request(app).post('/api/pds-records/import')
    .attach('file', template, { filename: 'blank-pds.xlsx', contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({ dry_run: false, record: { id: '1' } });
  const [sql, params] = pool.query.mock.calls[0];
  expect(sql).toContain('ON CONFLICT (source_sha256) DO UPDATE');
  expect(params[0]).toBe(JSON.stringify({ form: 'CS Form 212 (Revised 2026)' }));
  expect(params[0]).not.toContain('PK');
  expect(params[1]).toBe(crypto.createHash('sha256').update(template).digest('hex'));
  expect(Buffer.compare(params[3], template)).toBe(0);
});

test('rejects non-XLSX uploads', async () => {
  const response = await request(app).post('/api/pds-records/import')
    .attach('file', Buffer.from('not a workbook'), { filename: 'form.csv', contentType: 'text/csv' });
  expect(response.status).toBe(400);
  expect(response.body.error).toMatch(/\.xlsx/);
  expect(pool.query).not.toHaveBeenCalled();
});

test('fetches a record by id and returns 404 for absent data', async () => {
  pool.query.mockResolvedValueOnce({ rows: [{ id: '9', data: { form: 'CS Form 212 (Revised 2026)' } }] })
    .mockResolvedValueOnce({ rows: [] });
  expect((await request(app).get('/api/pds-records/9')).body.data.form).toBe('CS Form 212 (Revised 2026)');
  expect((await request(app).get('/api/pds-records/10')).status).toBe(404);
});

test('lists linked PDS record metadata for an employee', async () => {
  pool.query.mockResolvedValue({ rows: [{ id: '42', source_name: 'pds.xlsx', imported_at: '2026-11-15' }] });
  const response = await request(app).get('/api/pds-records/employee/EMP-1');
  expect(response.status).toBe(200);
  expect(response.body).toEqual([{ id: '42', source_name: 'pds.xlsx', imported_at: '2026-11-15' }]);
  expect(pool.query.mock.calls[0][1]).toEqual(['EMP-1']);
});

test('downloads the retained source workbook byte-for-byte as an XLSX', async () => {
  pool.query.mockResolvedValue({ rows: [{
    id: '9', emp_id: 'EMP-1', source_name: 'filed-pds.xlsx', source_xlsx: template,
  }] });

  const response = await request(app).get('/api/pds-records/9/source.xlsx')
    .buffer(true)
    .parse(binaryParser);

  expect(response.status).toBe(200);
  expect(response.headers['content-type']).toMatch(/application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet/);
  expect(response.headers['content-disposition']).toContain('filed-pds.xlsx');
  expect(Buffer.compare(response.body, template)).toBe(0);
});

test('returns a clear not-found response when an older record has no source workbook', async () => {
  pool.query.mockResolvedValue({ rows: [{
    id: '9', emp_id: 'EMP-1', source_name: 'filed-pds.xlsx', source_xlsx: null,
  }] });

  const response = await request(app).get('/api/pds-records/9/source.xlsx');

  expect(response.status).toBe(404);
  expect(response.body.error).toMatch(/original PDS workbook is unavailable/i);
});
