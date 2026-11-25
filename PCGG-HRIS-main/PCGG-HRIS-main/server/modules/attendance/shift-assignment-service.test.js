const { createShiftAssignmentService } = require('./shift-assignment-service');

describe('shift assignment service', () => {
  let pool;
  let service;

  beforeEach(() => {
    pool = { query: jest.fn() };
    service = createShiftAssignmentService(pool);
  });

  test('limits regular employees to own assignments', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await service.list({ emp_id: 'EMP-1', role: 'Regular Employee' }, {});

    expect(pool.query.mock.calls[0][0]).toContain('es.emp_id = $1');
    expect(pool.query.mock.calls[0][1]).toEqual(['EMP-1']);
  });

  test('lets HR filter assignments by employee/name and effective dates', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await service.list(
      { emp_id: 'HR-1', role: 'HR Administrator' },
      { emp_id: 'ada', date_from: '2026-01-01', date_to: '2026-12-31' }
    );

    const [sql, params] = pool.query.mock.calls[0];
    expect(sql).toContain('LOWER(CONCAT(e.first_name');
    expect(sql).toContain('es.effective_date >= $2');
    expect(sql).toContain('es.effective_date <= $3');
    expect(params).toEqual(['%ada%', '2026-01-01', '2026-12-31']);
  });

  test('validates required inputs and returns a conflict for overlapping assignments', async () => {
    await expect(service.create({}, 'HR-1'))
      .rejects.toMatchObject({ status: 400, message: 'emp_id is required.' });

    pool.query.mockResolvedValueOnce({ rows: [{ id: 1 }] });
    await expect(service.create({ emp_id: 'EMP-1', shift_id: 2, effective_date: '2026-10-01' }, 'HR-1'))
      .rejects.toMatchObject({ status: 409, message: 'Employee already has an active shift assignment for this date range.' });
    expect(pool.query).toHaveBeenCalledTimes(1);
  });

  test('creates an assignment and writes an audit entry', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: 4, emp_id: 'EMP-1', shift_id: 2, effective_date: '2026-10-01' }] })
      .mockResolvedValueOnce({ rows: [] });

    const result = await service.create({
      emp_id: 'EMP-1', shift_id: 2, effective_date: '2026-10-01',
    }, 'HR-1');

    expect(result.id).toBe(4);
    expect(pool.query.mock.calls[1][1]).toEqual(['EMP-1', 2, '2026-10-01', null, 'HR-1']);
    expect(pool.query.mock.calls[2][1][1]).toBe('SHIFT_ASSIGNED');
  });

  test('updates an existing assignment and audits the before/after values', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 4, shift_id: 2, effective_date: '2026-10-01', end_date: null }] })
      .mockResolvedValueOnce({ rows: [{ id: 4, shift_id: 3, effective_date: '2026-10-02', end_date: null }] })
      .mockResolvedValueOnce({ rows: [] });

    const result = await service.update('4', { shift_id: 3, effective_date: '2026-10-02' }, 'HR-1');

    expect(result.shift_id).toBe(3);
    expect(pool.query.mock.calls[2][1][1]).toBe('SHIFT_ASSIGNMENT_UPDATED');
  });

  test('returns null when updating or deleting a missing assignment', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    expect(await service.update('404', {}, 'HR-1')).toBeNull();
    expect(await service.archive('404', 'HR-1')).toBeNull();
  });

  test('archives an assignment, logs it, and returns the established message', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 4, emp_id: 'EMP-1', shift_id: 2, effective_date: '2026-10-01' }] })
      .mockResolvedValueOnce({ rows: [] });

    const result = await service.archive('4', 'HR-1');

    expect(pool.query.mock.calls[0][0]).toContain('UPDATE employee_shifts SET archived_at');
    expect(pool.query.mock.calls[1][1][1]).toBe('SHIFT_ASSIGNMENT_ARCHIVED');
    expect(result).toEqual({ message: 'Shift assignment archived successfully.' });
  });

  test('returns active employees without a current assignment', async () => {
    pool.query.mockResolvedValue({ rows: [{ emp_id: 'EMP-1' }] });

    const result = await service.unassigned();

    expect(pool.query.mock.calls[0][0]).toContain('NOT EXISTS');
    expect(result).toEqual([{ emp_id: 'EMP-1' }]);
  });

  test('batch assignment records assigned and overlap-skipped employees', async () => {
    pool.query.mockImplementation((sql, params) => {
      if (/SELECT id FROM employee_shifts/.test(sql)) {
        return Promise.resolve({ rows: params[0] === 'EMP-2' ? [{ id: 9 }] : [] });
      }
      if (/INSERT INTO employee_shifts/.test(sql)) {
        return Promise.resolve({ rows: [{ id: 4, emp_id: params[0] }] });
      }
      return Promise.resolve({ rows: [], rowCount: 1 });
    });

    const result = await service.batchCreate({
      shift_id: 2,
      emp_ids: ['EMP-1', 'EMP-2'],
      effective_date: '2026-10-01',
    }, 'HR-1');

    expect(result).toEqual({
      assigned_count: 1,
      skipped_count: 1,
      assigned: [{ id: 4, emp_id: 'EMP-1' }],
      skipped: [{ emp_id: 'EMP-2', reason: 'Already has an active shift assignment for this date range.' }],
    });
  });

  test('batch assignment reports per-employee database failures as skipped', async () => {
    pool.query.mockImplementation((sql) => {
      if (/SELECT id FROM employee_shifts/.test(sql)) return Promise.resolve({ rows: [] });
      if (/INSERT INTO employee_shifts/.test(sql)) return Promise.reject(new Error('employee does not exist'));
      return Promise.resolve({ rows: [] });
    });

    const result = await service.batchCreate({
      shift_id: 2, emp_ids: ['MISSING'], effective_date: '2026-10-01',
    }, 'HR-1');

    expect(result.skipped).toEqual([{ emp_id: 'MISSING', reason: 'employee does not exist' }]);
  });

  test('returns assignments overlapping a requested calendar month', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 1 }] });

    const result = await service.calendar({ year: '2026', month: '10' });

    expect(pool.query.mock.calls[0][1][0]).toBe('2026-10-01');
    expect(pool.query.mock.calls[0][1][1]).toMatch(/^2026-10-3[01]$/);
    expect(result).toEqual([{ id: 1 }]);
  });

  test('returns current shift or null when no active assignment is found', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 7, shift_type: 'FLEXI' }] })
      .mockResolvedValueOnce({ rows: [] });

    expect(await service.current('EMP-1')).toEqual({ id: 7, shift_type: 'FLEXI' });
    expect(await service.current('EMP-2')).toBeNull();
  });
});
