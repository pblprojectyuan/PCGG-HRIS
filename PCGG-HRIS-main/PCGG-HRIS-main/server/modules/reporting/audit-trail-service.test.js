const { createAuditTrailService, SALARY_GRADE_ACTIONS } = require('./audit-trail-service');

describe('audit trail service', () => {
  let pool;
  let service;

  beforeEach(() => {
    pool = { query: jest.fn() };
    service = createAuditTrailService(pool);
  });

  test('listLegacyLogs reads audit_logs newest first', async () => {
    pool.query.mockResolvedValue({ rows: [{ log_id: 'LOG-000001' }] });
    await expect(service.listLegacyLogs()).resolves.toEqual([{ log_id: 'LOG-000001' }]);
    expect(pool.query).toHaveBeenCalledWith('SELECT * FROM audit_logs ORDER BY timestamp DESC');
  });

  test('createLegacyLog rejects an invalid action with status 400 before querying', async () => {
    await expect(service.createLegacyLog({ emp_id: 'E1' }, {})).rejects.toMatchObject({ status: 400, message: 'A valid action is required.' });
    await expect(service.createLegacyLog({ emp_id: 'E1' }, { action: 'x'.repeat(201) })).rejects.toMatchObject({ status: 400 });
    await expect(service.createLegacyLog({ emp_id: 'E1' }, { action: 42 })).rejects.toMatchObject({ status: 400 });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('createLegacyLog uses the authenticated actor, numbered id and truncation', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ count: '41' }] })
      .mockResolvedValueOnce({ rows: [{ log_id: 'LOG-000042' }] });

    const row = await service.createLegacyLog(
      { emp_id: 'E1' },
      { action: 'EXPORT', target: 't'.repeat(600), timestamp: '2026-01-01T00:00:00Z', emp_id: 'SPOOFED' },
      '10.0.0.1'
    );

    expect(row).toEqual({ log_id: 'LOG-000042' });
    const params = pool.query.mock.calls[1][1];
    expect(params[0]).toBe('LOG-000042');
    expect(params[1]).toBe('E1');
    expect(params[3]).toHaveLength(500);
    expect(params[4]).toBe('2026-01-01T00:00:00Z');
    expect(params[5]).toBe('10.0.0.1');
  });

  test('createLegacyLog prefers a body ip and falls back to null', async () => {
    pool.query.mockResolvedValue({ rows: [{ count: '0' }] });
    await service.createLegacyLog({ emp_id: 'E1' }, { action: 'A', ip: '9.9.9.9' }, '10.0.0.1');
    expect(pool.query.mock.calls[1][1][5]).toBe('9.9.9.9');
    await service.createLegacyLog({ emp_id: 'E1' }, { action: 'A' });
    expect(pool.query.mock.calls[3][1][5]).toBeNull();
    expect(pool.query.mock.calls[3][1][3]).toBeNull();
  });

  test('listTrail binds limit/offset with defaults and formats names', async () => {
    pool.query.mockResolvedValue({ rows: [
      { id: 1, emp_id: 'E1', subject_first_name: 'Ada', subject_last_name: 'L', performer_first_name: null, performed_by: 'E2', action: 'A', created_at: 'now' },
      { id: 2, emp_id: 'E3', subject_first_name: null, performed_by: 'E4', performer_first_name: 'Bob', performer_last_name: 'B' },
    ] });

    const logs = await service.listTrail({});

    expect(pool.query.mock.calls[0][1]).toEqual([100, 0]);
    expect(logs[0]).toMatchObject({ subject_name: 'Ada L', performer_name: 'E2' });
    expect(logs[1]).toMatchObject({ subject_name: 'E3', performer_name: 'Bob B' });
  });

  test('listSalaryGradeTrail adds only supplied filters as bound parameters', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 1, emp_id: 'E1', details: { old_value: 'o', new_value: 'n' }, old_value: null, new_value: null }] });

    const logs = await service.listSalaryGradeTrail({
      emp_id: "E1' OR 1=1 --", entity_type: 'position', action: 'STEP_INCREMENT',
      date_from: '2026-01-01', date_to: '2026-02-01', limit: '10', offset: '5',
    });

    const [sql, params] = pool.query.mock.calls[0];
    expect(params).toEqual([SALARY_GRADE_ACTIONS, "E1' OR 1=1 --", 'position', 'STEP_INCREMENT', '2026-01-01', '2026-02-01', 10, 5]);
    expect(sql).toContain('(at.emp_id = $2 OR at.performed_by = $2)');
    expect(sql).toContain('LIMIT $7 OFFSET $8');
    expect(sql).not.toContain('OR 1=1');
    expect(logs[0]).toMatchObject({ old_value: 'o', new_value: 'n' });
  });

  test('listSalaryGradeTrail without filters only binds actions, limit and offset', async () => {
    pool.query.mockResolvedValue({ rows: [] });
    await service.listSalaryGradeTrail({});
    expect(pool.query.mock.calls[0][1]).toEqual([SALARY_GRADE_ACTIONS, 100, 0]);
    expect(pool.query.mock.calls[0][0]).toContain('LIMIT $2 OFFSET $3');
  });

  test('exportSalaryGradeTrailCsv returns a CSV with the fixed header and unpaginated query', async () => {
    pool.query.mockResolvedValue({ rows: [{
      id: 7, emp_id: 'E1', action: 'STEP_INCREMENT', created_at: '2026-01-01',
      subject_first_name: 'Ada', subject_last_name: 'L', performed_by: 'E2',
      old_value: { s: 1 }, new_value: { s: 2 }, details: null,
    }] });

    const csv = await service.exportSalaryGradeTrailCsv({ action: 'STEP_INCREMENT' });

    const lines = csv.trim().split('\n');
    expect(lines[0]).toBe('id,timestamp,action,entity_type,entity_id,subject_emp_id,subject_name,performed_by,performer_name,old_value,new_value');
    expect(lines[1]).toContain('Ada L');
    expect(pool.query.mock.calls[0][0]).not.toContain('LIMIT');
    expect(pool.query.mock.calls[0][1]).toEqual([SALARY_GRADE_ACTIONS, 'STEP_INCREMENT']);
  });
});
