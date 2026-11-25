const { createPdsComplianceService } = require('./pds-compliance-service');
const { proofEntries } = require('./pds-proof-rules');

const folders = ['Civil Service Eligibility', 'Work Experience', 'Training', 'Voluntary Work'].map((name, index) => ({ slot: index + 1, name }));
const employee = {
  emp_id: 'SELF', employee_name: 'Sample Employee', source: 'manual', pds: {},
  started_at: '2026-11-14T02:00:00.000Z', due_at: '2026-11-18T02:00:00.000Z',
};
function fixture({ employees = [employee], documents = [], instant = '2026-11-17T02:00:00.000Z' } = {}) {
  const pool = { query: jest.fn(async sql => {
    if (sql.includes('FROM document_subfolders')) return { rows: folders };
    if (sql.includes('FROM employee_documents')) return { rows: documents };
    return { rows: employees };
  }) };
  const storage = { exists: jest.fn(async path => path !== 'missing.pdf') };
  return { pool, storage, service: createPdsComplianceService({ pool, storage, now: () => new Date(instant) }) };
}
const user = { emp_id: 'SELF', role: 'Regular Employee' };

test('own reminder follows all four existing section rules and does not reset on reads', async () => {
  const { pool, service } = fixture();
  expect(await service.getOwn(user)).toMatchObject({ source: 'manual', status: 'pending', missing_count: 4, due_at: employee.due_at });
  const second = await service.getOwn(user);
  expect(second.sections.map(section => section.name)).toEqual(folders.map(folder => folder.name));
  expect(pool.query.mock.calls[0][1]).toEqual(['SELF']);
  expect(pool.query.mock.calls.every(([sql]) => !/INSERT|UPDATE/.test(sql))).toBe(true);
});

test.each([
  ['2026-11-18T01:59:59.999Z', 'pending'],
  ['2026-11-18T02:00:00.000Z', 'overdue'],
  ['2026-11-19T02:00:00.000Z', 'overdue'],
])('deadline status at %s is %s', async (instant, status) => {
  expect((await fixture({ instant }).service.getOwn(user)).status).toBe(status);
});

test('only available files with current per-entry keys fulfill an obligation', async () => {
  const pds = { work_experience: [{ position_title: 'First job' }, { position_title: 'Second job' }] };
  const entries = proofEntries(pds, 2);
  const documents = folders.map(folder => ({
    emp_id: 'SELF', subfolder_slot: folder.slot, pds_entry_key: proofEntries(pds, folder.slot)[0].key, file_path: 'ok.pdf',
  }));
  documents.push({ emp_id: 'SELF', subfolder_slot: 2, pds_entry_key: entries[1].key, file_path: 'missing.pdf' });
  documents.push({ emp_id: 'SELF', subfolder_slot: 2, pds_entry_key: 'obsolete', file_path: 'ok.pdf' });
  const f = fixture({ employees: [{ ...employee, pds }], documents, instant: '2026-11-19T00:00:00Z' });
  expect(await f.service.getOwn(user)).toMatchObject({ status: 'overdue', missing_count: 1 });
  documents[4].file_path = 'ok.pdf';
  expect(await f.service.getOwn(user)).toMatchObject({ status: 'complete', missing_count: 0 });
});

test('overdue report excludes complete employees, paginates after filtering and restricts roles', async () => {
  const employees = Array.from({ length: 12 }, (_, index) => ({ ...employee, emp_id: `EMP-${index}` }));
  const f = fixture({ employees, instant: '2026-11-20T00:00:00Z' });
  await expect(f.service.listOverdue(user)).rejects.toMatchObject({ status: 403 });
  expect(f.pool.query).not.toHaveBeenCalled();
  const result = await f.service.listOverdue({ role: 'HR Administrator' }, { page: '2' });
  expect(result).toMatchObject({ total: 12, page: 2, per_page: 10 });
  expect(result.rows.map(row => row.emp_id)).toEqual(['EMP-10', 'EMP-11']);
  const docs = folders.map(folder => ({
    emp_id: 'EMP-0', subfolder_slot: folder.slot, pds_entry_key: proofEntries({}, folder.slot)[0].key, file_path: 'ok.pdf',
  }));
  const filtered = await fixture({ employees, documents: docs, instant: '2026-11-20T00:00:00Z' })
    .service.listOverdue({ role: 'Super Administrator' });
  expect(filtered.total).toBe(11);
  expect(filtered.rows.some(row => row.emp_id === 'EMP-0')).toBe(false);
});

test('missing initialization and invalid report pages produce explicit errors', async () => {
  await expect(fixture({ employees: [{ ...employee, due_at: null }] }).service.getOwn(user)).rejects.toMatchObject({ status: 409 });
  await expect(fixture({ employees: [] }).service.getOwn(user)).rejects.toMatchObject({ status: 404 });
  for (const page of ['0', '-1', '1.5', '100001', 'bad']) {
    await expect(fixture().service.listOverdue({ role: 'Super Administrator' }, { page })).rejects.toMatchObject({ status: 400 });
  }
});

test('initialization is idempotent, audited, and rejects unsupported origins', async () => {
  const client = { query: jest.fn().mockResolvedValue({ rows: [{ emp_id: 'SELF' }] }) };
  const { service } = fixture();
  await service.initialize(client, 'SELF', 'csv_import', 'HR');
  expect(client.query.mock.calls[0][1]).toEqual(['SELF', 'csv_import']);
  expect(client.query.mock.calls[1][1]).toEqual(['SELF', expect.stringContaining('"working_days":3'), 'HR']);
  client.query.mockClear().mockResolvedValue({ rows: [] });
  await service.initialize(client, 'PDS-IMPORT', 'pds_xlsx_import', 'HR');
  expect(client.query.mock.calls[0][1]).toEqual(['PDS-IMPORT', 'pds_xlsx_import']);
  client.query.mockClear().mockResolvedValue({ rows: [] });
  await service.initialize(client, 'SELF', 'manual', 'HR');
  expect(client.query).toHaveBeenCalledTimes(1);
  await expect(service.initialize(client, 'SELF', 'legacy', 'HR')).rejects.toMatchObject({ status: 400 });
});
