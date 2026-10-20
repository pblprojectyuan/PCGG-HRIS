const { createDocumentService } = require('./document-service');

const hr = { emp_id: 'HR-1', role: 'HR Administrator' };
const employee = { emp_id: 'EMP-1', role: 'Regular Employee' };

describe('compliance-records document service', () => {
  let pool;
  let service;

  beforeEach(() => {
    pool = { query: jest.fn() };
    service = createDocumentService(pool);
  });

  test('listDocuments scopes non-HR users to their own documents', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 1 }] });

    const rows = await service.listDocuments(employee);

    expect(rows).toEqual([{ id: 1 }]);
    expect(pool.query.mock.calls[0][0]).toContain('WHERE ed.emp_id = $1');
    expect(pool.query.mock.calls[0][1]).toEqual(['EMP-1']);
  });

  test('listDocuments returns everything for HR', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await service.listDocuments(hr);

    expect(pool.query.mock.calls[0][0]).not.toContain('WHERE');
    expect(pool.query.mock.calls[0][1]).toEqual([]);
  });

  test('listEmployeeDocuments denies other employees and filters by type', async () => {
    await expect(service.listEmployeeDocuments(employee, 'EMP-2')).rejects.toMatchObject({ status: 403, message: 'Access denied.' });
    expect(pool.query).not.toHaveBeenCalled();

    pool.query.mockResolvedValue({ rows: [] });
    await service.listEmployeeDocuments(employee, 'EMP-1', { document_type: 'NOSA' });
    expect(pool.query.mock.calls[0][0]).toContain('ed.document_type = $2');
    expect(pool.query.mock.calls[0][1]).toEqual(['EMP-1', 'NOSA']);
  });

  const file = { originalname: 'a.pdf', filename: 'x-a.pdf', size: 10, mimetype: 'application/pdf' };

  test('uploadDocument rejects missing file and cross-employee uploads by non-HR', async () => {
    await expect(service.uploadDocument(employee, {}, null, '::1')).rejects.toMatchObject({ status: 400, message: 'No file uploaded.' });
    await expect(service.uploadDocument(employee, { emp_id: 'EMP-2' }, file, '::1')).rejects.toMatchObject({ status: 403 });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('uploadDocument inserts, logs access and audits; audit failure is swallowed', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 5, emp_id: 'EMP-1' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockRejectedValueOnce(new Error('audit down'));

    const doc = await service.uploadDocument(employee, { emp_id: 'EMP-1', document_type: 'NOSA', title: 'T', is_confidential: 'false' }, file, '1.1.1.1');

    expect(doc).toEqual({ id: 5, emp_id: 'EMP-1' });
    expect(pool.query.mock.calls[0][1][9]).toBe(false);
    expect(pool.query.mock.calls[1][1]).toEqual([5, 'EMP-1', 'UPLOAD', '1.1.1.1']);
    expect(pool.query.mock.calls[2][1][1]).toBe('DOCUMENT_UPLOADED');
    console.error.mockRestore();
  });

  test('getDocumentForDownload handles 404, 403 and logs download', async () => {
    pool.query.mockResolvedValueOnce({ rows: [] });
    await expect(service.getDocumentForDownload(hr, 1, 'ip')).rejects.toMatchObject({ status: 404 });

    pool.query.mockResolvedValueOnce({ rows: [{ id: 1, emp_id: 'EMP-2' }] });
    await expect(service.getDocumentForDownload(employee, 1, 'ip')).rejects.toMatchObject({ status: 403 });

    pool.query.mockResolvedValueOnce({ rows: [{ id: 1, emp_id: 'EMP-1' }] }).mockResolvedValueOnce({ rows: [] });
    const doc = await service.getDocumentForDownload(employee, 1, 'ip');
    expect(doc.id).toBe(1);
    expect(pool.query.mock.calls[3][1]).toEqual([1, 'EMP-1', 'DOWNLOAD', 'ip']);
  });

  test('getDocument enforces owner/HR access and logs VIEW', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 1, emp_id: 'EMP-2' }] });
    await expect(service.getDocument(employee, 1, 'ip')).rejects.toMatchObject({ status: 403 });

    pool.query.mockResolvedValueOnce({ rows: [{ id: 1, emp_id: 'EMP-2' }] }).mockResolvedValueOnce({ rows: [] });
    expect(await service.getDocument(hr, 1, 'ip')).toMatchObject({ id: 1 });
    expect(pool.query.mock.calls[2][1][2]).toBe('VIEW');
  });

  test('deleteDocument audits, logs and deletes the row, returning it', async () => {
    const row = { id: 9, emp_id: 'EMP-1', document_type: 'NOSA', title: 'T', filename: 'a.pdf', file_path: 'x' };
    pool.query
      .mockResolvedValueOnce({ rows: [row] })
      .mockResolvedValue({ rows: [] });

    const deleted = await service.deleteDocument(hr, 9, 'ip');

    expect(deleted).toBe(row);
    expect(pool.query.mock.calls[1][1][1]).toBe('DOCUMENT_DELETED');
    expect(pool.query.mock.calls[2][1][2]).toBe('DELETE');
    expect(pool.query.mock.calls[3][0]).toContain('DELETE FROM employee_documents');

    pool.query.mockReset();
    pool.query.mockResolvedValueOnce({ rows: [] });
    await expect(service.deleteDocument(hr, 1, 'ip')).rejects.toMatchObject({ status: 404 });
  });

  test('getAccessLog and listDocumentTypes', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 1 }] });
    expect(await service.getAccessLog(3)).toEqual([{ id: 1 }]);
    expect(pool.query.mock.calls[0][1]).toEqual([3]);
    expect(service.listDocumentTypes()).toContainEqual({ value: 'NOSA', label: 'Notice of Salary Adjustment' });
  });
});
