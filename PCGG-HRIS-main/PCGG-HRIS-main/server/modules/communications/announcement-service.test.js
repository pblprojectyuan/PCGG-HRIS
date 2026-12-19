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

  const valid = {
    title: 'T',
    content: 'C',
    announcement_type: 'Memorandum',
    priority: 'Normal',
    target_audience: 'All Employees',
  };
  const day = 24 * 60 * 60 * 1000;
  const dateOffset = (days) => new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(Date.now() + days * day));

  test('createAnnouncement builds a typed id, stores validated fields and audits', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 1, announcement_id: 'MEMO12345678' }] })
      .mockResolvedValueOnce({ rows: [] });

    const created = await service.createAnnouncement(hr, { ...valid, is_published: true, department: 'IT' });

    expect(created.id).toBe(1);
    const params = pool.query.mock.calls[0][1];
    expect(params[0]).toMatch(/^MEMO\d{1,8}$/);
    expect(params.slice(4, 10)).toEqual(['Normal', null, null, 'All Employees', null, true]);
    expect(params[10]).toBeInstanceOf(Date);
    expect(pool.query.mock.calls[1][1][1]).toBe('ANNOUNCEMENT_CREATED');
  });

  test('createAnnouncement swallows audit errors', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 2 }] })
      .mockRejectedValueOnce(new Error('audit down'));

    await expect(service.createAnnouncement(hr, valid)).resolves.toEqual({ id: 2 });
    expect(pool.query.mock.calls[0][1][9]).toBe(false);
    expect(pool.query.mock.calls[0][1][10]).toBeNull();
    console.error.mockRestore();
  });

  test.each([
    ['type missing', { announcement_type: '' }, /Type must be one of/],
    ['type not in list', { announcement_type: 'Memo' }, /Type must be one of/],
    ['priority missing', { priority: undefined }, /Priority must be one of/],
    ['priority not in list', { priority: 'Critical' }, /Priority must be one of/],
    ['audience missing', { target_audience: '' }, /Target audience must be one of/],
    ['audience not in list', { target_audience: 'Everyone' }, /Target audience must be one of/],
    ['department audience without department', { target_audience: 'Department', department: ' ' }, /Department is required/],
    ['malformed effective date', { effective_date: '2026-02-30' }, /Effective date must be a valid date/],
    ['effective date in the past', { effective_date: dateOffset(-2) }, /Effective date cannot be in the past/],
    ['expiry date in the past', { expiry_date: dateOffset(-2) }, /Expiry date cannot be in the past/],
    [
      'expiry before effective date',
      { effective_date: dateOffset(10), expiry_date: dateOffset(5) },
      /Expiry date cannot be earlier than the effective date/,
    ],
  ])('createAnnouncement rejects %s', async (_label, override, message) => {
    await expect(service.createAnnouncement(hr, { ...valid, ...override }))
      .rejects.toMatchObject({ status: 400, message: expect.stringMatching(message) });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('createAnnouncement accepts today and equal effective/expiry dates', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 3 }] });
    const today = dateOffset(0);

    await service.createAnnouncement(hr, { ...valid, effective_date: today, expiry_date: today });

    expect(pool.query.mock.calls[0][1].slice(5, 7)).toEqual([today, today]);
  });

  test('createAnnouncement clears department unless targeting a department', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 4 }] });

    await service.createAnnouncement(hr, { ...valid, department: 'IT' });
    expect(pool.query.mock.calls[0][1][8]).toBeNull();

    await service.createAnnouncement(hr, { ...valid, target_audience: 'Department', department: ' IT ' });
    expect(pool.query.mock.calls[2][1][8]).toBe('IT');
  });

  test('updateAnnouncement validates, then returns the row or a 404', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ effective_date: null, expiry_date: null }] })
      .mockResolvedValueOnce({ rows: [{ id: 1 }] });
    expect(await service.updateAnnouncement(1, valid)).toEqual({ id: 1 });
    expect(pool.query.mock.calls[1][1][9]).toBe(1);

    pool.query.mockResolvedValueOnce({ rows: [] });
    await expect(service.updateAnnouncement(2, valid)).rejects.toMatchObject({ status: 404, message: 'Announcement not found.' });
  });

  test('updateAnnouncement rejects invalid input before updating', async () => {
    pool.query.mockResolvedValue({ rows: [{ effective_date: null, expiry_date: null }] });

    await expect(service.updateAnnouncement(1, { ...valid, priority: 'Critical' }))
      .rejects.toMatchObject({ status: 400 });
    await expect(service.updateAnnouncement(1, { ...valid, effective_date: dateOffset(10), expiry_date: dateOffset(5) }))
      .rejects.toMatchObject({ status: 400, message: expect.stringMatching(/earlier than the effective date/) });
    expect(pool.query).toHaveBeenCalledTimes(2);
  });

  test('updateAnnouncement keeps unchanged stored past dates but rejects changed ones', async () => {
    const past = dateOffset(-30);
    pool.query.mockResolvedValue({ rows: [{ effective_date: past, expiry_date: past, id: 1 }] });

    await expect(service.updateAnnouncement(1, { ...valid, effective_date: past, expiry_date: past }))
      .resolves.toBeDefined();

    await expect(service.updateAnnouncement(1, { ...valid, effective_date: past, expiry_date: dateOffset(-1) }))
      .rejects.toMatchObject({ message: expect.stringMatching(/Expiry date cannot be in the past/) });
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

  test('removeAttachment archives the entry and keeps the stored file (records retention)', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ attachments: [{ filename: 'a' }, { filename: 'b' }] }] })
      .mockResolvedValueOnce({ rows: [] });

    const remaining = await service.removeAttachment(1, '0', { emp_id: 'HR-1' });

    expect(deleteStoredFile).not.toHaveBeenCalled();
    expect(remaining).toEqual([{ filename: 'b' }]);
    const [sql, params] = pool.query.mock.calls[1];
    expect(sql).toContain('archived_attachments = COALESCE(archived_attachments');
    expect(JSON.parse(params[1])).toEqual([expect.objectContaining({ filename: 'a', archived_by: 'HR-1', archived_at: expect.any(String) })]);

    pool.query.mockResolvedValueOnce({ rows: [{ attachments: [{ filename: 'a' }] }] });
    await expect(service.removeAttachment(1, '5')).rejects.toMatchObject({ status: 404, message: 'Attachment not found.' });
    pool.query.mockResolvedValueOnce({ rows: [{ attachments: [] }] });
    await expect(service.removeAttachment(1, '-1')).rejects.toMatchObject({ status: 404 });
  });

  test('getAttachment returns the entry or 404s', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ attachments: [{ filename: 'a', originalName: 'A.pdf' }] }] });
    expect(await service.getAttachment(employee, 1, '0')).toEqual({ filename: 'a', originalName: 'A.pdf' });
    expect(pool.query.mock.calls[0][1]).toEqual([1, false, 'IT']);
    expect(pool.query.mock.calls[0][0]).toContain("a.target_audience = 'All Employees' OR a.department = $3");

    pool.query.mockResolvedValueOnce({ rows: [] });
    await expect(service.getAttachment(employee, 1, '0')).rejects.toMatchObject({ status: 404, message: 'Announcement not found.' });

    pool.query.mockResolvedValueOnce({ rows: [{ attachments: [] }] });
    await expect(service.getAttachment(employee, 1, '0')).rejects.toMatchObject({ status: 404, message: 'Attachment not found.' });
  });

  test('normalizes original display names on upload and legacy download without changing stored paths', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ attachments: [] }] })
      .mockResolvedValueOnce({ rows: [] });
    const attachments = await service.addAttachment(hr, 1, {
      filename: 'stored-report.pdf', originalname: '..\\folder/report\r\n.pdf',
      size: 12, mimetype: 'application/pdf',
    });
    expect(attachments[0]).toMatchObject({
      filename: 'stored-report.pdf', originalName: 'report__.pdf', mimetype: 'application/pdf',
    });
    expect(JSON.parse(pool.query.mock.calls[1][1][0])[0].originalName).toBe('report__.pdf');

    const legacy = { filename: 'old-report.pdf', originalName: 'C:\\folder\\report\u0000.pdf' };
    pool.query.mockResolvedValueOnce({ rows: [{ attachments: [legacy] }] });
    expect(await service.getAttachment(hr, 1, '0')).toEqual({
      filename: 'old-report.pdf', originalName: 'report_.pdf',
    });
    expect(legacy.originalName).toBe('C:\\folder\\report\u0000.pdf');
  });

  test('deleting an announcement archives it (records retention); lists skip archived ones', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 5 }] });
    await service.deleteAnnouncement(5, { emp_id: 'HR-1' });
    const [sql, params] = pool.query.mock.calls.at(-1);
    expect(sql).toContain('UPDATE announcements SET archived_at = NOW()');
    expect(sql).not.toMatch(/DELETE FROM/);
    expect(params).toEqual([5, 'HR-1']);
    pool.query.mockResolvedValueOnce({ rows: [] });
    await expect(service.deleteAnnouncement(5)).rejects.toMatchObject({ status: 404 });
  });
});
