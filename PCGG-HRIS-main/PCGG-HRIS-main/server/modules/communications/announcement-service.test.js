const { createAnnouncementService } = require('./announcement-service');

const hr = { emp_id: 'HR-1', role: 'HR Administrator', department: 'HR' };
const employee = { emp_id: 'EMP-1', role: 'Regular Employee', department: 'IT' };

describe('communications announcement service', () => {
  let pool;
  let deleteStoredFile;
  let service;

  beforeEach(() => {
    pool = { query: jest.fn() };
    deleteStoredFile = jest.fn();
    service = createAnnouncementService(pool, { deleteStoredFile });
  });

  test('listAnnouncements restricts employees to published, targeted items', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 1 }] });

    const rows = await service.listAnnouncements(employee, { type: 'Memorandum', published: 'false', department: 'HR' });

    expect(rows).toEqual([{ id: 1 }]);
    const [sql, params] = pool.query.mock.calls[0];
    expect(sql).toContain('a.is_published = TRUE');
    expect(sql).toContain('a.department = $2');
    expect(sql).toContain('a.announcement_type = $3');
    expect(params).toEqual(['EMP-1', 'IT', 'Memorandum']);
  });

  test('listAnnouncements lets HR filter by published status and department', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await service.listAnnouncements(hr, { published: 'true', department: 'IT' });

    const [sql, params] = pool.query.mock.calls[0];
    expect(sql).not.toContain('a.is_published = TRUE');
    expect(params).toEqual(['HR-1', true, 'IT']);
  });

  test('markRead inserts an idempotent read receipt', async () => {
    pool.query.mockResolvedValue({ rows: [] });
    await service.markRead(employee, 4);
    expect(pool.query.mock.calls[0][0]).toContain('ON CONFLICT (announcement_id, emp_id) DO NOTHING');
    expect(pool.query.mock.calls[0][1]).toEqual([4, 'EMP-1']);
  });

  test('createAnnouncement builds a typed id, defaults fields and audits', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 1, announcement_id: 'MEMO12345678' }] })
      .mockResolvedValueOnce({ rows: [] });

    const created = await service.createAnnouncement(hr, { title: 'T', content: 'C', announcement_type: 'Memorandum', is_published: true });

    expect(created.id).toBe(1);
    const params = pool.query.mock.calls[0][1];
    expect(params[0]).toMatch(/^MEMO\d{1,8}$/);
    expect(params.slice(4, 10)).toEqual(['Normal', null, null, 'All Employees', null, true]);
    expect(params[10]).toBeInstanceOf(Date);
    expect(pool.query.mock.calls[1][1][1]).toBe('ANNOUNCEMENT_CREATED');
  });

  test('createAnnouncement falls back to ANN prefix and swallows audit errors', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 2 }] })
      .mockRejectedValueOnce(new Error('audit down'));

    await expect(service.createAnnouncement(hr, { title: 'T' })).resolves.toEqual({ id: 2 });
    expect(pool.query.mock.calls[0][1][0]).toMatch(/^ANN/);
    expect(pool.query.mock.calls[0][1][9]).toBe(false);
    expect(pool.query.mock.calls[0][1][10]).toBeNull();
    console.error.mockRestore();
  });

  test('updateAnnouncement returns the row or a 404', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 1 }] });
    expect(await service.updateAnnouncement(1, { title: 'T' })).toEqual({ id: 1 });
    expect(pool.query.mock.calls[0][1][9]).toBe(1);

    pool.query.mockResolvedValueOnce({ rows: [] });
    await expect(service.updateAnnouncement(2, {})).rejects.toMatchObject({ status: 404, message: 'Announcement not found.' });
  });

  test('deleteAnnouncement returns 404 when missing', async () => {
    pool.query.mockResolvedValueOnce({ rows: [] });
    await expect(service.deleteAnnouncement(1)).rejects.toMatchObject({ status: 404 });

    pool.query.mockResolvedValueOnce({ rows: [{ id: 1 }] });
    await expect(service.deleteAnnouncement(1)).resolves.toBeUndefined();
  });

  test('addAttachment appends metadata and persists the list', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ attachments: null }] })
      .mockResolvedValueOnce({ rows: [] });

    const attachments = await service.addAttachment(hr, 1, { filename: 'f', originalname: 'o.pdf', size: 5, mimetype: 'application/pdf' });

    expect(attachments).toHaveLength(1);
    expect(attachments[0]).toMatchObject({ filename: 'f', originalName: 'o.pdf', uploadedBy: 'HR-1' });
    expect(JSON.parse(pool.query.mock.calls[1][1][0])).toHaveLength(1);

    pool.query.mockResolvedValueOnce({ rows: [] });
    await expect(service.addAttachment(hr, 9, {})).rejects.toMatchObject({ status: 404, message: 'Announcement not found.' });
  });

  test('removeAttachment deletes the stored file then the metadata entry', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ attachments: [{ filename: 'a' }, { filename: 'b' }] }] })
      .mockResolvedValueOnce({ rows: [] });

    const remaining = await service.removeAttachment(1, '0');

    expect(deleteStoredFile).toHaveBeenCalledWith('a');
    expect(remaining).toEqual([{ filename: 'b' }]);

    pool.query.mockResolvedValueOnce({ rows: [{ attachments: [{ filename: 'a' }] }] });
    await expect(service.removeAttachment(1, '5')).rejects.toMatchObject({ status: 404, message: 'Attachment not found.' });
    pool.query.mockResolvedValueOnce({ rows: [{ attachments: [] }] });
    await expect(service.removeAttachment(1, '-1')).rejects.toMatchObject({ status: 404 });
  });

  test('getAttachment returns the entry or 404s', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ attachments: [{ filename: 'a', originalName: 'A.pdf' }] }] });
    expect(await service.getAttachment(1, '0')).toEqual({ filename: 'a', originalName: 'A.pdf' });

    pool.query.mockResolvedValueOnce({ rows: [] });
    await expect(service.getAttachment(1, '0')).rejects.toMatchObject({ status: 404, message: 'Announcement not found.' });

    pool.query.mockResolvedValueOnce({ rows: [{ attachments: [] }] });
    await expect(service.getAttachment(1, '0')).rejects.toMatchObject({ status: 404, message: 'Attachment not found.' });
  });
});
