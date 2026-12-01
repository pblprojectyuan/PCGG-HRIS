const { createDashboardUpdatesService } = require('./dashboard-updates-service');
const { proofEntries } = require('../compliance-records/pds-proof-rules');

const user = { emp_id: 'HR-1', role: 'HR Administrator' };
const employee = {
  emp_id: 'DEMO-1', employee_name: 'Demo Employee', department: 'Demo Office',
  pds: { eligibility: [{ eligibility_name: 'Demo Exam' }], learning_development: [{ title: 'Demo Training' }] },
  documents: [],
};

function setup(employees = [employee]) {
  const pool = { query: jest.fn(async sql => {
    if (sql.includes('FROM employees e')) return { rows: employees };
    return { rows: [{ id: 1, emp_id: 'DEMO-1', employee_name: 'Demo Employee', total: 7 }] };
  }) };
  return { pool, service: createDashboardUpdatesService(pool) };
}

test.each(['Regular Employee', 'Department Supervisor', 'Payroll Officer', 'Finance / Auditor'])(
  'denies %s before reading data', async role => {
    const { pool, service } = setup();
    await expect(service.getUpdates({ role })).rejects.toMatchObject({ status: 403 });
    expect(pool.query).not.toHaveBeenCalled();
  }
);

test.each(['HR Administrator', 'Super Administrator'])('allows %s and keeps proof follow-up out of approval totals', async role => {
  const { pool, service } = setup();
  const result = await service.getUpdates({ role, emp_id: 'HR-1' });
  expect(result.pending_total).toBe(42);
  expect(result.queues).toHaveLength(7);
  expect(result.queues.find(queue => queue.key === 'shift-changes')).toEqual({ key: 'shift-changes', total: 0, rows: [] });
  expect(result.queues[0].rows[0]).not.toHaveProperty('total');
  expect(result.incomplete_proofs).toMatchObject({
    total: 1, page: 1, per_page: 5,
    rows: [{ emp_id: 'DEMO-1', missing_count: 2 }],
  });
  for (const [sql, params] of pool.query.mock.calls.slice(0, 3)) {
    expect(sql).toContain('WHERE r.status = $1');
    expect(sql).toContain('ORDER BY r.created_at ASC, r.id ASC LIMIT $2');
    expect(params).toEqual(['Pending', 5]);
    if (/FROM (shift_change_requests|dtr_corrections)/.test(sql)) {
      expect(sql).toContain('r.archived_at IS NULL');
    }
  }
  expect(pool.query.mock.calls[3][1]).toEqual(['HR-1', 5]);
  expect(pool.query.mock.calls[3][0]).toContain('NOT ($1 = ANY(r.subject_emp_ids))');
  expect(pool.query.mock.calls[4][1]).toEqual(['Pending', 5, 'case', 'HR-1']);
  expect(pool.query.mock.calls[5][1]).toEqual(['Pending', 5, 'license', 'HR-1']);
  expect(pool.query.mock.calls[6][0]).toContain('WHERE archived_at IS NULL AND subfolder_slot IN (1, 3)');
});

test('requires matching proof for every certification entry and ignores unrelated or stale keys', async () => {
  const documents = [1, 3].map(slot => ({
    subfolder_slot: slot, pds_entry_key: proofEntries(employee.pds, slot)[0].key,
  }));
  const complete = { ...employee, documents };
  const edited = { ...complete, emp_id: 'DEMO-2', pds: { ...employee.pds, eligibility: [{ eligibility_name: 'Changed Exam' }] } };
  const { service } = setup([complete, edited]);
  const result = await service.getUpdates(user);
  expect(result.incomplete_proofs.total).toBe(1);
  expect(result.incomplete_proofs.rows[0]).toMatchObject({ emp_id: 'DEMO-2', missing_count: 1, detail: 'Eligibility: 1 missing' });
  expect(result.incomplete_proofs.rows[0]).not.toHaveProperty('pds');
  expect(result.incomplete_proofs.rows[0]).not.toHaveProperty('documents');
});

test('paginates every incomplete employee and clamps a page after data changes', async () => {
  const { service } = setup(Array.from({ length: 12 }, (_, i) => ({ ...employee, emp_id: `DEMO-${i}`, pds: {} })));
  const result = await service.getUpdates(user, { pds_page: '2' });
  expect(result.incomplete_proofs).toMatchObject({ total: 12, page: 2, per_page: 5 });
  expect(result.incomplete_proofs.rows).toHaveLength(5);
  expect(result.incomplete_proofs.rows[0].emp_id).toBe('DEMO-5');
  const last = await service.getUpdates(user, { pds_page: '100' });
  expect(last.incomplete_proofs.page).toBe(3);
  expect(last.incomplete_proofs.rows).toHaveLength(2);
});

test.each(['', 'abc', '1.5', '-1', '0', '100001'])('rejects invalid page %s without querying', async pds_page => {
  const { service, pool } = setup();
  await expect(service.getUpdates(user, { pds_page })).rejects.toMatchObject({ status: 400 });
  expect(pool.query).not.toHaveBeenCalled();
});

test('returns genuine empty results and propagates database failures', async () => {
  const pool = { query: jest.fn().mockResolvedValue({ rows: [] }) };
  const service = createDashboardUpdatesService(pool);
  expect(await service.getUpdates(user)).toMatchObject({
    pending_total: 0, incomplete_proofs: { total: 0, page: 1, rows: [] },
  });
  pool.query.mockRejectedValue(new Error('Database offline'));
  await expect(service.getUpdates(user)).rejects.toThrow('Database offline');
});

test('fails explicitly instead of silently omitting employees above the workforce budget', async () => {
  const { service, pool } = setup(Array.from({ length: 1001 }, () => employee));
  await expect(service.getUpdates(user)).rejects.toMatchObject({ status: 413, code: 'RESOURCE_LIMIT' });
  expect(pool.query.mock.calls[6][0]).toContain('LIMIT 1001');
});

test('searches names and IDs across all pages before paginating without changing overall totals', async () => {
  const { service } = setup(Array.from({ length: 12 }, (_, i) => ({
    ...employee, emp_id: `DEMO-${i}`, employee_name: i === 11 ? 'Target Person' : 'Other Employee',
  })));
  const byName = await service.getUpdates(user, { pds_search: '  tArGeT  ', pds_page: '3' });
  expect(byName.incomplete_proofs).toMatchObject({
    total: 1, overall_total: 12, page: 1, rows: [{ emp_id: 'DEMO-11' }],
  });
  const byId = await service.getUpdates(user, { pds_search: 'demo-11' });
  expect(byId.incomplete_proofs.rows).toHaveLength(1);
  expect(byId.pending_total).toBe(42);
  const noMatch = await service.getUpdates(user, { pds_search: '%' });
  expect(noMatch.incomplete_proofs).toMatchObject({ total: 0, overall_total: 12, page: 1, rows: [] });
  const cleared = await service.getUpdates(user, { pds_search: ' ' });
  expect(cleared.incomplete_proofs.total).toBe(12);
});

test.each([['invalid'], {}, 'x'.repeat(101)])('rejects invalid search input before querying', async pds_search => {
  const { service, pool } = setup();
  await expect(service.getUpdates(user, { pds_search })).rejects.toMatchObject({ status: 400 });
  expect(pool.query).not.toHaveBeenCalled();
});

test('complete mode returns all incomplete rows with actual employee updated dates, preserving the legacy paged response', async () => {
  const { service, pool } = setup(Array.from({ length: 12 }, (_, i) => ({
    ...employee, emp_id: `DEMO-${i}`, updated_at: '2026-11-01T10:00:00Z',
  })));
  const complete = await service.getUpdates(user, { all_rows: 'true' });
  expect(complete.incomplete_proofs.rows).toHaveLength(12);
  expect(complete.incomplete_proofs.rows[0].updated_at).toBe('2026-11-01T10:00:00Z');
  expect(pool.query.mock.calls[0][1]).toEqual(['Pending', 1000]);
  const legacy = await service.getUpdates(user);
  expect(legacy.incomplete_proofs.rows).toHaveLength(5);
  expect(legacy.incomplete_proofs.per_page).toBe(5);
});

test('complete mode explicitly rejects queues exceeding the record budget', async () => {
  const pool = { query: jest.fn().mockResolvedValue({ rows: [{ id: 1, total: 1001 }] }) };
  await expect(createDashboardUpdatesService(pool).getUpdates(user, { all_rows: 'true' }))
    .rejects.toMatchObject({ status: 413, code: 'RESOURCE_LIMIT' });
});

test('merges overdue employees into proof follow-up and tags each row incomplete or overdue', async () => {
  const pool = { query: jest.fn(async sql => {
    if (sql.includes('FROM employees e')) {
      return { rows: [
        { ...employee, emp_id: 'DEMO-1', employee_name: 'Incomplete Only' },
        { ...employee, emp_id: 'DEMO-2', employee_name: 'Both', updated_at: '2026-11-01T10:00:00Z' },
        { ...employee, emp_id: 'DEMO-3', employee_name: 'Overdue Other Section', pds: {}, documents: [] },
      ] };
    }
    return { rows: [] };
  }) };
  const overdue = (emp_id, sections) => ({
    emp_id, due_at: '2026-11-05T09:00:00.000Z',
    missing_count: sections.reduce((sum, [, count]) => sum + count, 0),
    sections: sections.map(([name, count], slot) => ({ slot, name, missing_entries: Array(count).fill('x') })),
  });
  const complianceService = { listAllOverdue: jest.fn().mockResolvedValue([
    overdue('DEMO-2', [['Eligibility', 1], ['Work experience', 0]]),
    overdue('DEMO-3', [['Work experience', 2]]),
  ]) };
  const result = await createDashboardUpdatesService(pool, { complianceService }).getUpdates(user, { all_rows: 'true' });
  expect(complianceService.listAllOverdue).toHaveBeenCalledWith(user);
  expect(result.incomplete_proofs).toMatchObject({ total: 3, overall_total: 3, overdue_total: 2 });
  expect(result.incomplete_proofs.rows).toEqual([
    expect.objectContaining({ emp_id: 'DEMO-1', status: 'incomplete', due_at: null }),
    expect.objectContaining({ emp_id: 'DEMO-2', status: 'overdue', due_at: '2026-11-05T09:00:00.000Z',
      updated_at: '2026-11-01T10:00:00Z', missing_count: 1, detail: 'Eligibility: 1 missing' }),
    expect.objectContaining({ emp_id: 'DEMO-3', status: 'overdue', detail: 'Work experience: 2 missing' }),
  ]);
});

test.each(['yes', ['true'], {}])('rejects invalid all_rows flags without reading data', async all_rows => {
  const { service, pool } = setup();
  await expect(service.getUpdates(user, { all_rows })).rejects.toMatchObject({ status: 400 });
  expect(pool.query).not.toHaveBeenCalled();
});
