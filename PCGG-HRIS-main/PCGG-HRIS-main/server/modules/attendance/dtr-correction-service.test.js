const { createDtrCorrectionService } = require('./dtr-correction-service');

describe('attendance DTR correction service', () => {
  let pool;
  let service;
  const admin = { emp_id: 'HR-1', role: 'HR Administrator' };
  const employee = { emp_id: 'PCGG-2024-001', role: 'Regular Employee' };

  beforeEach(() => {
    pool = { query: jest.fn() };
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

      expect(rows).toEqual([{ id: 1 }]);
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

    test('inserts a Pending correction and audits it', async () => {
      pool.query
        .mockResolvedValueOnce({ rows: [{ id: 5, emp_id: 'PCGG-2024-001' }] })
        .mockResolvedValueOnce({ rows: [{ id: 9, status: 'Pending' }] })
        .mockResolvedValueOnce({ rows: [] });

      const result = await service.createCorrection(employee, body);

      expect(result).toEqual({ id: 9, status: 'Pending' });
      const insertParams = pool.query.mock.calls[1][1];
      expect(insertParams[0]).toMatch(/^DTRC001\d+$/);
      expect(insertParams.slice(1)).toEqual([
        'PCGG-2024-001', 5, '2026-01-05', 'time_in', null, '08:00', 'Forgot to punch', null,
      ]);
      expect(pool.query.mock.calls[2][1][1]).toBe('DTR_CORRECTION_SUBMITTED');
    });

    test('does not fail when audit logging fails', async () => {
      pool.query
        .mockResolvedValueOnce({ rows: [{ id: 5, emp_id: 'PCGG-2024-001' }] })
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
    };

    test('returns 404 for unknown corrections', async () => {
      pool.query.mockResolvedValueOnce({ rows: [] });
      await expect(service.reviewCorrection(admin, 1, { status: 'Approved' }))
        .rejects.toMatchObject({ status: 404 });
    });

    test('applies the corrected value to attendance on approval', async () => {
      pool.query
        .mockResolvedValueOnce({ rows: [correction] })
        .mockResolvedValueOnce({ rows: [{ id: 1, status: 'Approved' }] })
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [] });

      const result = await service.reviewCorrection(admin, 1, { status: 'Approved', remarks: 'ok' });

      expect(result).toEqual({ id: 1, status: 'Approved' });
      expect(pool.query.mock.calls[1][1]).toEqual([1, 'Approved', 'HR-1', 'ok']);
      expect(pool.query.mock.calls[2][0]).toBe('UPDATE attendance SET time_in = $2 WHERE id = $1');
      expect(pool.query.mock.calls[2][1]).toEqual([5, '08:00']);
      expect(pool.query.mock.calls[3][1][1]).toBe('DTR_CORRECTION_APPROVED');
    });

    test('rejects approval of a non-whitelisted field', async () => {
      pool.query
        .mockResolvedValueOnce({ rows: [{ ...correction, field_to_correct: 'emp_id; DROP' }] })
        .mockResolvedValueOnce({ rows: [{ id: 1 }] });

      await expect(service.reviewCorrection(admin, 1, { status: 'Approved' }))
        .rejects.toMatchObject({ status: 400 });
      expect(pool.query).toHaveBeenCalledTimes(2);
    });

    test('rejection does not touch attendance and is audited as rejected', async () => {
      pool.query
        .mockResolvedValueOnce({ rows: [correction] })
        .mockResolvedValueOnce({ rows: [{ id: 1, status: 'Rejected' }] })
        .mockResolvedValueOnce({ rows: [] });

      await service.reviewCorrection(admin, 1, { status: 'Rejected' });

      expect(pool.query).toHaveBeenCalledTimes(3);
      expect(pool.query.mock.calls[1][1][3]).toBeNull();
      expect(pool.query.mock.calls[2][1][1]).toBe('DTR_CORRECTION_REJECTED');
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
