const { createPdsRecordService } = require('./pds-record-service');

const document = { form: 'CS Form 212 (Revised 2026)', personal: { surname: 'Sample' } };
const digest = 'a'.repeat(64);

test('upserts compact JSON by source digest using bound parameters', async () => {
  const pool = { query: jest.fn().mockResolvedValue({ rows: [{ id: '7', source_sha256: digest }] }) };
  const service = createPdsRecordService(pool);
    const sourceXlsx = Buffer.from('workbook');
    await expect(service.upsert({ data: document, sourceSha256: digest.toUpperCase(), sourceName: 'form.xlsx', sourceXlsx }))
    .resolves.toMatchObject({ id: '7', source_sha256: digest });
    expect(pool.query.mock.calls[0][1]).toEqual([JSON.stringify(document), digest, 'form.xlsx', sourceXlsx]);
  expect(pool.query.mock.calls[0][0]).toContain('ON CONFLICT (source_sha256) DO UPDATE');
    expect(pool.query.mock.calls[0][0]).toContain('source_xlsx = COALESCE(EXCLUDED.source_xlsx, pds_records.source_xlsx)');
});

test('fetches JSON by a positive id and returns null for missing records', async () => {
  const pool = { query: jest.fn().mockResolvedValueOnce({ rows: [{ id: '1', data: document }] }).mockResolvedValueOnce({ rows: [] }) };
  const service = createPdsRecordService(pool);
  await expect(service.getById('1')).resolves.toMatchObject({ data: document });
  await expect(service.getById('2')).resolves.toBeNull();
  expect(pool.query.mock.calls[0][1]).toEqual(['1']);
  await expect(service.getById('0')).rejects.toMatchObject({ status: 400 });
});

test('fetches source workbook bytes for PDF export without exposing them in employee listings', async () => {
  const sourceXlsx = Buffer.from('workbook');
  const pool = { query: jest.fn()
    .mockResolvedValueOnce({ rows: [{ id: '1', emp_id: 'EMP-1', source_name: 'form.xlsx', source_xlsx: sourceXlsx }] })
    .mockResolvedValueOnce({ rows: [{ id: '1', source_name: 'form.xlsx', imported_at: '2026-11-15', has_source_workbook: true }] }) };
  const service = createPdsRecordService(pool);

  await expect(service.getWorkbookForExport('1')).resolves.toMatchObject({ emp_id: 'EMP-1', source_xlsx: sourceXlsx });
  await expect(service.listForEmployee('EMP-1')).resolves.toEqual([
    { id: '1', source_name: 'form.xlsx', imported_at: '2026-11-15', has_source_workbook: true },
  ]);
  expect(pool.query.mock.calls[1][0]).not.toContain('source_xlsx,');
});

test('lists imported PDS metadata for one employee without returning file paths', async () => {
  const pool = { query: jest.fn().mockResolvedValue({ rows: [{ id: '42', source_name: 'pds.xlsx', imported_at: '2026-11-15' }] }) };
  const service = createPdsRecordService(pool);
  await expect(service.listForEmployee('EMP-1')).resolves.toEqual([
    { id: '42', source_name: 'pds.xlsx', imported_at: '2026-11-15' },
  ]);
  expect(pool.query.mock.calls[0][1]).toEqual(['EMP-1']);
  expect(pool.query.mock.calls[0][0]).toContain('WHERE emp_id = $1');
  expect(pool.query.mock.calls[0][0]).not.toContain('file_path');
});

test('rejects invalid source hashes and non-PDS documents', async () => {
  const service = createPdsRecordService({ query: jest.fn() });
  await expect(service.upsert({ data: document, sourceSha256: 'bad' })).rejects.toMatchObject({ status: 400 });
  await expect(service.upsert({ data: {}, sourceSha256: digest })).rejects.toMatchObject({ status: 400 });
});
