const fs = require('fs');
const os = require('os');
const path = require('path');
const { createArchivedSourceDocuments, ARCHIVE_SLOTS } = require('./archived-source-documents');

const leaveRow = {
  id: 12, leave_id: 'LV012', leave_type: 'Paternity Leave', status: 'Approved', start_date: '2027-03-01', end_date: '2027-03-05',
  required_documents: [{ kind: 'proof_of_delivery', label: "Proof of child's delivery" }],
  attachments: [
    { id: 'a1', kind: 'proof_of_delivery', stored_name: 'x-birth.pdf', original_name: 'birth.pdf', size: 10, mime: 'application/pdf', uploaded_by: 'EMP-1', uploaded_at: '2027-02-20T01:00:00.000Z' },
    { id: 'a2', kind: 'other', stored_name: 'y-note.pdf', original_name: 'note.pdf', size: 5, mime: 'application/pdf', uploaded_by: 'HR-1', uploaded_at: '2027-02-21T01:00:00.000Z' },
  ],
};
const overtimeRow = {
  id: 7, overtime_id: 'OT0001', overtime_date: '2027-01-10', status: 'Pending',
  memo_attachment: { id: 'm', stored_name: 'z-memo.pdf', original_name: 'memo.pdf', size: 20, mime: 'application/pdf', uploaded_by: 'EMP-1', uploaded_at: '2027-01-11T01:00:00.000Z' },
};

describe('leave and overtime documents shown in the 201 file', () => {
  let pool;
  let directory;
  let service;

  beforeEach(async () => {
    directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'archived-docs-'));
    pool = { query: jest.fn() };
    service = createArchivedSourceDocuments({ pool, directories: { leave: path.join(directory, 'leave'), overtime: path.join(directory, 'ot') } });
  });

  afterEach(() => fs.promises.rm(directory, { recursive: true, force: true }));

  test('counts what the Leave and Overtime modules hold for the employee', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ total: '4', last_updated: '2027-02-01' }] })
      .mockResolvedValueOnce({ rows: [{ total: '2', last_updated: null }] });
    await expect(service.counts('EMP-1')).resolves.toEqual({
      7: { count: 4, last_updated: '2027-02-01' },
      8: { count: 2, last_updated: null },
    });
    expect(pool.query.mock.calls.map(([, params]) => params)).toEqual([['EMP-1'], ['EMP-1']]);
  });

  test('lists leave documents newest first, labelled from the application, read-only', async () => {
    pool.query.mockResolvedValueOnce({ rows: [leaveRow] });
    const items = await service.list('EMP-1', ARCHIVE_SLOTS.leave);
    expect(items.map(item => item.id)).toEqual(['leave-12-a2', 'leave-12-a1']);
    expect(items[1]).toMatchObject({
      source: 'leave', source_reference: 'LV012', subfolder_slot: 7, document_type: 'Leave Supporting Document',
      title: "Proof of child's delivery", filename: 'birth.pdf', read_only: true,
      source_label: 'LV012 · Paternity Leave · 2027-03-01 to 2027-03-05 · Approved',
      download_path: '/documents/archive/leave/12/a1/download',
    });
    expect(items[0].title).toBe('Other');
    expect(JSON.stringify(items)).not.toContain('stored_name');
    expect(pool.query.mock.calls[0][0]).toContain('archived_at IS NULL');
  });

  test('lists overtime memos', async () => {
    pool.query.mockResolvedValueOnce({ rows: [overtimeRow] });
    const [memo] = await service.list('EMP-1', ARCHIVE_SLOTS.overtime);
    expect(memo).toMatchObject({
      id: 'overtime-7-memo', source: 'overtime', document_type: 'Overtime Memo', title: 'Memo for OT0001', filename: 'memo.pdf',
      source_label: 'OT0001 · overtime on 2027-01-10 · Pending', download_path: '/documents/archive/overtime/7/memo/download',
    });
  });

  test('other folders list nothing', async () => {
    await expect(service.list('EMP-1', 1)).resolves.toEqual([]);
    await expect(service.list('EMP-1', 9)).resolves.toEqual([]);
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('resolves a download inside the module\'s own directory only', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ emp_id: 'EMP-1', attachments: leaveRow.attachments }] });
    const found = await service.resolve('leave', '12', 'a1');
    expect(found).toMatchObject({ emp_id: 'EMP-1', filename: 'birth.pdf' });
    expect(found.filePath).toBe(path.join(directory, 'leave', 'x-birth.pdf'));
  });

  test('refuses traversal, unknown files, bad ids and unknown sources', async () => {
    pool.query.mockResolvedValue({ rows: [{ emp_id: 'EMP-1', attachments: [{ id: 'bad', stored_name: '../../etc/passwd', original_name: 'p' }, ...leaveRow.attachments], memo_attachment: { stored_name: '..\\..\\x', original_name: 'm' } }] });
    await expect(service.resolve('leave', '12', 'bad')).resolves.toBeNull();
    await expect(service.resolve('leave', '12', 'missing')).resolves.toBeNull();
    await expect(service.resolve('leave', '12', '../a1')).resolves.toBeNull();
    await expect(service.resolve('leave', '1; DROP', 'a1')).resolves.toBeNull();
    await expect(service.resolve('overtime', '7', 'other')).resolves.toBeNull();
    await expect(service.resolve('overtime', '7', 'memo')).resolves.toBeNull();
    await expect(service.resolve('payroll', '7', 'memo')).resolves.toBeNull();
    pool.query.mockResolvedValue({ rows: [] });
    await expect(service.resolve('leave', '99', 'a1')).resolves.toBeNull();
  });

  test('exists reports real files only', async () => {
    const file = path.join(directory, 'real.pdf');
    await fs.promises.writeFile(file, '%PDF');
    await expect(service.exists(file)).resolves.toBe(true);
    await expect(service.exists(path.join(directory, 'nope.pdf'))).resolves.toBe(false);
    await expect(service.exists(directory)).resolves.toBe(false);
  });
});
