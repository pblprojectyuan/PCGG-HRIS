const { createShiftChangeService } = require('./shift-change-service');

describe('shift change service', () => {
  let pool;
  let client;
  let service;

  beforeEach(() => {
    client = { query: jest.fn(), release: jest.fn() };
    pool = { query: jest.fn(), connect: jest.fn().mockResolvedValue(client) };
    service = createShiftChangeService(pool);
  });

  test('lists requests scoped to an employee and applies optional filters', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 1, emp_id: 'EMP-1' }] });

    const result = await service.list(
      { emp_id: 'EMP-1', role: 'Regular Employee' },
      { status: 'Pending', change_type: 'Temporary' }
    );

    expect(result).toEqual([{ id: 1, emp_id: 'EMP-1' }]);
    expect(pool.query.mock.calls[0][0]).toContain('scr.emp_id = $1');
    expect(pool.query.mock.calls[0][0]).toContain('scr.status = $2');
    expect(pool.query.mock.calls[0][0]).toContain('scr.change_type = $3');
    expect(pool.query.mock.calls[0][1]).toEqual(['EMP-1', 'Pending', 'Temporary']);
  });

  test('lists department-supervisor scope without exposing other departments', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await service.list(
      { emp_id: 'SUP-1', role: 'Department Supervisor', department: 'Finance' },
      { status: 'Pending' }
    );

    expect(pool.query.mock.calls[0][0]).toContain('e.department = $1');
    expect(pool.query.mock.calls[0][1]).toEqual(['Finance', 'Pending']);
  });

  test('blocks employees from filing a request for another employee', async () => {
    await expect(service.create(
      { emp_id: 'EMP-1', role: 'Regular Employee' },
      { emp_id: 'EMP-2' }
    )).rejects.toMatchObject({ status: 403, message: 'Access denied.' });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('validates required fields, future effective date, and temporary end date', async () => {
    const user = { emp_id: 'EMP-1', role: 'Regular Employee' };
    const now = new Date('2026-10-05T12:00:00.000Z');
    const valid = {
      emp_id: 'EMP-1', current_shift_id: 1, requested_shift_id: 2,
      effective_date: '2026-10-06', reason: 'Schedule change',
    };

    await expect(service.create(user, { ...valid, effective_date: '2026-10-05' }, now))
      .rejects.toMatchObject({ status: 400, message: 'effective_date must be a future date.' });
    await expect(service.create(user, valid, now))
      .rejects.toMatchObject({ status: 400, message: 'end_date is required for Temporary shift changes.' });
    await expect(service.create(user, { ...valid, current_shift_id: null }, now))
      .rejects.toMatchObject({ status: 400, message: 'current_shift_id is required.' });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('creates a request and records the submission audit event', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 11, request_id: 'SCR00112345678', status: 'Pending' }] })
      .mockResolvedValueOnce({ rows: [] });

    const result = await service.create(
      { emp_id: 'EMP-001', role: 'Regular Employee' },
      {
        emp_id: 'EMP-001', current_shift_id: 1, requested_shift_id: 2,
        change_type: 'Permanent', effective_date: '2026-10-06', reason: 'New schedule', remarks: 'Approved by manager',
      },
      new Date('2026-10-05T12:00:00.000Z')
    );

    expect(result).toEqual({ id: 11, request_id: 'SCR00112345678', status: 'Pending' });
    expect(pool.query.mock.calls[0][0]).toContain('INSERT INTO shift_change_requests');
    expect(pool.query.mock.calls[0][1].slice(1)).toEqual([
      'EMP-001', 1, 2, 'Permanent', '2026-10-06', null, 'New schedule', 'Approved by manager',
    ]);
    expect(pool.query.mock.calls[1][1][1]).toBe('SHIFT_CHANGE_SUBMITTED');
  });

  test('approval updates the request and assignment atomically', async () => {
    client.query.mockImplementation((sql) => {
      if (/SELECT \* FROM shift_change_requests/.test(sql)) {
        return Promise.resolve({ rows: [{
          id: 7, request_id: 'SCR001', emp_id: 'EMP-1', requested_shift_id: 3,
          effective_date: '2026-10-10', end_date: null,
        }] });
      }
      if (/UPDATE shift_change_requests/.test(sql)) {
        return Promise.resolve({ rows: [{ id: 7, status: 'Approved' }] });
      }
      return Promise.resolve({ rows: [], rowCount: 1 });
    });

    const result = await service.decide('7', { emp_id: 'HR-1' }, { status: 'Approved' });

    expect(result).toEqual({ id: 7, status: 'Approved' });
    expect(client.query.mock.calls[0][0]).toBe('BEGIN');
    expect(client.query.mock.calls.some(([sql]) => /INSERT INTO employee_shifts/.test(sql))).toBe(true);
    expect(client.query.mock.calls.at(-1)[0]).toBe('COMMIT');
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  test('rejected request does not create an employee shift', async () => {
    client.query.mockImplementation((sql) => {
      if (/SELECT \* FROM shift_change_requests/.test(sql)) {
        return Promise.resolve({ rows: [{ id: 7, request_id: 'SCR001', emp_id: 'EMP-1' }] });
      }
      if (/UPDATE shift_change_requests/.test(sql)) return Promise.resolve({ rows: [{ id: 7, status: 'Rejected' }] });
      return Promise.resolve({ rows: [], rowCount: 1 });
    });

    await service.decide('7', { emp_id: 'HR-1' }, { status: 'Rejected' });

    expect(client.query.mock.calls.some(([sql]) => /INSERT INTO employee_shifts/.test(sql))).toBe(false);
    expect(client.query.mock.calls.at(-1)[0]).toBe('COMMIT');
  });

  test('rolls back approval when shift assignment insertion fails', async () => {
    client.query.mockImplementation((sql) => {
      if (/SELECT \* FROM shift_change_requests/.test(sql)) {
        return Promise.resolve({ rows: [{
          id: 7, request_id: 'SCR001', emp_id: 'EMP-1', requested_shift_id: 3,
          effective_date: '2026-10-10', end_date: null,
        }] });
      }
      if (/INSERT INTO employee_shifts/.test(sql)) return Promise.reject(new Error('assignment insert failed'));
      return Promise.resolve({ rows: [{ id: 7, status: 'Approved' }], rowCount: 1 });
    });

    await expect(service.decide('7', { emp_id: 'HR-1' }, { status: 'Approved' }))
      .rejects.toThrow('assignment insert failed');
    expect(client.query.mock.calls.some(([sql]) => sql === 'ROLLBACK')).toBe(true);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  test('returns null for a missing request and releases the transaction client', async () => {
    client.query.mockResolvedValue({ rows: [] });

    const result = await service.decide('404', { emp_id: 'HR-1' }, { status: 'Approved' });

    expect(result).toBeNull();
    expect(client.query.mock.calls.map(([sql]) => sql)).toEqual(['BEGIN', 'SELECT * FROM shift_change_requests WHERE id = $1 AND archived_at IS NULL', 'ROLLBACK']);
    expect(client.release).toHaveBeenCalledTimes(1);
  });
});
