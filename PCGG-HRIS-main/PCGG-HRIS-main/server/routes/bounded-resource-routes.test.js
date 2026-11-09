jest.mock('../db', () => ({ query: jest.fn(), connect: jest.fn() }));
jest.mock('../middleware/auth', () => ({
  authenticate(req, res, next) {
    req.user = { emp_id: 'HR-1', role: 'Super Administrator' };
    next();
  },
  requireRole: () => (req, res, next) => next(),
}));

const express = require('express');
const request = require('supertest');
const pool = require('../db');

const app = express();
app.use(express.json());
for (const route of ['employees', 'attendance', 'payroll', 'audit', 'audit-trail', 'salary-grades']) {
  app.use(`/api/${route}`, require(`./${route}`));
}

const csv = Buffer.from('grade,step,monthly_salary\n1,1,10000\n');
const csvOptions = { filename: 'salary.csv', contentType: 'text/csv' };
const limitedEndpoints = [
  ['/api/employees', 1000],
  ['/api/attendance', 5000],
  ['/api/payroll', 5000],
  ['/api/payroll/archived', 5000],
  ['/api/audit', 10000],
  ['/api/audit-trail?limit=500', 500],
  ['/api/audit-trail/salary-grades?limit=500', 500],
  ['/api/audit-trail/salary-grades/export', 10000],
  ['/api/salary-grades/export', 10000],
];

describe('bounded-resource HTTP contracts (mocked database)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
    pool.query.mockReset().mockResolvedValue({ rows: [] });
    pool.connect.mockReset();
  });

  afterEach(() => jest.restoreAllMocks());

  test.each(limitedEndpoints)('%s rejects overflow as a JSON 413', async (path, maximum) => {
    pool.query.mockResolvedValue({ rows: Array.from({ length: maximum + 1 }, () => ({})) });
    const response = await request(app).get(path);
    expect(response.status).toBe(413);
    expect(response.body).toEqual({ error: expect.any(String), code: 'RESOURCE_LIMIT' });
    expect(response.type).toBe('application/json');
  });

  test.each(limitedEndpoints)('%s logs unexpected errors without exposing them', async path => {
    pool.query.mockRejectedValue(new Error('sensitive database failure'));
    const response = await request(app).get(path);
    expect(response.status).toBe(500);
    expect(response.body).toEqual({ error: 'An internal server error occurred.' });
    expect(console.error).toHaveBeenCalled();
  });

  test.each(['/api/audit-trail', '/api/audit-trail/salary-grades'])(
    '%s rejects invalid pagination with 400 before querying', async path => {
      for (const query of ['limit=501', 'limit=1.5', 'limit=1x', 'offset=-1', 'offset=0.5', 'limit=1&limit=2']) {
        const response = await request(app).get(`${path}?${query}`);
        expect(response.status).toBe(400);
        expect(response.body).toEqual({ error: expect.any(String) });
      }
      expect(pool.query).not.toHaveBeenCalled();
    }
  );

  test.each([
    '/api/employees', '/api/attendance', '/api/payroll', '/api/payroll/archived',
    '/api/audit', '/api/audit-trail', '/api/audit-trail/salary-grades',
  ])('%s preserves successful array responses', async path => {
    const response = await request(app).get(path);
    expect(response.status).toBe(200);
    expect(response.body).toEqual([]);
  });

  function prepareImport() {
    const client = {
      query: jest.fn().mockImplementation(async sql => ({
        rows: String(sql).includes('INSERT INTO salary_grades') ? [{ inserted: true }] : [],
      })),
      release: jest.fn(),
    };
    pool.connect.mockResolvedValue(client);
    return client;
  }

  test.each(['', 'application/octet-stream'])('accepts uppercase CSV extensions with browser MIME %j', async contentType => {
    const client = prepareImport();
    const response = await request(app).post('/api/salary-grades/import').attach('file', csv, {
      filename: 'salary.CSV', contentType,
    });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ success: true, imported: 1, updated: 0, errors: [] });
    expect(client.query).toHaveBeenCalledWith('COMMIT');
  });

  test('uppercase CSV files still pass through content validation', async () => {
    const response = await request(app).post('/api/salary-grades/import').attach('file', Buffer.from('grade,step,monthly_salary\n"unterminated'), {
      filename: 'salary.CSV', contentType: 'application/octet-stream',
    });
    expect(response.status).toBe(400);
    expect(pool.connect).not.toHaveBeenCalled();
  });

  test.each([1048576, 1048577])('enforces the inclusive multipart file byte limit (%i)', async bytes => {
    const buffer = Buffer.concat([csv, Buffer.alloc(bytes - csv.length, '\n')]);
    const client = prepareImport();
    const response = await request(app).post('/api/salary-grades/import').attach('file', buffer, csvOptions);
    if (bytes === 1048576) {
      expect(response.status).toBe(200);
      expect(response.body).toEqual({ success: true, imported: 1, updated: 0, errors: [] });
      expect(client.query).toHaveBeenCalledWith('BEGIN');
      expect(client.query).toHaveBeenCalledWith('COMMIT');
    } else {
      expect(response.status).toBe(413);
      expect(response.body).toEqual({ error: expect.any(String), code: 'RESOURCE_LIMIT' });
      expect(pool.connect).not.toHaveBeenCalled();
    }
  });

  test.each(['extra-file', 'extra-field', 'field-first', 'long-field-name'])(
    'maps multipart %s caps to explicit 413', async kind => {
      let upload = request(app).post('/api/salary-grades/import');
      if (kind === 'field-first') upload = upload.field('extra', 'value');
      upload = upload.attach('file', csv, csvOptions);
      if (kind === 'extra-file') upload = upload.attach('file', csv, csvOptions);
      if (kind === 'extra-field') upload = upload.field('extra', 'value');
      if (kind === 'long-field-name') upload = upload.field('x'.repeat(101), 'value');
      const response = await upload;
      expect(response.status).toBe(413);
      expect(response.body).toEqual({ error: expect.any(String), code: 'RESOURCE_LIMIT' });
      expect(pool.connect).not.toHaveBeenCalled();
    }
  );

  test('rejects a missing file and invalid file type with 400', async () => {
    const missing = await request(app).post('/api/salary-grades/import');
    const invalid = await request(app).post('/api/salary-grades/import').attach('file', csv, {
      filename: 'salary.txt', contentType: 'text/plain',
    });
    expect(missing.status).toBe(400);
    expect(invalid.status).toBe(400);
    expect(pool.connect).not.toHaveBeenCalled();
  });

  test('rejects malformed multipart data with 400', async () => {
    const response = await request(app).post('/api/salary-grades/import')
      .set('Content-Type', 'multipart/form-data; boundary=broken')
      .send('--broken\r\nContent-Disposition: form-data; name="file"; filename="salary.csv"\r\nContent-Type: text/csv\r\n\r\ngrade');
    expect(response.status).toBe(400);
    expect(pool.connect).not.toHaveBeenCalled();
  });

  test.each([
    ['rows', Buffer.from('grade,step,monthly_salary\n' + '1,1,10000\n'.repeat(1001))],
    ['record', Buffer.from('grade,step,monthly_salary,note\n1,1,10000,' + 'x'.repeat(16375) + '\n')],
  ])('propagates the service CSV %s bound with 413', async (_label, buffer) => {
    const response = await request(app).post('/api/salary-grades/import').attach('file', buffer, csvOptions);
    expect(response.status).toBe(413);
    expect(response.body).toEqual({ error: expect.any(String), code: 'RESOURCE_LIMIT' });
    expect(pool.connect).not.toHaveBeenCalled();
  });

  test('logs unexpected import errors and keeps 500 messages generic', async () => {
    pool.connect.mockRejectedValue(new Error('sensitive connection failure'));
    const response = await request(app).post('/api/salary-grades/import').attach('file', csv, csvOptions);
    expect(response.status).toBe(500);
    expect(response.body).toEqual({ error: 'An internal server error occurred.' });
    expect(console.error).toHaveBeenCalled();
  });
});
