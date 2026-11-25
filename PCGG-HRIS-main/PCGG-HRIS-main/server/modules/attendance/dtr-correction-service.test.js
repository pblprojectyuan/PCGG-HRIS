const { createDtrCorrectionService } = require('./dtr-correction-service');

describe('attendance DTR correction service', () => {
  let pool;
  let service;
  const admin = { emp_id: 'HR-1', role: 'HR Administrator' };
  const employee = { emp_id: 'PCGG-2024-001', role: 'Regular Employee' };

  beforeEach(() => {
    pool = { query: jest.fn() };
    pool.connect = jest.fn(async () => ({ query: pool.query, release: jest.fn() }));
    service = createDtrCorrectionService(pool);
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => jest.restoreAllMocks());

  describe('listCorrections', () => {
    test('scopes regular employees to their own requests and applies filters', async () => {
      pool.query.mockResolvedValue({ rows: [{ id: 1 }] });

      const rows = await service.listCorrections(employee, {
        status: 'Pending', correction_date_from: '2026-01-01', correction_date_to: '2026-01-31',
      });

      expect(rows).toEqual([{ id: 1, can_review: false }]);
      const [sql, params] = pool.query.mock.calls[0];
      expect(sql).toContain('WHERE dc.emp_id = $1');
      expect(sql).toContain('dc.archived_at IS NULL');
      expect(sql).toContain('dc.status = $2');
      expect(sql).toContain('dc.correction_date >= $3');
      expect(sql).toContain('dc.correction_date <= $4');
      expect(params).toEqual(['PCGG-2024-001', 'Pending', '2026-01-01', '2026-01-31']);
    });

    test('scopes supervisors by department and admins to everything', async () => {
      pool.query.mockResolvedValue({ rows: [] });

      await service.listCorrections({ emp_id: 'S', role: 'Department Supervisor', department: 'HRDD' });
      expect(pool.query.mock.calls[0][0]).toContain('WHERE e.department = $1');
      expect(pool.query.mock.calls[0][1]).toEqual(['HRDD']);

      await service.listCorrections(admin);
      expect(pool.query.mock.calls[1][0]).toContain('WHERE 1=1');
      expect(pool.query.mock.calls[1][1]).toEqual([]);
    });

    test('lets payroll see requests and exposes review permissions for each filer', async () => {
      pool.query.mockResolvedValue({ rows: [
        { id: 1, status: 'Pending', emp_id: 'EMP', filed_by: 'EMP', filed_by_role: 'Regular Employee' },
        { id: 2, status: 'Pending', emp_id: 'HR', filed_by: 'HR', filed_by_role: 'HR Administrator' },
        { id: 3, status: 'Pending', emp_id: 'EMP', filed_by: null, filed_by_role: null },
      ] });
      const rows = await service.listCorrections({ emp_id: 'PAY', role: 'Payroll Officer' });
      expect(pool.query.mock.calls[0][0]).toContain('WHERE 1=1');
      expect(rows.map(row => row.can_review)).toEqual([true, false, false]);
    });
  });

  describe('createCorrection', () => {
    const body = {
      emp_id: 'PCGG-2024-001', attendance_id: 5, correction_date: '2026-01-05',
      field_to_correct: 'time_in', corrected_value: '08:00', reason: 'Forgot to punch',
    };

    test('denies non-admins filing for another employee', async () => {
      await expect(service.createCorrection(employee, { ...body, emp_id: 'PCGG-2024-002' }))
        .rejects.toMatchObject({ status: 403, message: 'Access denied.' });
      expect(pool.query).not.toHaveBeenCalled();
    });

    test('allows a Super Administrator to file their own correction', async () => {
      pool.query.mockResolvedValueOnce({ rows: [{ id: 5, emp_id: body.emp_id, date: body.correction_date }] })
        .mockResolvedValueOnce({ rows: [{ id: 9 }] }).mockResolvedValueOnce({ rows: [] });
      await service.createCorrection({ emp_id: body.emp_id, role: 'Super Administrator' }, body);
      expect(pool.query.mock.calls[1][1].slice(-2)).toEqual([body.emp_id, 'Super Administrator']);
    });

    test.each([
      ['attendance_id'], ['correction_date'], ['field_to_correct'], ['corrected_value'], ['reason'],
    ])('requires %s', async (field) => {
      await expect(service.createCorrection(employee, { ...body, [field]: undefined }))
        .rejects.toMatchObject({ status: 400, message: `${field} is required.` });
    });

    test('returns 404 when the attendance record does not exist', async () => {
      pool.query.mockResolvedValueOnce({ rows: [] });
      await expect(service.createCorrection(employee, body))
        .rejects.toMatchObject({ status: 404, message: 'Attendance record not found.' });
    });

    test('rejects attendance records owned by another employee', async () => {
      pool.query.mockResolvedValueOnce({ rows: [{ id: 5, emp_id: 'PCGG-2024-099' }] });
      await expect(service.createCorrection(employee, body))
        .rejects.toMatchObject({ status: 403 });
    });

    test('rejects a correction date that does not match the selected attendance', async () => {
      pool.query.mockResolvedValueOnce({ rows: [{ id: 5, emp_id: body.emp_id, date: '2026-01-06' }] });
      await expect(service.createCorrection(employee, body)).rejects.toMatchObject({ status: 400 });
      expect(pool.query).toHaveBeenCalledTimes(1);
    });

    test('inserts a Pending correction and audits it', async () => {
      pool.query
        .mockResolvedValueOnce({ rows: [{ id: 5, emp_id: 'PCGG-2024-001', date: body.correction_date }] })
        .mockResolvedValueOnce({ rows: [{ id: 9, status: 'Pending' }] })
        .mockResolvedValueOnce({ rows: [] });

      const result = await service.createCorrection(employee, body);

      expect(result).toEqual({ id: 9, status: 'Pending' });
      const insertParams = pool.query.mock.calls[1][1];
      expect(insertParams[0]).toMatch(/^DTRC001\d+$/);
      expect(insertParams.slice(1)).toEqual([
        'PCGG-2024-001', 5, '2026-01-05', 'time_in', null, '08:00', 'Forgot to punch', null,
        employee.emp_id, employee.role,
      ]);
      expect(pool.query.mock.calls[2][1][1]).toBe('DTR_CORRECTION_SUBMITTED');
    });

    test('does not fail when audit logging fails', async () => {
      pool.query
        .mockResolvedValueOnce({ rows: [{ id: 5, emp_id: 'PCGG-2024-001', date: body.correction_date }] })
        .mockResolvedValueOnce({ rows: [{ id: 9 }] })
        .mockRejectedValueOnce(new Error('audit down'));

      await expect(service.createCorrection(employee, body)).resolves.toEqual({ id: 9 });
    });
  });

  describe('attachSupportingDocument', () => {
    test('returns 404 when the correction is missing', async () => {
      pool.query.mockResolvedValueOnce({ rows: [] });
      await expect(service.attachSupportingDocument(employee, 1, 'f.pdf'))
        .rejects.toMatchObject({ status: 404, message: 'DTR correction not found.' });
    });

    test('denies other employees', async () => {
      pool.query.mockResolvedValueOnce({ rows: [{ id: 1, emp_id: 'OTHER' }] });
      await expect(service.attachSupportingDocument(employee, 1, 'f.pdf'))
        .rejects.toMatchObject({ status: 403 });
    });

    test('stores the filename for the owner', async () => {
      pool.query
        .mockResolvedValueOnce({ rows: [{ id: 1, emp_id: employee.emp_id }] })
        .mockResolvedValueOnce({ rows: [{ id: 1, supporting_document: 'f.pdf' }] });

      const result = await service.attachSupportingDocument(employee, 1, 'f.pdf');

      expect(result).toEqual({
        message: 'Supporting document uploaded successfully.',
        filename: 'f.pdf',
        correction: { id: 1, supporting_document: 'f.pdf' },
      });
      expect(pool.query.mock.calls[1][1]).toEqual([1, 'f.pdf']);
    });
  });

  describe('reviewCorrection', () => {
    const correction = {
      id: 1, emp_id: 'PCGG-2024-001', correction_id: 'DTRC1', attendance_id: 5,
      field_to_correct: 'time_in', corrected_value: '08:00', current_value: '09:00',
      status: 'Pending', filed_by: 'PCGG-2024-001', filed_by_role: 'Regular Employee',
    };

    function setup(row = correction) {
      pool.query.mockImplementation(async (sql, params) => {
        if (sql.startsWith('SELECT * FROM dtr_corrections')) return { rows: row ? [row] : [] };
        if (sql.startsWith('UPDATE attendance')) return { rows: [{ id: 5 }] };
        if (sql.startsWith('UPDATE dtr_corrections')) return { rows: [{ id: 1, status: params[1] }] };
        return { rows: [] };
      });
    }

    test('only another HR administrator can review a Super Administrator filing', async () => {
      const request = { ...correction, filed_by: 'SUPER-1', filed_by_role: 'Super Administrator' };
      for (const reviewer of [
        { emp_id: 'SUPER-2', role: 'Super Administrator' },
        { emp_id: 'PAY-1', role: 'Payroll Officer' },
        { emp_id: request.emp_id, role: 'HR Administrator' },
      ]) {
        setup(request);
        await expect(service.reviewCorrection(reviewer, 1, { status: 'Approved' }))
          .rejects.toMatchObject({ status: 403 });
      }
      setup(request);
      await expect(service.reviewCorrection(admin, 1, { status: 'Approved' })).resolves.toBeTruthy();
    });

    test('returns 404 for unknown corrections', async () => {
      setup(null);
      await expect(service.reviewCorrection(admin, 1, { status: 'Approved' }))
        .rejects.toMatchObject({ status: 404 });
      expect(pool.query).toHaveBeenCalledWith('ROLLBACK');
    });

    test.each([admin, { emp_id: 'PAY', role: 'Payroll Officer' }])('%s can approve an ordinary request with a revised value', async reviewer => {
      setup();
      const result = await service.reviewCorrection(reviewer, 1, { status: 'Approved', approved_value: '08:30', remarks: 'ok' });
      expect(result).toEqual({ id: 1, status: 'Approved' });
      const attendance = pool.query.mock.calls.find(([sql]) => sql.startsWith('UPDATE attendance'));
      expect(attendance[0]).toContain('SET time_in = $2');
      expect(attendance[1]).toEqual([5, '08:30', correction.emp_id]);
      const update = pool.query.mock.calls.find(([sql]) => sql.startsWith('UPDATE dtr_corrections'));
      expect(update[1]).toEqual([1, 'Approved', reviewer.emp_id, 'ok', '08:30']);
      expect(update[0]).toContain('review_remarks = $4');
      expect(update[0]).not.toMatch(/[, ]remarks =/);
      expect(pool.query).toHaveBeenCalledWith('COMMIT');
    });

    test('rejects approval of a non-whitelisted field', async () => {
      setup({ ...correction, field_to_correct: 'emp_id; DROP' });
      await expect(service.reviewCorrection(admin, 1, { status: 'Approved' }))
        .rejects.toMatchObject({ status: 400 });
      expect(pool.query.mock.calls.some(([sql]) => sql.startsWith('UPDATE'))).toBe(false);
      expect(pool.query).toHaveBeenCalledWith('ROLLBACK');
    });

    test('rejection does not touch attendance and is audited as rejected', async () => {
      setup();
      await service.reviewCorrection(admin, 1, { status: 'Rejected', remarks: 'Not supported' });
      expect(pool.query.mock.calls.some(([sql]) => sql.startsWith('UPDATE attendance'))).toBe(false);
      const audit = pool.query.mock.calls.find(([sql]) => sql.includes('INSERT INTO audit_trail'));
      expect(audit[1][1]).toBe('DTR_CORRECTION_REJECTED');
    });

    test.each(['HR Administrator', 'Payroll Officer'])('only Super Administrator can review requests filed by %s', async role => {
      setup({ ...correction, filed_by: 'PRIVILEGED', filed_by_role: role });
      await expect(service.reviewCorrection(admin, 1, { status: 'Approved' })).rejects.toMatchObject({ status: 403 });
      await expect(service.reviewCorrection({ emp_id: 'SUPER', role: 'Super Administrator' }, 1, { status: 'Approved' }))
        .resolves.toMatchObject({ status: 'Approved' });
    });

    test('denies self-review and unknown legacy filer to HR and payroll', async () => {
      setup({ ...correction, filed_by: admin.emp_id, filed_by_role: 'HR Administrator' });
      await expect(service.reviewCorrection(admin, 1, { status: 'Approved' })).rejects.toMatchObject({ status: 403 });
      setup({ ...correction, filed_by: null, filed_by_role: null });
      await expect(service.reviewCorrection({ emp_id: 'PAY', role: 'Payroll Officer' }, 1, { status: 'Approved' }))
        .rejects.toMatchObject({ status: 403 });
      await expect(service.reviewCorrection({ emp_id: 'SUPER', role: 'Super Administrator' }, 1, { status: 'Approved' }))
        .resolves.toMatchObject({ status: 'Approved' });
    });

    test('denies HR and payroll review of their own DTR even when filed by someone else', async () => {
      for (const reviewer of [admin, { emp_id: 'PAY', role: 'Payroll Officer' }]) {
        setup({ ...correction, emp_id: reviewer.emp_id, filed_by: 'SUPER', filed_by_role: 'Super Administrator' });
        await expect(service.reviewCorrection(reviewer, 1, { status: 'Approved' }))
          .rejects.toMatchObject({ status: 403 });
      }
    });

    test('rejects supervisors, completed requests and invalid revisions', async () => {
      await expect(service.reviewCorrection({ emp_id: 'SUP', role: 'Department Supervisor' }, 1, { status: 'Approved' }))
        .rejects.toMatchObject({ status: 403 });
      setup({ ...correction, status: 'Approved' });
      await expect(service.reviewCorrection(admin, 1, { status: 'Approved' })).rejects.toMatchObject({ status: 409 });
      setup();
      await expect(service.reviewCorrection(admin, 1, { status: 'Approved', approved_value: '25:99' }))
        .rejects.toMatchObject({ status: 400 });
      expect(pool.query.mock.calls.some(([sql]) => sql.startsWith('UPDATE attendance'))).toBe(false);
    });

    test('rolls back if the attendance record cannot be updated', async () => {
      setup();
      const original = pool.query.getMockImplementation();
      pool.query.mockImplementation((sql, params) => sql.startsWith('UPDATE attendance')
        ? Promise.resolve({ rows: [] }) : original(sql, params));
      await expect(service.reviewCorrection(admin, 1, { status: 'Approved' })).rejects.toMatchObject({ status: 404 });
      expect(pool.query).toHaveBeenCalledWith('ROLLBACK');
      expect(pool.query.mock.calls.some(([sql]) => sql.startsWith('UPDATE dtr_corrections'))).toBe(false);
    });

    test('rolls back attendance changes when the correction update fails', async () => {
      setup();
      const original = pool.query.getMockImplementation();
      pool.query.mockImplementation((sql, params) => sql.startsWith('UPDATE dtr_corrections')
        ? Promise.reject(new Error('update failed')) : original(sql, params));
      await expect(service.reviewCorrection(admin, 1, { status: 'Approved' })).rejects.toThrow('update failed');
      expect(pool.query).toHaveBeenCalledWith('ROLLBACK');
      expect(pool.query).not.toHaveBeenCalledWith('COMMIT');
    });
  });

  describe('getDocumentCorrection', () => {
    test('404 when correction missing', async () => {
      pool.query.mockResolvedValueOnce({ rows: [] });
      await expect(service.getDocumentCorrection(employee, 1))
        .rejects.toMatchObject({ status: 404, message: 'DTR correction not found.' });
    });

    test('403 for other employees, allowed for supervisors', async () => {
      pool.query.mockResolvedValue({ rows: [{ emp_id: 'OTHER', supporting_document: 'f.pdf' }] });
      await expect(service.getDocumentCorrection(employee, 1)).rejects.toMatchObject({ status: 403 });
      await expect(service.getDocumentCorrection({ emp_id: 'S', role: 'Department Supervisor' }, 1))
        .resolves.toMatchObject({ supporting_document: 'f.pdf' });
    });

    test('404 when no document is attached', async () => {
      pool.query.mockResolvedValueOnce({ rows: [{ emp_id: employee.emp_id, supporting_document: null }] });
      await expect(service.getDocumentCorrection(employee, 1))
        .rejects.toMatchObject({ status: 404, message: 'No supporting document attached.' });
    });
  });
});
