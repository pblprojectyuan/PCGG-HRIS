const { createTrainingService } = require('./training-service');

describe('learning and development training service', () => {
  let pool;
  let service;

  beforeEach(() => {
    pool = { query: jest.fn() };
    service = createTrainingService(pool);
  });

  test('scopes non-privileged training lists to the authenticated employee', async () => {
    pool.query.mockResolvedValue({ rows: [{ training_id: 'TR-1', emp_id: 'EMP-1' }] });

    const result = await service.listRecords(
      { emp_id: 'EMP-1', role: 'Regular Employee' },
      { emp_id: 'EMP-2', status: 'Verified' }
    );

    expect(result).toEqual([{ training_id: 'TR-1', emp_id: 'EMP-1' }]);
    expect(pool.query.mock.calls[0][0]).toContain('emp_id = $1');
    expect(pool.query.mock.calls[0][0]).toContain('status = $2');
    expect(pool.query.mock.calls[0][1]).toEqual(['EMP-1', 'Verified']);
  });

  test('allows payroll view roles to filter training records by employee ID', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await service.listRecords(
      { emp_id: 'PAY-1', role: 'Payroll Officer' },
      { emp_id: 'EMP-2' }
    );

    expect(pool.query.mock.calls[0][1]).toEqual(['EMP-2']);
    expect(pool.query.mock.calls[0][0]).toContain('ORDER BY date_completed DESC');
  });

  test('prevents non-HR users from creating training records for another employee', async () => {
    await expect(service.createRecord(
      { emp_id: 'EMP-1', role: 'Regular Employee' },
      { training_id: 'TR-1', emp_id: 'EMP-2' }
    )).rejects.toMatchObject({ status: 403, message: 'Access denied.' });

    expect(pool.query).not.toHaveBeenCalled();
  });

  test('creates an employee-owned record with Pending default and audit entry', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ training_id: 'TR-1', emp_id: 'EMP-1', status: 'Pending' }] })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });

    const result = await service.createRecord(
      { emp_id: 'EMP-1', role: 'Regular Employee' },
      { training_id: 'TR-1', title: 'Safety', provider: 'PCGG', type: 'Seminar', hours: 4 }
    );

    expect(result).toEqual({ training_id: 'TR-1', emp_id: 'EMP-1', status: 'Pending' });
    expect(pool.query.mock.calls[0][1]).toEqual([
      'TR-1', 'EMP-1', 'Safety', 'PCGG', 'Seminar', undefined, 4, undefined, 'Pending',
    ]);
    expect(pool.query.mock.calls[1][1][1]).toBe('TRAINING_CREATED');
  });

  test('rejects updates to another employee record and non-HR verification status changes', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ training_id: 'TR-1', emp_id: 'EMP-2' }] });
    await expect(service.updateRecord(
      { emp_id: 'EMP-1', role: 'Regular Employee' }, 'TR-1', { title: 'Changed' }
    )).rejects.toMatchObject({ status: 403, message: 'Access denied.' });

    pool.query.mockResolvedValueOnce({ rows: [{ training_id: 'TR-2', emp_id: 'EMP-1' }] });
    await expect(service.updateRecord(
      { emp_id: 'EMP-1', role: 'Regular Employee' }, 'TR-2', { status: 'Verified' }
    )).rejects.toMatchObject({ status: 403, message: 'Only HR can verify or reject training records.' });
    expect(pool.query).toHaveBeenCalledTimes(2);
  });

  test('updates an owned record and writes old/new audit values', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{
        training_id: 'TR-1', emp_id: 'EMP-1', title: 'Safety', provider: 'Old', type: 'Seminar',
        status: 'Pending', hours: 4,
      }] })
      .mockResolvedValueOnce({ rows: [{
        training_id: 'TR-1', emp_id: 'EMP-1', title: 'Safety', provider: 'New', type: 'Seminar',
        status: 'Pending', hours: 4,
      }] })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });

    const result = await service.updateRecord(
      { emp_id: 'EMP-1', role: 'Regular Employee' }, 'TR-1', { provider: 'New' }
    );

    expect(result.provider).toBe('New');
    expect(pool.query.mock.calls[1][1]).toEqual(['TR-1', undefined, 'New', undefined, undefined, undefined, undefined, undefined]);
    expect(pool.query.mock.calls[2][1][1]).toBe('TRAINING_UPDATED');
    expect(JSON.parse(pool.query.mock.calls[2][1][4])).toEqual({
      title: 'Safety', provider: 'Old', type: 'Seminar', status: 'Pending', hours: 4,
    });
    expect(JSON.parse(pool.query.mock.calls[2][1][5])).toEqual({
      title: 'Safety', provider: 'New', type: 'Seminar', status: 'Pending', hours: 4,
    });
  });

  test('returns null for missing training record', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await expect(service.updateRecord({ emp_id: 'HR-1', role: 'HR Administrator' }, 'MISSING', {}))
      .resolves.toBeNull();
  });

  test('lists promotion requirements with position and salary-grade projections', async () => {
    pool.query.mockResolvedValue({ rows: [{ req_id: 'REQ-1', salary_increase: 5000 }] });

    await expect(service.listPromotionRequirements()).resolves.toEqual([{ req_id: 'REQ-1', salary_increase: 5000 }]);
    expect(pool.query.mock.calls[0][0]).toContain('LEFT JOIN salary_grades fsg');
    expect(pool.query.mock.calls[0][0]).toContain('salary_increase');
  });

  test('creates a promotion requirement and serializes required certifications', async () => {
    pool.query.mockResolvedValue({ rows: [{ req_id: 'REQ-1' }] });

    await expect(service.createPromotionRequirement({
      req_id: 'REQ-1', target_position: 2, from_position: 1,
      required_certifications: ['CPA', 'CSE'],
    })).resolves.toEqual({ req_id: 'REQ-1' });

    expect(pool.query.mock.calls[0][1]).toEqual([
      'REQ-1', 2, 1, undefined, undefined, JSON.stringify(['CPA', 'CSE']), undefined, undefined, undefined,
    ]);
  });
});
