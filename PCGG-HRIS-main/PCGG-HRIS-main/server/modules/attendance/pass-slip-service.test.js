const { createPassSlipService } = require('./pass-slip-service');

describe('attendance pass slip service', () => {
  let pool;
  let service;
  const admin = { emp_id: 'HR-1', role: 'HR Administrator' };
  const employee = { emp_id: 'PCGG-2024-001', role: 'Regular Employee' };

  beforeEach(() => {
    pool = { query: jest.fn() };
    service = createPassSlipService(pool);
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => jest.restoreAllMocks());

  describe('listPassSlips', () => {
    test('scopes employees to own slips with all filters', async () => {
      pool.query.mockResolvedValue({ rows: [{ id: 1 }] });

      const rows = await service.listPassSlips(employee, {
        date_from: '2026-01-01', date_to: '2026-01-31', status: 'Pending',
      });

      expect(rows).toEqual([{ id: 1, can_review: false }]);
      const [sql, params] = pool.query.mock.calls[0];
      expect(sql).toContain('WHERE ps.emp_id = $1');
      expect(sql).toContain('ps.date >= $2');
      expect(sql).toContain('ps.date <= $3');
      expect(sql).toContain('ps.status = $4');
      expect(sql).toContain('ORDER BY ps.date DESC');
      expect(params).toEqual(['PCGG-2024-001', '2026-01-01', '2026-01-31', 'Pending']);
    });

    test('scopes supervisors by department and admins to all', async () => {
      pool.query.mockResolvedValue({ rows: [] });
      await service.listPassSlips({ emp_id: 'S', role: 'Department Supervisor', department: 'HRDD' });
      expect(pool.query.mock.calls[0][0]).toContain('WHERE e.department = $1');
      await service.listPassSlips(admin);
      expect(pool.query.mock.calls[1][0]).toContain('WHERE 1=1');
    });
  });

  describe('createPassSlip', () => {
    const body = {
      emp_id: 'PCGG-2024-001', date: '2026-06-10', time_out: '09:00', time_in: '10:00',
      destination: 'CSC', purpose: 'Errand',
    };

    test('denies non-admins filing for someone else', async () => {
      await expect(service.createPassSlip(employee, { ...body, emp_id: 'PCGG-2024-002' }))
        .rejects.toMatchObject({ status: 403, message: 'Access denied.' });
      expect(pool.query).not.toHaveBeenCalled();
    });

    test.each(['date', 'time_out', 'time_in', 'purpose'])('requires %s', async (field) => {
      await expect(service.createPassSlip(employee, { ...body, [field]: undefined }))
        .rejects.toMatchObject({ status: 400, message: `${field} is required.` });
    });

    test('requires time_in later than time_out', async () => {
      await expect(service.createPassSlip(employee, { ...body, time_in: '09:00' }))
        .rejects.toMatchObject({ status: 400, message: 'time_in must be later than time_out.' });
    });

    test('rejects past dates using the database date', async () => {
      pool.query.mockResolvedValueOnce({ rows: [{ today: '2026-06-11' }] });
      await expect(service.createPassSlip(employee, body))
        .rejects.toMatchObject({ status: 400, message: 'date cannot be in the past.' });
    });

    test('maps a failed date lookup to a coded 500', async () => {
      pool.query.mockRejectedValueOnce(new Error('db down'));
      await expect(service.createPassSlip(employee, body))
        .rejects.toMatchObject({ status: 500, code: 'PASS_SLIP_DATE_CHECK_FAILED' });
    });

    test('inserts a Pending slip and audits it', async () => {
      pool.query
        .mockResolvedValueOnce({ rows: [{ today: '2026-06-10' }] })
        .mockResolvedValueOnce({ rows: [{ id: 3, status: 'Pending' }] })
        .mockResolvedValueOnce({ rows: [] });

      const result = await service.createPassSlip(employee, body);

      expect(result).toEqual({ id: 3, status: 'Pending' });
      const params = pool.query.mock.calls[1][1];
      expect(params[0]).toMatch(/^PS001\d+$/);
      expect(params.slice(1)).toEqual(['PCGG-2024-001', '2026-06-10', '09:00', '10:00', 'CSC', 'Errand', null, employee.emp_id, employee.role]);
      expect(pool.query.mock.calls[2][1][1]).toBe('PASS_SLIP_SUBMITTED');
    });
  });

  describe('reviewPassSlip', () => {
    const slip = { id: 1, emp_id: 'PCGG-2024-001', date: '2026-06-10', pass_slip_id: 'PS1', status: 'Pending', filed_by: 'PCGG-2024-001', filed_by_role: 'Regular Employee' };

    test.each([null, 'Super Administrator'])('limits legacy or %s filings to a different HR reviewer', async role => {
      const request = { ...slip, filed_by: role ? 'SUPER-1' : null, filed_by_role: role };
      for (const reviewer of [{ emp_id: 'SUPER-2', role: 'Super Administrator' }, { emp_id: request.emp_id, role: 'HR Administrator' }]) {
        pool.query.mockResolvedValueOnce({ rows: [request] });
        await expect(service.reviewPassSlip(reviewer, 1, { status: 'Rejected' })).rejects.toMatchObject({ status: 403 });
      }
      pool.query.mockResolvedValueOnce({ rows: [request] }).mockResolvedValueOnce({ rows: [{ id: 1 }] }).mockResolvedValueOnce({ rows: [] });
      await expect(service.reviewPassSlip(admin, 1, { status: 'Rejected' })).resolves.toBeTruthy();
    });

    test('404 for unknown slip', async () => {
      pool.query.mockResolvedValueOnce({ rows: [] });
      await expect(service.reviewPassSlip(admin, 1, { status: 'Approved' }))
        .rejects.toMatchObject({ status: 404, message: 'Pass slip not found.' });
    });

    test('approval marks attendance as Official Business and audits', async () => {
      pool.query
        .mockResolvedValueOnce({ rows: [slip] })
        .mockResolvedValueOnce({ rows: [{ id: 1, status: 'Approved' }] })
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [] });

      const result = await service.reviewPassSlip(admin, 1, { status: 'Approved', remarks: 'ok' });

      expect(result).toEqual({ id: 1, status: 'Approved' });
      expect(pool.query.mock.calls[2][0]).toContain("status = 'Official Business'");
      expect(pool.query.mock.calls[2][1]).toEqual(['PCGG-2024-001', '2026-06-10']);
      expect(pool.query.mock.calls[3][1][1]).toBe('PASS_SLIP_APPROVED');
    });

    test('rejection leaves attendance untouched', async () => {
      pool.query
        .mockResolvedValueOnce({ rows: [slip] })
        .mockResolvedValueOnce({ rows: [{ id: 1, status: 'Rejected' }] })
        .mockRejectedValueOnce(new Error('audit down'));

      await expect(service.reviewPassSlip(admin, 1, { status: 'Rejected' }))
        .resolves.toEqual({ id: 1, status: 'Rejected' });
      expect(pool.query).toHaveBeenCalledTimes(3);
    });
  });
});
