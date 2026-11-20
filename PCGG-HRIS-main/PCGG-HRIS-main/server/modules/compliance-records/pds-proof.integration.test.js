const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const express = require('express');
const request = require('supertest');
const { Client } = require('pg');

let mockClient;
let mockRoot;
const mockPool = {
  query: (...args) => mockClient.query(...args),
  connect: async () => ({ query: (...args) => mockClient.query(...args), release() {} }),
};

jest.mock('../../db', () => mockPool);
jest.mock('./document-storage', () => {
  const actual = jest.requireActual('./document-storage');
  return { ...actual, createDocumentStorage: () => actual.createDocumentStorage({ rootDir: mockRoot }) };
});
jest.mock('../../middleware/auth', () => ({
  authenticate: (req, res, next) => {
    req.user = { emp_id: 'TEST-1', role: req.get('x-test-hr') ? 'HR Administrator' : 'Regular Employee' };
    next();
  },
  requireRole: (...roles) => (req, res, next) => roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'Forbidden' }),
}));

// Opt-in: uses connection-local temporary tables only, never actual HR records.
const integration = process.env.PDS_PROOF_DB_TEST === '1' ? describe : describe.skip;
integration('PDS proof HTTP / PostgreSQL / private storage flow', () => {
  let app;
  const content = Buffer.from('%PDF-1.7\nSynthetic supporting document only\n');
  beforeAll(async () => {
    require('dotenv').config({ path: path.join(__dirname, '..', '..', '..', '.env'), quiet: true });
    const connectionString = process.env.DATABASE_URL;
    const ssl = process.env.DATABASE_SSL === 'true' || /[?&]sslmode=require/i.test(connectionString || '');
    mockClient = new Client({ connectionString, ssl: ssl ? { rejectUnauthorized: false } : false, connectionTimeoutMillis: 10000 });
    await mockClient.connect();
    await mockClient.query(`
      CREATE TEMP TABLE employees (emp_id VARCHAR(20) PRIMARY KEY, pds JSONB);
      CREATE TEMP TABLE document_subfolders (slot SMALLINT PRIMARY KEY, name VARCHAR(100));
      CREATE TEMP TABLE employee_document_folders (emp_id VARCHAR(20), slot SMALLINT, PRIMARY KEY (emp_id, slot));
      CREATE TEMP TABLE employee_documents (
        id SERIAL PRIMARY KEY, emp_id VARCHAR(20), subfolder_slot SMALLINT,
        document_type VARCHAR(50), title VARCHAR(255), description TEXT,
        filename VARCHAR(255), file_path VARCHAR(500), file_size INTEGER, mime_type VARCHAR(100),
        uploaded_by VARCHAR(20), upload_date TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW(), is_confidential BOOLEAN,
        archived_at TIMESTAMPTZ, archived_by VARCHAR(20), archive_reason VARCHAR(255)
      );
      CREATE TEMP TABLE document_access_log (
        document_id INTEGER, accessed_by VARCHAR(20), action VARCHAR(20), ip_address VARCHAR(45)
      );
      CREATE TEMP TABLE audit_trail (
        emp_id VARCHAR(20), action TEXT, entity_type TEXT, entity_id TEXT,
        details TEXT, performed_by VARCHAR(20), created_at TIMESTAMPTZ
      );
    `);
    await mockClient.query('INSERT INTO employees (emp_id, pds) VALUES ($1, $2), ($3, $4)', [
      'TEST-1', JSON.stringify({ learning_development: [{ title: 'Sample privacy training' }, { title: 'Sample leadership training' }] }),
      'TEST-2', '{}',
    ]);
    const migration = await fs.readFile(path.join(__dirname, '..', '..', 'migrations', 'add-pds-supporting-documents.sql'), 'utf8');
    await mockClient.query(migration);
    await mockClient.query(migration);
    mockRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'hris-proof-test-'));
    await fs.mkdir(path.join(mockRoot, '.incoming'));
    app = express();
    app.use(express.json());
    app.use('/api/documents', require('../../routes/documents'));
  }, 30000);

  afterAll(async () => {
    if (mockClient) await mockClient.end();
    if (mockRoot) await fs.rm(mockRoot, { recursive: true, force: true });
  });

  test('uploads, downloads and archives real synthetic bytes; completion follows each saved entry', async () => {
    const initial = await request(app).get('/api/documents/employees/TEST-1/folders').expect(200);
    expect(initial.body.folders.map(folder => folder.name)).toEqual([
      'Civil Service Eligibility', 'Work Experience',
      'Learning and Development (L&D) Interventions / Training Programs',
      'Voluntary Work or Involvement in Civic / Non-Government Organizations',
    ]);
    expect(initial.body.folders.every(folder => !folder.proof.complete)).toBe(true);
    const entries = initial.body.folders[2].proof.entries;
    const upload = (empId, key) => {
      const req = request(app).post('/api/documents/upload')
        .field('emp_id', empId).field('subfolder', '3').field('document_type', 'Training Certificate');
      if (key) req.field('pds_entry_key', key);
      return req.attach('file', content, 'synthetic-proof.pdf');
    };
    await upload('TEST-2', entries[0].key).expect(403);
    await upload('TEST-1', null).expect(403);
    await upload('TEST-1', '0'.repeat(64)).expect(409);
    const first = await upload('TEST-1', entries[0].key).expect(201);
    expect(first.body.file_path).toBeUndefined();
    const partial = await request(app).get('/api/documents/employees/TEST-1/folders').expect(200);
    expect(partial.body.folders[2].proof).toMatchObject({ complete: false, supported_count: 1, required_count: 2 });
    await upload('TEST-1', entries[1].key).expect(201);
    const complete = await request(app).get('/api/documents/employees/TEST-1/folders').expect(200);
    expect(complete.body.folders[2].proof.complete).toBe(true);
    const download = await request(app).get(`/api/documents/${first.body.id}/download`).expect(200);
    expect(download.body).toEqual(content);
    const adminView = await request(app).get('/api/documents/employees/TEST-1/folders').set('x-test-hr', '1').expect(200);
    expect(adminView.body.folders[2].proof).toEqual(complete.body.folders[2].proof);
    await request(app).put(`/api/documents/${first.body.id}/archive`).set('x-test-hr', '1')
      .send({ reason: 'Synthetic test archive' }).expect(200);
    const archived = await request(app).get('/api/documents/employees/TEST-1/folders').expect(200);
    expect(archived.body.folders[2].proof.complete).toBe(false);
    await request(app).get(`/api/documents/${first.body.id}/download`).expect(404);
    const stored = await mockClient.query('SELECT file_path FROM employee_documents WHERE id = $1', [first.body.id]);
    expect(await fs.readFile(path.join(mockRoot, stored.rows[0].file_path))).toEqual(content);
  });
});
