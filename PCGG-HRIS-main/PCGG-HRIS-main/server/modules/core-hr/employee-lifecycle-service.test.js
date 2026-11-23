const { createEmployeeLifecycleService } = require('./employee-lifecycle-service');

describe('employee lifecycle service', () => {
  let client;
  let pool;
  let identityService;
  let service;

  beforeEach(() => {
    client = { query: jest.fn(), release: jest.fn() };
    pool = { connect: jest.fn().mockResolvedValue(client) };
    identityService = { setAccountActive: jest.fn().mockResolvedValue(undefined) };
    service = createEmployeeLifecycleService(pool, identityService);
  });

  test('deactivates an active employee and disables identity atomically', async () => {
    client.query.mockImplementation((sql) => {
      if (/SELECT status FROM employees/.test(sql)) return Promise.resolve({ rows: [{ status: 'Active' }] });
      if (/AS target_active/.test(sql)) return Promise.resolve({ rows: [{ target_active: false, other_active: true }] });
      return Promise.resolve({ rows: [], rowCount: 1 });
    });

    const result = await service.toggleActiveStatus('EMP-1');

    expect(result).toEqual({ message: 'Employee deactivated.' });
    expect(client.query.mock.calls.some(([sql, params]) => /UPDATE employees SET status/.test(sql) && params[1] === 'Inactive')).toBe(true);
    expect(identityService.setAccountActive).toHaveBeenCalledWith(client, 'EMP-1', false);
    expect(client.query.mock.calls.at(-1)[0]).toBe('COMMIT');
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  test('reactivates an inactive employee and enables identity', async () => {
    client.query.mockImplementation((sql) => {
      if (/SELECT status FROM employees/.test(sql)) return Promise.resolve({ rows: [{ status: 'Inactive' }] });
      return Promise.resolve({ rows: [], rowCount: 1 });
    });

    const result = await service.toggleActiveStatus('EMP-1');

    expect(result).toEqual({ message: 'Employee reactivated.' });
    expect(identityService.setAccountActive).toHaveBeenCalledWith(client, 'EMP-1', true);
    expect(client.query.mock.calls.some(([sql, params]) => /UPDATE employees SET status/.test(sql) && params[1] === 'Active')).toBe(true);
  });

  test('returns null for missing employee and skips identity update', async () => {
    client.query.mockImplementation((sql) => {
      if (/SELECT status FROM employees/.test(sql)) return Promise.resolve({ rows: [] });
      return Promise.resolve({ rows: [], rowCount: 1 });
    });

    await expect(service.toggleActiveStatus('MISSING')).resolves.toBeNull();

    expect(identityService.setAccountActive).not.toHaveBeenCalled();
    expect(client.query.mock.calls.map(([sql]) => sql)).toEqual([
      'BEGIN',
      "SELECT pg_advisory_xact_lock(hashtext('pcgg.active_super_admin'))",
      'SELECT status FROM employees WHERE emp_id = $1 FOR UPDATE',
      'ROLLBACK',
    ]);
  });

  test('rolls employee status back when Identity update fails', async () => {
    client.query.mockImplementation((sql) => {
      if (/SELECT status FROM employees/.test(sql)) return Promise.resolve({ rows: [{ status: 'Active' }] });
      if (/AS target_active/.test(sql)) return Promise.resolve({ rows: [{ target_active: false, other_active: true }] });
      return Promise.resolve({ rows: [], rowCount: 1 });
    });

    identityService.setAccountActive.mockRejectedValue(new Error('identity unavailable'));

    await expect(service.toggleActiveStatus('EMP-1')).rejects.toThrow('identity unavailable');

    expect(client.query.mock.calls.some(([sql]) => sql === 'ROLLBACK')).toBe(true);
    expect(client.query.mock.calls.some(([sql]) => sql === 'COMMIT')).toBe(false);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  test('cannot deactivate the last active super administrator', async () => {
    client.query.mockImplementation(sql => {
      if (/SELECT status FROM employees/.test(sql)) return Promise.resolve({ rows: [{ status: 'Active' }] });
      if (/AS target_active/.test(sql)) return Promise.resolve({ rows: [{ target_active: true, other_active: false }] });
      return Promise.resolve({ rows: [] });
    });
    await expect(service.toggleActiveStatus('SUPER-1')).rejects.toMatchObject({ status: 409 });
    expect(identityService.setAccountActive).not.toHaveBeenCalled();
    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
  });
});
