const { createOvertimeService } = require('./overtime-service');

const memoFile = { filename: 'abc-memo.pdf', originalname: 'memo.pdf', size: 1234, mimetype: 'application/pdf' };

describe('attendance overtime service', () => {
  let pool;
  let service;

  beforeEach(() => {
    pool = { query: jest.fn() };
    service = createOvertimeService(pool);
  });

  test('scopes employee requests and applies optional filters', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 1, emp_id: 'EMP-1' }] });

    await service.listRequests(
      { emp_id: 'EMP-1', role: 'Regular Employee' },
      { status: 'Pending', overtime_date_from: '2026-10-01', compensation_type: 'Pay' }
    );

    expect(pool.query.mock.calls[0][0]).toContain('WHERE o.emp_id = $1');
    expect(pool.query.mock.calls[0][0]).toContain('o.status = $2');
    expect(pool.query.mock.calls[0][0]).toContain('o.overtime_date >= $3');
    expect(pool.query.mock.calls[0][0]).toContain('o.compensation_type = $4');
    expect(pool.query.mock.calls[0][1]).toEqual(['EMP-1', 'Pending', '2026-10-01', 'Pay']);
  });

  test('scopes department supervisors to their department', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await service.listRequests(
      { emp_id: 'SUP-1', role: 'Department Supervisor', department: 'Finance' },
      { overtime_date_to: '2026-10-15' }
    );

    expect(pool.query.mock.calls[0][0]).toContain('WHERE e.department = $1');
    expect(pool.query.mock.calls[0][1]).toEqual(['Finance', '2026-10-15']);
  });

  test('prevents an employee from filing for another employee', async () => {
    await expect(service.createRequest(
      { emp_id: 'EMP-1', role: 'Regular Employee' },
      { emp_id: 'EMP-2', overtime_date: '2026-10-01', planned_hours: 2, reason: 'Urgent work' }
    )).rejects.toMatchObject({ status: 403, message: 'Access denied.' });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('validates required fields and Pay-only compensation', async () => {
    const user = { emp_id: 'EMP-1', role: 'Regular Employee' };
    await expect(service.createRequest(user, { emp_id: 'EMP-1', planned_hours: 2, reason: 'Work' }))
      .rejects.toMatchObject({ status: 400, message: 'overtime_date is required.' });
    await expect(service.createRequest(user, { emp_id: 'EMP-1', overtime_date: '2026-10-01', reason: 'Work' }))
      .rejects.toMatchObject({ status: 400, message: 'planned_hours is required.' });
    await expect(service.createRequest(user, { emp_id: 'EMP-1', overtime_date: '2026-10-01', planned_hours: 2, reason: 'Work', compensation_type: 'CTO' }, memoFile))
      .rejects.toMatchObject({ status: 400, message: "compensation_type must be 'Pay'." });
  });

  test('creates a pending Pay request and records an audit entry', async () => {
    const resultRow = { id: 9, overtime_id: 'OT000123456789', emp_id: 'EMP-0001', status: 'Pending' };
    pool.query.mockResolvedValueOnce({ rows: [{ '?column?': 1 }] }).mockResolvedValueOnce({ rows: [resultRow] }).mockResolvedValueOnce({ rows: [] });
    const dateNow = jest.spyOn(Date, 'now').mockReturnValue(123456789);

    const result = await service.createRequest({ emp_id: 'EMP-0001', role: 'Regular Employee' }, {
      emp_id: 'EMP-0001', overtime_date: '2026-10-01', planned_hours: 2, reason: 'Urgent work',
    }, memoFile);

    expect(result).toEqual({ ...resultRow, memo: null });
    expect(pool.query.mock.calls[0][1]).toEqual(['EMP-0001', '2026-10-01']);
    const params = pool.query.mock.calls[1][1];
    expect(params.slice(0, 10)).toEqual([
      'OT000123456789', 'EMP-0001', '2026-10-01', 2, 'Urgent work', null, 'Pay', null, 'EMP-0001', 'Regular Employee',
    ]);
    expect(JSON.parse(params[10])).toMatchObject({
      stored_name: 'abc-memo.pdf', original_name: 'memo.pdf', size: 1234, mime: 'application/pdf', uploaded_by: 'EMP-0001',
    });
    expect(pool.query.mock.calls[2][1][1]).toBe('OVERTIME_SUBMITTED');
    dateNow.mockRestore();
  });

  test('rejects filing for a date with no attendance time-in', async () => {
    pool.query.mockResolvedValueOnce({ rows: [] });
    await expect(service.createRequest({ emp_id: 'EMP-1', role: 'Regular Employee' },
      { emp_id: 'EMP-1', overtime_date: '2026-10-01', planned_hours: 2, reason: 'Work' }, memoFile))
      .rejects.toMatchObject({ status: 400, message: expect.stringContaining('No attendance record was found') });
    const [sql, params] = pool.query.mock.calls[0];
    expect(sql).toContain('FROM attendance');
    expect(sql).toContain('time_in IS NOT NULL');
    expect(sql).toContain('archived_at IS NULL');
    expect(params).toEqual(['EMP-1', '2026-10-01']);
    expect(pool.query).toHaveBeenCalledTimes(1);
  });

  test('requires a supporting memo before filing', async () => {
    const user = { emp_id: 'EMP-1', role: 'Regular Employee' };
    await expect(service.createRequest(user, { emp_id: 'EMP-1', overtime_date: '2026-10-01', planned_hours: 2, reason: 'Work' }))
      .rejects.toMatchObject({ status: 400, message: 'Attach the memo that supports this overtime request.' });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('lists requests with memo metadata but never the stored file name', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 1, emp_id: 'EMP-1', status: 'Pending',
      memo_attachment: { stored_name: 'secret-on-disk.pdf', original_name: 'memo.pdf', size: 10, mime: 'application/pdf' } }] });
    const rows = await service.listRequests({ emp_id: 'EMP-1', role: 'Regular Employee' });
    expect(rows[0].memo).toMatchObject({ original_name: 'memo.pdf', size: 10 });
    expect(JSON.stringify(rows)).not.toContain('secret-on-disk');
    expect(rows[0].memo_attachment).toBeUndefined();
  });

  describe('memo access', () => {
    const attachment = { stored_name: 'x.pdf', original_name: 'memo.pdf' };
    const row = { emp_id: 'EMP-1', filed_by: 'EMP-1', department: 'Finance', memo_attachment: attachment };

    test.each([
      [{ emp_id: 'EMP-1', role: 'Regular Employee' }],
      [{ emp_id: 'HR-1', role: 'HR Administrator' }],
      [{ emp_id: 'SUP-1', role: 'Department Supervisor', department: 'Finance' }],
    ])('allows %j', async user => {
      pool.query.mockResolvedValue({ rows: [row] });
      await expect(service.getMemo(user, 5)).resolves.toBe(attachment);
      expect(pool.query.mock.calls[0][1]).toEqual([5]);
    });

    test.each([
      [{ emp_id: 'EMP-2', role: 'Regular Employee' }],
      [{ emp_id: 'SUP-2', role: 'Department Supervisor', department: 'Legal' }],
      [{ emp_id: 'PAY-1', role: 'Payroll Officer' }],
    ])('hides the memo from %j', async user => {
      pool.query.mockResolvedValue({ rows: [row] });
      await expect(service.getMemo(user, 5)).rejects.toMatchObject({ status: 404 });
    });

    test('reports a legacy request without a memo', async () => {
      pool.query.mockResolvedValue({ rows: [{ ...row, memo_attachment: null }] });
      await expect(service.getMemo({ emp_id: 'EMP-1', role: 'Regular Employee' }, 5))
        .rejects.toMatchObject({ status: 404, message: 'This overtime request has no memo attached.' });
    });
  });

  test('limits planned hours for new requests to a positive maximum of three', async () => {
    const user = { emp_id: 'EMP-1', role: 'Regular Employee' };
    const data = { emp_id: 'EMP-1', overtime_date: '2026-10-01', reason: 'Work' };
    for (const planned_hours of [3.01, 3.001, -1, 'abc', true]) {
      await expect(service.createRequest(user, { ...data, planned_hours }))
        .rejects.toMatchObject({ status: 400, message: 'Planned hours must be greater than zero and cannot exceed 3 hours.' });
    }
    expect(pool.query).not.toHaveBeenCalled();
    pool.query.mockResolvedValueOnce({ rows: [{ '?column?': 1 }] }).mockResolvedValueOnce({ rows: [{ id: 1 }] }).mockResolvedValueOnce({ rows: [] });
    await expect(service.createRequest(user, { ...data, planned_hours: 3 }, memoFile)).resolves.toEqual({ id: 1, memo: null });
    expect(pool.query.mock.calls[1][1][3]).toBe(3);
  });

  test('lists approved unpaid Pay requests for payroll', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 1, status: 'Approved', is_paid: false }] });

    await expect(service.listPayrollPending()).resolves.toEqual([{ id: 1, status: 'Approved', is_paid: false }]);
    expect(pool.query.mock.calls[0][0]).toContain("o.status = 'Approved'");
    expect(pool.query.mock.calls[0][0]).toContain("o.compensation_type = 'Pay'");
    expect(pool.query.mock.calls[0][0]).toContain('o.is_paid = FALSE');
  });

  test('reviews a request and records the resulting action', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 1, emp_id: 'EMP-1', overtime_id: 'OT-1', status: 'Pending' }] })
      .mockResolvedValueOnce({ rows: [{ id: 1, status: 'Approved' }] })
      .mockResolvedValueOnce({ rows: [] });

    const result = await service.reviewRequest('1', { emp_id: 'HR-1', role: 'HR Administrator' }, { status: 'Approved', remarks: 'Approved', actual_hours: 3 });

    expect(result).toMatchObject({ id: 1, status: 'Approved' });
    expect(pool.query.mock.calls[1][1]).toEqual(['1', 'Approved', 'HR-1', 'Approved', 3]);
    expect(pool.query.mock.calls[2][1][1]).toBe('OVERTIME_APPROVED');
  });

  test.each([null, 'Super Administrator'])('limits legacy or %s filings to a different HR reviewer', async role => {
    const request = { id: 1, emp_id: 'HR-SELF', overtime_id: 'OT-1', status: 'Pending',
      filed_by: role ? 'SUPER-1' : null, filed_by_role: role };
    for (const reviewer of [{ emp_id: 'SUPER-2', role: 'Super Administrator' }, { emp_id: 'HR-SELF', role: 'HR Administrator' }]) {
      pool.query.mockResolvedValueOnce({ rows: [request] });
      await expect(service.reviewRequest(1, reviewer, { status: 'Rejected' })).rejects.toMatchObject({ status: 403 });
    }
    pool.query.mockResolvedValueOnce({ rows: [request] }).mockResolvedValueOnce({ rows: [{ id: 1 }] }).mockResolvedValueOnce({ rows: [] });
    await expect(service.reviewRequest(1, { emp_id: 'HR-OTHER', role: 'HR Administrator' }, { status: 'Rejected' })).resolves.toBeTruthy();
  });

  test('returns null when reviewing an unknown request', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await expect(service.reviewRequest('missing', { emp_id: 'HR-1', role: 'HR Administrator' }, { status: 'Rejected' })).resolves.toBeNull();
    expect(pool.query).toHaveBeenCalledTimes(1);
  });

  test('restricts actual hours to HR and approved requests', async () => {
    await expect(service.recordActualHours('1', { emp_id: 'EMP-1', role: 'Regular Employee' }, 2))
      .rejects.toMatchObject({ status: 403, message: 'Access denied.' });
    await expect(service.recordActualHours('1', { emp_id: 'S1', role: 'Department Supervisor' }, 2))
      .rejects.toMatchObject({ status: 403, message: 'Access denied.' });

    pool.query.mockResolvedValueOnce({ rows: [{ id: 1, emp_id: 'EMP-1', status: 'Pending' }] });
    await expect(service.recordActualHours('1', { emp_id: 'HR-1', role: 'HR Administrator' }, 2))
      .rejects.toMatchObject({ status: 400, message: 'Actual hours can only be recorded on approved overtime requests.' });
  });

  test('records actual hours for an existing unpaid approval without resetting payment', async () => {
    const updated = { id: 1, emp_id: 'EMP-1', status: 'Approved', actual_hours: 3 };
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 1, emp_id: 'EMP-1', status: 'Approved', compensation_type: 'Pay' }] })
      .mockResolvedValueOnce({ rows: [updated] })
      .mockResolvedValueOnce({ rows: [] });

    await expect(service.recordActualHours('1', { emp_id: 'HR-1', role: 'HR Administrator' }, 3)).resolves.toMatchObject(updated);

    expect(pool.query.mock.calls[1][1]).toEqual(['1', 3]);
    expect(pool.query.mock.calls[1][0]).toContain('is_paid = FALSE');
    expect(pool.query.mock.calls[2][1][1]).toBe('OVERTIME_ACTUAL_HOURS_UPDATED');
  });

  test('approval requires valid actual hours and only HR can review', async () => {
    const hr = { emp_id: 'HR-1', role: 'HR Administrator' };
    for (const hours of [undefined, 0, -1, 100, '1.234', 'abc']) {
      await expect(service.reviewRequest('1', hr, { status: 'Approved', actual_hours: hours })).rejects.toMatchObject({ status: 400 });
    }
    await expect(service.reviewRequest('1', { role: 'Department Supervisor' }, { status: 'Approved', actual_hours: 1 }))
      .rejects.toMatchObject({ status: 403 });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('paid overtime cannot be changed', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ status: 'Approved', is_paid: true }] });
    await expect(service.recordActualHours('1', { role: 'Super Administrator' }, 2))
      .rejects.toMatchObject({ status: 409 });
  });
});
