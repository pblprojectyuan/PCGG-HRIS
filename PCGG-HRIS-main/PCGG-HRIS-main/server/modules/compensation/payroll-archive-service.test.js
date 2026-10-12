const { createPayrollRecordService } = require('./payroll-record-service');

function makeClient(queryImpl) {
  const client = { query: jest.fn(), release: jest.fn() };
  client.query.mockImplementation((sql, params) => {
    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return Promise.resolve({ rows: [], rowCount: 1 });
    return queryImpl(sql, params);
  });
  const pool = { connect: jest.fn().mockResolvedValue(client), query: jest.fn() };
  return { client, pool, service: createPayrollRecordService(pool) };
}

describe('payroll archive workflows', () => {
  test('archives released payroll records for a period in one transaction', async () => {
    const { client, service } = makeClient(sql => {
      if (/UPDATE payroll_records/.test(sql)) {
        return Promise.resolve({ rows: [{ payroll_id: 'PAY-1' }, { payroll_id: 'PAY-2' }] });
      }
      return Promise.resolve({ rows: [], rowCount: 1 });
    });

    const result = await service.archivePeriod('2026-10-01', '2026-10-15', 'HR-1');

    expect(result).toEqual({
      message: 'Successfully archived 2 payroll record(s) for 2026-10-01 – 2026-10-15.',
      archived_count: 2,
      archived_ids: ['PAY-1', 'PAY-2'],
    });
    expect(client.query.mock.calls[0][0]).toBe('BEGIN');
    expect(client.query.mock.calls[1][1]).toEqual(['2026-10-01', '2026-10-15', 'HR-1']);
    expect(client.query.mock.calls.at(-1)[0]).toBe('COMMIT');
  });

  test('returns null and rolls back when no released period records exist', async () => {
    const { client, service } = makeClient(() => Promise.resolve({ rows: [] }));

    await expect(service.archivePeriod('2026-10-01', '2026-10-15', 'HR-1')).resolves.toBeNull();
    expect(client.query.mock.calls.at(-1)[0]).toBe('ROLLBACK');
  });

  test('archives a draft record and its adjustments', async () => {
    const { client, service } = makeClient(sql => {
      if (/SELECT \* FROM payroll_records/.test(sql)) {
        return Promise.resolve({ rows: [{
          payroll_id: 'PAY-1', emp_id: 'EMP-1', status: 'Draft', is_archived: false,
          period_start: '2026-10-01', period_end: '2026-10-15',
        }] });
      }
      return Promise.resolve({ rows: [], rowCount: 1 });
    });

    await expect(service.archiveDraft('PAY-1', 'PAY-1')).resolves.toEqual({
      message: 'Draft payroll record PAY-1 archived.',
    });
    expect(client.query.mock.calls.some(([sql]) => /UPDATE payroll_adjustments SET archived_at/.test(sql))).toBe(true);
    expect(client.query.mock.calls.some(([sql]) => /UPDATE payroll_records\s+SET is_archived = TRUE/.test(sql))).toBe(true);
    expect(client.query.mock.calls.at(-1)[0]).toBe('COMMIT');
  });

  test('rejects archiving a non-draft through the draft path and rolls back', async () => {
    const { client, service } = makeClient(sql => /SELECT \* FROM payroll_records/.test(sql)
      ? Promise.resolve({ rows: [{ payroll_id: 'PAY-1', status: 'Released', is_archived: false }] })
      : Promise.resolve({ rows: [], rowCount: 1 }));

    await expect(service.archiveDraft('PAY-1', 'HR-1')).rejects.toMatchObject({ status: 409 });
    expect(client.query.mock.calls.some(([sql]) => sql === 'ROLLBACK')).toBe(true);
    expect(client.query.mock.calls.some(([sql]) => /UPDATE payroll_records\s+SET is_archived/.test(sql))).toBe(false);
  });

  test('archives a released record and returns its updated row', async () => {
    const updated = { payroll_id: 'PAY-1', status: 'Released', is_archived: true };
    const { client, pool, service } = makeClient(sql => {
      if (/SELECT \* FROM payroll_records/.test(sql)) {
        return Promise.resolve({ rows: [{ payroll_id: 'PAY-1', emp_id: 'EMP-1', status: 'Released', is_archived: false }] });
      }
      if (/UPDATE payroll_records/.test(sql)) return Promise.resolve({ rows: [updated] });
      return Promise.resolve({ rows: [], rowCount: 1 });
    });
    pool.query.mockResolvedValue({ rows: [{ status: 'Released', is_archived: false }] });

    await expect(service.archive('PAY-1', 'HR-1')).resolves.toEqual({
      message: 'Payroll record PAY-1 archived successfully.', record: updated,
    });
    expect(client.query.mock.calls.at(-1)[0]).toBe('COMMIT');
  });

  test('archive() routes a draft record through the discard path', async () => {
    const { client, pool, service } = makeClient(sql => /SELECT \* FROM payroll_records/.test(sql)
      ? Promise.resolve({ rows: [{ payroll_id: 'PAY-1', status: 'Draft', is_archived: false }] })
      : Promise.resolve({ rows: [], rowCount: 1 }));
    pool.query.mockResolvedValue({ rows: [{ status: 'Draft', is_archived: false }] });

    await expect(service.archive('PAY-1', 'HR-1')).resolves.toEqual({
      message: 'Draft payroll record PAY-1 archived.',
    });
    expect(client.query.mock.calls.some(([sql]) => /UPDATE payroll_records\s+SET is_archived = TRUE/.test(sql))).toBe(true);
  });

  test('rejects unarchiving a non-archived record', async () => {

    const active = makeClient(sql => /SELECT \* FROM payroll_records/.test(sql)
      ? Promise.resolve({ rows: [{ payroll_id: 'PAY-1', status: 'Released', is_archived: false }] })
      : Promise.resolve({ rows: [], rowCount: 1 }));
    await expect(active.service.unarchive('PAY-1', 'SUPER-1')).rejects.toMatchObject({
      status: 409, message: 'This record is not archived.',
    });
  });

  test('best-effort audit failure does not abort the archived payroll transaction', async () => {
    const updated = { payroll_id: 'PAY-1', is_archived: true };
    const { client, pool, service } = makeClient(sql => {
      if (/SELECT \* FROM payroll_records/.test(sql)) {
        return Promise.resolve({ rows: [{ payroll_id: 'PAY-1', emp_id: 'EMP-1', status: 'Released', is_archived: false }] });
      }
      if (/UPDATE payroll_records/.test(sql)) return Promise.resolve({ rows: [updated] });
      if (/INSERT INTO audit_trail/.test(sql)) return Promise.reject(new Error('audit unavailable'));
      return Promise.resolve({ rows: [], rowCount: 1 });
    });
    pool.query.mockResolvedValue({ rows: [{ status: 'Released', is_archived: false }] });
    const logError = jest.spyOn(console, 'error').mockImplementation(() => {});

    await expect(service.archive('PAY-1', 'HR-1')).resolves.toMatchObject({ record: updated });

    expect(client.query.mock.calls.some(([sql]) => sql === 'ROLLBACK TO SAVEPOINT payroll_record_audit')).toBe(true);
    expect(client.query.mock.calls.at(-1)[0]).toBe('COMMIT');
    logError.mockRestore();
  });

  test('unarchives a record only through the service and restores the updated row', async () => {
    const updated = { payroll_id: 'PAY-1', is_archived: false };
    const { client, service } = makeClient(sql => {
      if (/SELECT \* FROM payroll_records/.test(sql)) {
        return Promise.resolve({ rows: [{ payroll_id: 'PAY-1', emp_id: 'EMP-1', is_archived: true }] });
      }
      if (/UPDATE payroll_records/.test(sql)) return Promise.resolve({ rows: [updated] });
      return Promise.resolve({ rows: [], rowCount: 1 });
    });

    await expect(service.unarchive('PAY-1', 'SUPER-1')).resolves.toEqual({
      message: 'Payroll record PAY-1 restored from archive.', record: updated,
    });
    expect(client.query.mock.calls.at(-1)[0]).toBe('COMMIT');
  });
});
