const { createMigrationService } = require('./migration-service');

function build() {
  const client = { query: jest.fn(), release: jest.fn() };
  const pool = { query: jest.fn(), connect: jest.fn().mockResolvedValue(client) };
  return { pool, client, service: createMigrationService(pool) };
}

describe('migration service', () => {
  let errSpy;
  beforeEach(() => { errSpy = jest.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => errSpy.mockRestore());

  test('getStatus reports an unmigrated database without reading the log', async () => {
    const { pool, service } = build();
    pool.query
      .mockResolvedValueOnce({ rows: [{ count: '0' }] })
      .mockResolvedValueOnce({ rows: [{ count: '3' }] });
    await expect(service.getStatus()).resolves.toEqual({ isMigrated: false, migrationDate: null, employeeCount: 3, positionCount: 0 });
    expect(pool.query).toHaveBeenCalledTimes(2);
  });

  test('getStatus reads the earliest migration date when migrated', async () => {
    const { pool, service } = build();
    pool.query
      .mockResolvedValueOnce({ rows: [{ count: '5' }] })
      .mockResolvedValueOnce({ rows: [{ migration_date: '2026-01-01' }] })
      .mockResolvedValueOnce({ rows: [{ count: '9' }] });
    await expect(service.getStatus()).resolves.toEqual({ isMigrated: true, migrationDate: '2026-01-01', employeeCount: 9, positionCount: 5 });
  });

  test('listLog binds emp_id and limit', async () => {
    const { pool, service } = build();
    pool.query.mockResolvedValue({ rows: [{ id: 1 }] });
    await expect(service.listLog({ emp_id: "E1' --", limit: '5' })).resolves.toEqual([{ id: 1 }]);
    const [sql, params] = pool.query.mock.calls[0];
    expect(params).toEqual(["E1' --", 5]);
    expect(sql).toContain('AND ml.emp_id = $1');
    expect(sql).toContain('LIMIT $2');
  });

  test('listLog without filters has no parameters', async () => {
    const { pool, service } = build();
    pool.query.mockResolvedValue({ rows: [] });
    await service.listLog({});
    expect(pool.query.mock.calls[0][1]).toEqual([]);
  });

  test('runSalaryGradeMigration returns 400 and rolls back when salary_grades is empty', async () => {
    const { client, service } = build();
    client.query.mockResolvedValue({ rows: [{ count: '0' }] });
    const { status, body } = await service.runSalaryGradeMigration({ emp_id: 'SA' }, {});
    expect(status).toBe(400);
    expect(body).toMatchObject({ success: false, employeesMigrated: 0, positionsCreated: 0 });
    expect(body.errors[0]).toMatch(/salary grades table is empty/);
    expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
    expect(client.release).toHaveBeenCalled();
  });

  test('runSalaryGradeMigration short-circuits when positions already exist', async () => {
    const { client, service } = build();
    client.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [{ count: '10' }] })
      .mockResolvedValueOnce({ rows: [{ count: '4' }] })
      .mockResolvedValueOnce({ rows: [{ count: '8' }] })
      .mockResolvedValueOnce({}); // COMMIT
    const { status, body } = await service.runSalaryGradeMigration({ emp_id: 'SA' }, {});
    expect(status).toBe(200);
    expect(body).toMatchObject({ success: true, employeesMigrated: 8, positionsCreated: 4, errors: [] });
    expect(body.log).toContain('Migration already completed.');
    expect(client.query).toHaveBeenLastCalledWith('COMMIT');
  });

  test('runSalaryGradeMigration dry run rolls back and audits as a dry run', async () => {
    const { client, service } = build();
    client.query.mockImplementation(async (sql) => {
      if (/COUNT\(\*\) as count FROM salary_grades/.test(sql)) return { rows: [{ count: '10' }] };
      if (/COUNT\(\*\) as count FROM positions/.test(sql)) return { rows: [{ count: '0' }] };
      return { rows: [], rowCount: 2 };
    });

    const { status, body } = await service.runSalaryGradeMigration({ emp_id: 'SA' }, { dryRun: true });

    expect(status).toBe(200);
    expect(body).toMatchObject({ success: true, employeesMigrated: 2, positionsCreated: 2, errors: [] });
    expect(body.log).toContain('DRY RUN: Rolling back changes (preview only)');
    const auditCall = client.query.mock.calls.find(c => /INSERT INTO audit_logs/.test(c[0]));
    expect(auditCall[1][1]).toBe('SA');
    expect(auditCall[1][2]).toBe('MIGRATION_DRY_RUN');
    expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
    expect(client.query.mock.calls.some(c => c[0] === 'COMMIT')).toBe(false);
  });

  test('runSalaryGradeMigration commits on a real run', async () => {
    const { client, service } = build();
    client.query.mockImplementation(async (sql) => {
      if (/COUNT\(\*\) as count FROM salary_grades/.test(sql)) return { rows: [{ count: '10' }] };
      if (/COUNT\(\*\) as count FROM positions/.test(sql)) return { rows: [{ count: '0' }] };
      return { rows: [], rowCount: 1 };
    });
    const { status, body } = await service.runSalaryGradeMigration({ emp_id: 'SA' }, { dryRun: false });
    expect(status).toBe(200);
    expect(body.log).toContain('Committing changes to database');
    expect(client.query).toHaveBeenLastCalledWith('COMMIT');
  });

  test('runSalaryGradeMigration failure returns 500 with a generic message and the progress log', async () => {
    const { client, service } = build();
    client.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockRejectedValueOnce(new Error('relation "salary_grades" secret detail'))
      .mockResolvedValueOnce({}); // ROLLBACK
    const { status, body } = await service.runSalaryGradeMigration({ emp_id: 'SA' }, {});
    expect(status).toBe(500);
    expect(body.success).toBe(false);
    expect(body.errors).toEqual(['An internal server error occurred.']);
    expect(JSON.stringify(body)).not.toMatch(/secret detail/);
    expect(body.log).toEqual(['Starting salary grade migration...']);
    expect(client.release).toHaveBeenCalled();
  });

  test('rollbackMigration clears assignments, log and positions then commits', async () => {
    const { client, service } = build();
    client.query.mockResolvedValue({ rows: [], rowCount: 6 });
    await expect(service.rollbackMigration({ emp_id: 'SA' })).resolves.toEqual({ success: true, restoredCount: 6 });
    const sqls = client.query.mock.calls.map(c => c[0]);
    expect(sqls).toContain('DELETE FROM migration_log');
    expect(sqls).toContain('DELETE FROM positions');
    expect(sqls[sqls.length - 1]).toBe('COMMIT');
    expect(client.release).toHaveBeenCalled();
  });

  test('rollbackMigration rolls back and rethrows on failure', async () => {
    const { client, service } = build();
    client.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce({}); // ROLLBACK
    await expect(service.rollbackMigration({ emp_id: 'SA' })).rejects.toThrow('boom');
    expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
    expect(client.release).toHaveBeenCalled();
  });
});
