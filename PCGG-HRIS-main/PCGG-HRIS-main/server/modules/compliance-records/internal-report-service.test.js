jest.mock('./administrative-case-service', () => ({ createAdministrativeCaseService: jest.fn() }));
const { createAdministrativeCaseService } = require('./administrative-case-service');
const { createInternalReportService } = require('./internal-report-service');

const employee = { emp_id: 'EMP-1', role: 'Regular Employee' };
const hr = { emp_id: 'HR-1', role: 'HR Administrator' };
const superUser = { emp_id: 'SUPER-1', role: 'Super Administrator' };
let client, pool, service;
beforeEach(() => {
  jest.clearAllMocks();
  client = { query: jest.fn().mockResolvedValue({ rows: [] }), release: jest.fn() };
  pool = { query: jest.fn().mockResolvedValue({ rows: [] }), connect: jest.fn().mockResolvedValue(client) };
  service = createInternalReportService(pool);
});

test('subject search supports surname-first queries and keeps input bound', async () => {
  const query = "Person, Sample";
  await service.searchSubjects(query);
  expect(pool.query.mock.calls[0][0]).toContain("last_name || ', ' || first_name");
  expect(pool.query.mock.calls[0][1]).toEqual([query]);
  await expect(service.searchSubjects('x')).rejects.toMatchObject({ status: 400 });
});

test('submission records the authenticated reporter and rejects invalid subjects', async () => {
  client.query.mockImplementation(async sql => {
    if (sql.startsWith('SELECT emp_id')) return { rows: [{ emp_id: 'HR-2' }] };
    if (sql.includes('INSERT INTO internal_reports')) return { rows: [{ id: 1, status: 'Pending' }] };
    return { rows: [] };
  });
  await expect(service.submit(employee, { title: ' Concern ', description: ' Details ', filed_by: 'forged', subject_emp_ids: ['HR-2'] }))
    .resolves.toMatchObject({ status: 'Pending' });
  const insert = client.query.mock.calls.find(([sql]) => sql.includes('INSERT INTO internal_reports'));
  expect(insert[1]).toEqual(['EMP-1', ['HR-2'], 'Concern', 'Details']);
  expect(insert[0]).toContain('filed_subject_emp_ids');
  expect(insert[0]).toContain('$2::text[], $2::text[]');
  expect(client.query).toHaveBeenCalledWith('COMMIT');
  await expect(service.submit(employee, { title: 'x', description: 'y', subject_emp_ids: ['HR-2', 'HR-2'] }))
    .rejects.toMatchObject({ status: 400 });
});

test('own lists are scoped and review lists exclude the filer and named employees', async () => {
  await service.listOwn(employee);
  expect(pool.query.mock.calls[0][0]).toContain('WHERE r.filed_by = $1');
  expect(pool.query.mock.calls[0][0]).toContain('r.filed_subject_emp_ids');
  expect(pool.query.mock.calls[0][0]).not.toContain('r.subject_emp_ids');
  expect(pool.query.mock.calls[0][0]).not.toContain('review_remarks');
  expect(pool.query.mock.calls[0][1]).toEqual(['EMP-1']);
  await expect(service.listReview(employee)).rejects.toMatchObject({ status: 403 });
  await service.listReview(hr);
  expect(pool.query.mock.calls[1][0]).toContain('NOT ($1 = ANY(r.subject_emp_ids)) AND r.filed_by <> $1');
  expect(pool.query.mock.calls[1][1]).toEqual(['HR-1']);
});

function pending(subjects = ['HR-2']) {
  client.query.mockImplementation(async sql => {
    if (sql.startsWith('SELECT * FROM internal_reports')) return { rows: [{
      id: 1, filed_by: 'EMP-1', subject_emp_ids: subjects, status: 'Pending', description: 'Details',
    }] };
    if (sql.startsWith('UPDATE internal_reports')) return { rows: [{ id: 1, status: 'Case Opened' }] };
    return { rows: [] };
  });
}

test('rejects review by a named employee or the reporter and rolls back', async () => {
  pending(['HR-1']);
  await expect(service.review(hr, 1, { action: 'Close', remarks: 'Done' })).rejects.toMatchObject({ status: 403 });
  await expect(service.review({ ...hr, emp_id: 'EMP-1' }, 1, { action: 'Close', remarks: 'Done' })).rejects.toMatchObject({ status: 403 });
  expect(client.query).toHaveBeenCalledWith('ROLLBACK');
  expect(client.query.mock.calls.some(([sql]) => sql.startsWith('UPDATE internal_reports'))).toBe(false);
});

test('HR opens a linked case atomically, adding its target to exclusions', async () => {
  pending();
  const createCase = jest.fn().mockResolvedValue({ id: 7 });
  createAdministrativeCaseService.mockReturnValue({ createCase });
  await service.review(hr, 1, { action: 'Open Case', emp_id: 'EMP-2', case_type: 'Conduct', severity: 'Minor' });
  expect(createCase).toHaveBeenCalledWith(hr, expect.objectContaining({
    emp_id: 'EMP-2', description: 'Details', filed_by: 'EMP-1', status: 'Under Investigation',
  }));
  const update = client.query.mock.calls.find(([sql]) => sql.startsWith('UPDATE internal_reports'));
  expect(update[1]).toEqual([1, 'Case Opened', ['HR-2', 'EMP-2'], null, 'HR-1', null, 7]);
  expect(client.query).toHaveBeenCalledWith('COMMIT');
});

test('super opens a linked case immediately without queuing HR approval', async () => {
  pending();
  const createCase = jest.fn().mockResolvedValue({ id: 7 });
  createAdministrativeCaseService.mockReturnValue({ createCase });
  await service.review(superUser, 1, { action: 'Open Case', emp_id: 'HR-2', case_type: 'Conduct', severity: 'Minor' });
  expect(createCase).toHaveBeenCalledWith(superUser, expect.objectContaining({ emp_id: 'HR-2' }));
  expect(client.query.mock.calls.find(([sql]) => sql.startsWith('UPDATE internal_reports'))[1])
    .toEqual([1, 'Case Opened', ['HR-2'], null, 'SUPER-1', null, 7]);
  expect(client.query.mock.calls.some(([sql]) => sql.includes('compliance_review_requests'))).toBe(false);
  expect(client.query).toHaveBeenCalledWith('COMMIT');
});

test.each([hr, superUser])('$role closes a report immediately with remarks', async user => {
  await expect(service.review(user, 1, { action: 'Close', remarks: ' ' })).rejects.toMatchObject({ status: 400 });
  pending();
  await service.review(user, 1, { action: 'Close', remarks: 'No action' });
  expect(createAdministrativeCaseService).not.toHaveBeenCalled();
  expect(client.query.mock.calls.find(([sql]) => sql.startsWith('UPDATE internal_reports'))[1][1]).toBe('Closed');
});

test('super cannot review their own report or one naming them', async () => {
  pending(['SUPER-1']);
  await expect(service.review(superUser, 1, { action: 'Close', remarks: 'Done' })).rejects.toMatchObject({ status: 403 });
  pending();
  await expect(service.review({ ...superUser, emp_id: 'EMP-1' }, 1, { action: 'Close', remarks: 'Done' }))
    .rejects.toMatchObject({ status: 403 });
});

test('case creation failure rolls back the report decision', async () => {
  pending();
  createAdministrativeCaseService.mockReturnValue({ createCase: jest.fn().mockRejectedValue(new Error('Creation failed')) });
  await expect(service.review(superUser, 1, { action: 'Open Case', emp_id: 'HR-2', case_type: 'Conduct', severity: 'Minor' }))
    .rejects.toThrow('Creation failed');
  expect(client.query).toHaveBeenCalledWith('ROLLBACK');
  expect(client.query.mock.calls.some(([sql]) => sql.startsWith('UPDATE internal_reports'))).toBe(false);
});

const integration = process.env.INTERNAL_REPORT_DB_TEST === '1' ? describe : describe.skip;
integration('filed subjects in PostgreSQL', () => {
  let db, realService;
  beforeAll(async () => {
    const path = require('path');
    const fs = require('fs');
    const { Client } = require('pg');
    require('dotenv').config({ path: path.join(__dirname, '..', '..', '..', '.env'), quiet: true });
    const connectionString = process.env.DATABASE_URL;
    const ssl = process.env.DATABASE_SSL === 'true' || /[?&]sslmode=require/i.test(connectionString || '');
    db = new Client({ connectionString, ssl: ssl ? { rejectUnauthorized: process.env.DATABASE_SSL_INSECURE !== 'true' } : false });
    await db.connect();
    await db.query(`
      CREATE TEMP TABLE employees (emp_id text PRIMARY KEY, first_name text, last_name text);
      CREATE TEMP TABLE internal_reports (
        id bigserial PRIMARY KEY, filed_by text, subject_emp_ids text[] NOT NULL DEFAULT '{}',
        title text, description text, status text DEFAULT 'Pending', review_remarks text,
        reviewed_by text, reviewed_at timestamptz, review_request_id bigint, case_id bigint,
        created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now()
      );
      CREATE TEMP TABLE audit_trail (emp_id text, action text, entity_type text, entity_id text, performed_by text, created_at timestamptz);
      INSERT INTO employees VALUES ('EMP-2', 'Named', 'Person'), ('EMP-3', 'Case', 'Subject');
    `);
    const migration = fs.readFileSync(path.join(__dirname, '..', '..', 'migrations', 'add-internal-report-filed-subjects.sql'), 'utf8');
    await db.query(migration);
    await db.query(migration);
    realService = createInternalReportService({
      query: (...args) => db.query(...args),
      connect: async () => ({ query: (...args) => db.query(...args), release() {} }),
    });
  });
  afterAll(async () => { if (db) await db.end(); });

  test('requester sees only submitted subjects, never a reviewer-added case target', async () => {
    await db.query("INSERT INTO internal_reports (filed_by, title, description) VALUES ('EMP-1', 'Older', 'Details')");
    const report = await realService.submit(employee, { title: 'New', description: 'Details', subject_emp_ids: ['EMP-2'] });
    createAdministrativeCaseService.mockReturnValue({ createCase: jest.fn().mockResolvedValue({ id: 7 }) });
    await realService.review(hr, report.id, { action: 'Open Case', emp_id: 'EMP-3', case_type: 'Conduct', severity: 'Minor' });
    const own = await realService.listOwn(employee);
    const newer = own.find(item => item.title === 'New');
    expect(newer.filed_subject_emp_ids).toEqual(['EMP-2']);
    expect(newer.filed_subject_names).toEqual(['Named Person (EMP-2)']);
    expect(newer.subject_emp_ids).toBeUndefined();
    expect(newer.review_remarks).toBeUndefined();
    expect(own.find(item => item.title === 'Older').filed_subject_emp_ids).toBeNull();
    expect(await realService.listOwn({ emp_id: 'OTHER' })).toEqual([]);
  });
});
