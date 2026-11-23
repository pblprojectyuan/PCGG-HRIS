jest.mock('./administrative-case-service', () => ({ createAdministrativeCaseService: jest.fn() }));
jest.mock('./license-service', () => ({ createLicenseService: jest.fn() }));

const { createAdministrativeCaseService } = require('./administrative-case-service');
const { createLicenseService } = require('./license-service');
const { createComplianceReviewService } = require('./compliance-review-service');

const superUser = { emp_id: 'SUPER-1', role: 'Super Administrator' };
const hr = { emp_id: 'HR-1', role: 'HR Administrator' };

describe('compliance review requests', () => {
  let pool, client, service, caseService, licenseService;
  beforeEach(() => {
    jest.clearAllMocks();
    client = { query: jest.fn(), release: jest.fn() };
    pool = { query: jest.fn(), connect: jest.fn().mockResolvedValue(client) };
    caseService = { validateNewCase: jest.fn().mockResolvedValue({}), createCase: jest.fn().mockResolvedValue({ id: 7 }) };
    licenseService = {
      validateNewLicense: jest.fn().mockResolvedValue({ eligibility: { eligibility_id: 'PDS-1' } }),
      createLicense: jest.fn().mockResolvedValue({ id: 8 }),
    };
    createAdministrativeCaseService.mockReturnValue(caseService);
    createLicenseService.mockReturnValue(licenseService);
    service = createComplianceReviewService(pool);
  });

  test.each(['case', 'license'])('queues a validated %s submission without creating the active record', async kind => {
    pool.query.mockResolvedValue({ rows: [{ id: 1, status: 'Pending' }] });
    const data = { emp_id: 'EMP-1', description: 'Case details', issuing_authority: 'Agency', ignored: 'untrusted' };
    await expect(service.submit(kind, superUser, data)).resolves.toEqual({ id: 1, status: 'Pending' });
    expect(caseService.createCase).not.toHaveBeenCalled();
    expect(licenseService.createLicense).not.toHaveBeenCalled();
    const [sql, args] = pool.query.mock.calls[0];
    expect(sql).toContain('INSERT INTO compliance_review_requests');
    expect(JSON.parse(args[3])).not.toHaveProperty('ignored');
    expect(args.slice(0, 3)).toEqual([kind, 'EMP-1', 'SUPER-1']);
    if (kind === 'license') expect(JSON.parse(args[4])).toEqual({ eligibility_id: 'PDS-1' });
  });

  test('denies a non-super filer and propagates validation errors without queueing', async () => {
    await expect(service.submit('case', hr, {})).rejects.toMatchObject({ status: 403 });
    caseService.validateNewCase.mockRejectedValue(Object.assign(new Error('Invalid case'), { status: 400 }));
    await expect(service.submit('case', superUser, { emp_id: 'EMP-1' })).rejects.toMatchObject({ status: 400 });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test.each(['case', 'license'])('approves %s atomically and attributes review to HR', async kind => {
    const request = { id: 1, kind, emp_id: 'EMP-1', filed_by: 'SUPER-1', status: 'Pending',
      payload: { emp_id: 'EMP-1' }, eligibility_snapshot: { eligibility_id: 'PDS-1' } };
    client.query.mockImplementation(async sql => {
      if (sql.startsWith('SELECT * FROM compliance_review_requests')) return { rows: [request] };
      if (sql.startsWith('UPDATE compliance_review_requests')) return { rows: [{ ...request, status: 'Approved' }] };
      return { rows: [] };
    });
    await expect(service.review(kind, 1, hr, { status: 'Approved' })).resolves.toMatchObject({ status: 'Approved' });
    expect(client.query).toHaveBeenCalledWith('BEGIN');
    expect(client.query).toHaveBeenCalledWith('COMMIT');
    expect(client.release).toHaveBeenCalled();
    if (kind === 'case') {
      expect(createAdministrativeCaseService).toHaveBeenCalledWith(client, { strictAudit: true });
      expect(caseService.createCase).toHaveBeenCalledWith(hr, request.payload, { approvedRequest: true });
    } else {
      expect(createLicenseService).toHaveBeenCalledWith(client, { strictAudit: true });
      expect(licenseService.createLicense).toHaveBeenCalledWith(hr, request.payload, { expectedEligibility: request.eligibility_snapshot });
    }
  });

  test('rejection does not create an active record; self-review and repeat review fail', async () => {
    const row = { id: 1, kind: 'case', emp_id: 'HR-SELF', filed_by: 'SUPER-1', status: 'Pending' };
    client.query.mockImplementation(async sql => {
      if (sql.startsWith('SELECT * FROM')) return { rows: [row] };
      if (sql.startsWith('UPDATE compliance')) return { rows: [{ ...row, status: 'Rejected' }] };
      return { rows: [] };
    });
    await expect(service.review('case', 1, superUser, { status: 'Rejected', remarks: 'No' })).rejects.toMatchObject({ status: 403 });
    await expect(service.review('case', 1, { ...hr, emp_id: 'HR-SELF' }, { status: 'Rejected', remarks: 'No' }))
      .rejects.toMatchObject({ status: 403 });
    await expect(service.review('case', 1, hr, { status: 'Rejected', remarks: 'No' })).resolves.toMatchObject({ status: 'Rejected' });
    expect(caseService.createCase).not.toHaveBeenCalled();
    row.status = 'Rejected';
    await expect(service.review('case', 1, hr, { status: 'Approved' })).rejects.toMatchObject({ status: 409 });
  });

  test('rolls back approval when record creation fails', async () => {
    client.query.mockImplementation(async sql => sql.startsWith('SELECT * FROM')
      ? { rows: [{ emp_id: 'EMP-1', filed_by: 'SUPER-1', status: 'Pending', payload: {} }] }
      : { rows: [] });
    caseService.createCase.mockRejectedValue(new Error('insert failed'));
    await expect(service.review('case', 1, hr, { status: 'Approved' })).rejects.toThrow('insert failed');
    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
    expect(client.query).not.toHaveBeenCalledWith('COMMIT');
    expect(client.query.mock.calls.some(([sql]) => sql.startsWith('UPDATE compliance'))).toBe(false);
  });

  test('list hides review controls from super users and the affected HR employee', async () => {
    pool.query.mockResolvedValue({ rows: [{ status: 'Pending', emp_id: 'HR-1', filed_by: 'SUPER-1' }] });
    await expect(service.list('case', superUser)).resolves.toEqual([expect.objectContaining({ can_review: false })]);
    await expect(service.list('case', hr)).resolves.toEqual([expect.objectContaining({ can_review: false })]);
    await expect(service.list('case', { ...hr, emp_id: 'HR-2' })).resolves.toEqual([expect.objectContaining({ can_review: true })]);
    await expect(service.list('case', { role: 'Regular Employee' })).rejects.toMatchObject({ status: 403 });
  });

  test('linked report subjects cannot review and approval updates its status atomically', async () => {
    const request = { id: 4, emp_id: 'EMP-2', filed_by: 'SUPER-1', status: 'Pending', internal_report_id: 3, payload: {} };
    const report = { filed_by: 'EMP-1', subject_emp_ids: ['HR-1'], review_request_id: 4, status: 'Awaiting HR Approval' };
    client.query.mockImplementation(async sql => {
      if (sql.startsWith('SELECT * FROM compliance_review_requests')) return { rows: [request] };
      if (sql.startsWith('SELECT * FROM internal_reports')) return { rows: [report] };
      if (sql.startsWith('UPDATE compliance_review_requests')) return { rows: [{ status: 'Approved' }] };
      return { rows: [] };
    });
    await expect(service.review('case', 4, hr, { status: 'Approved' })).rejects.toMatchObject({ status: 403 });
    await service.review('case', 4, { ...hr, emp_id: 'HR-2' }, { status: 'Approved' });
    expect(client.query.mock.calls.find(([sql]) => sql.startsWith('UPDATE internal_reports'))[1]).toEqual([3, 'Case Opened', 7]);
    expect(client.query).toHaveBeenCalledWith('COMMIT');
  });
});
