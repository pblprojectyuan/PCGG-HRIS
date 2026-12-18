const { createLeaveApplicationService } = require('./leave-application-service');

const roles = {
  hr: ['Super Administrator', 'HR Administrator'],
  viewAll: ['Super Administrator', 'HR Administrator', 'Payroll Officer'],
};
const employee = { emp_id: 'PCGG-2024-001', role: 'Regular Employee', department: 'Legal' };
const hr = { emp_id: 'HR-1', role: 'HR Administrator' };
const superAdmin = { emp_id: 'SA-1', role: 'Super Administrator' };

// Stateful stand-in for PostgreSQL that answers exactly the statements the
// service issues, so filing → documents → review → cancel can be exercised.
function createFakeDb() {
  const state = {
    employees: {
      'PCGG-2024-001': { emp_id: 'PCGG-2024-001', first_name: 'Juan', last_name: 'Dela Cruz', department: 'Legal', position: 'Attorney III', salary: '60000', employee_role: 'Regular Employee', middle_name: 'Santos' },
      'SA-1': { emp_id: 'SA-1', first_name: 'Super', last_name: 'Admin', department: 'HR', position: 'Director', salary: '90000', employee_role: 'Super Administrator', middle_name: null },
    },
    balances: { 'PCGG-2024-001': { vacation_leave: '3.500', sick_leave: '10.000' } },
    holidays: ['2027-03-03'],
    attendance: [],
    leave: [],
    ledger: [],
    audits: [],
  };

  function joined(row) {
    const person = state.employees[row.emp_id];
    return {
      ...row,
      first_name: person.first_name, last_name: person.last_name, department: person.department,
      employee_name: `${person.first_name} ${person.last_name}`, middle_name: person.middle_name,
      employee_role: person.employee_role, approver_name: row.approved_by ? 'HR Officer' : null,
    };
  }

  async function query(sql, params = []) {
    const text = sql.replace(/\s+/g, ' ').trim();
    if (/^(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)/.test(text) || text.includes('pg_advisory_xact_lock')) return { rows: [] };
    if (text.includes('LEFT JOIN salary_grades')) {
      const person = state.employees[params[0]];
      return { rows: person ? [person] : [] };
    }
    if (text.startsWith('SELECT vacation_leave, sick_leave FROM leave_balances')) {
      const balance = state.balances[params[0]];
      return { rows: balance ? [balance] : [] };
    }
    if (text.includes('FROM holidays')) {
      return { rows: state.holidays.filter(date => date >= params[0] && date <= params[1]).map(date => ({ date })) };
    }
    if (text.includes('AS used FROM leave_requests')) {
      const used = state.leave.filter(row => row.emp_id === params[0] && row.leave_code === params[1] &&
        ['Pending', 'Approved'].includes(row.status) && row.start_date?.startsWith(String(params[3])) && row.id !== params[4])
        .reduce((total, row) => total + Number(row.days), 0);
      return { rows: [{ used }] };
    }
    if (text.includes("leave_code IN ('MONETIZATION', 'TERMINAL')")) {
      return { rows: state.leave.filter(row => row.emp_id === params[0] && ['MONETIZATION', 'TERMINAL'].includes(row.leave_code) && row.status === 'Pending') };
    }
    if (text.includes('start_date <= $3::date AND end_date >= $2::date')) {
      return { rows: state.leave.filter(row => row.emp_id === params[0] && ['Pending', 'Approved'].includes(row.status) &&
        row.start_date && row.start_date <= params[2] && row.end_date >= params[1]) };
    }
    if (text.startsWith('INSERT INTO leave_requests')) {
      const id = state.leave.length + 1;
      const [leave_id, emp_id, office_department, position_at_filing, salary_at_filing, leave_type, leave_code,
        details, start_date, end_date, days, reason, commutation, date_filed, working, flags, required, filed_by, filed_by_role,
        attachmentsJson] = params;
      state.leave.push({
        id, leave_id, emp_id, office_department, position_at_filing, salary_at_filing, leave_type, leave_code,
        leave_details: JSON.parse(details), start_date, end_date, days, reason, commutation, status: 'Pending',
        date_filed, approved_by: null, approved_date: null, hr_action: null, working_dates: JSON.parse(working),
        filing_flags: JSON.parse(flags), required_documents: JSON.parse(required), attachments: JSON.parse(attachmentsJson || '[]'),
        filed_by, filed_by_role, review_remarks: null, cancel_reason: null,
      });
      return { rows: [{ id }] };
    }
    if (text.startsWith('SELECT id FROM leave_requests WHERE id = $1')) {
      return { rows: state.leave.filter(row => row.id === Number(params[0])).map(row => ({ id: row.id })) };
    }
    if (text.includes('FROM leave_requests lr') && text.includes('WHERE lr.id = $1')) {
      return { rows: state.leave.filter(row => row.id === Number(params[0])).map(joined) };
    }
    if (text.startsWith('INSERT INTO audit_trail')) {
      state.audits.push({ action: params[1], entity: params[2], details: JSON.parse(params[3]), by: params[4] });
      return { rows: [] };
    }
    if (text.startsWith('UPDATE leave_requests SET attachments')) {
      state.leave.find(row => row.id === params[0]).attachments = JSON.parse(params[1]);
      return { rows: [] };
    }
    if (text.includes('FROM attendance')) {
      return { rows: state.attendance.filter(row => row.emp_id === params[0] && params[1].includes(row.date)) };
    }
    if (text.startsWith('INSERT INTO leave_balances')) {
      state.balances[params[0]] = { vacation_leave: String(params[1]), sick_leave: String(params[2]) };
      return { rows: [] };
    }
    if (text.startsWith('INSERT INTO leave_credit_ledger')) {
      const [emp_id, leave_request_id, credit_type, change_days, balance_before, balance_after] = params;
      state.ledger.push({ emp_id, leave_request_id, credit_type, change_days, balance_before, balance_after, reason: text.includes('CANCELLED') ? 'APPLICATION_CANCELLED' : 'APPLICATION_APPROVED' });
      return { rows: [] };
    }
    if (text.includes('FROM leave_credit_ledger')) {
      const totals = {};
      for (const entry of state.ledger.filter(item => item.leave_request_id === params[0])) {
        totals[entry.credit_type] = (totals[entry.credit_type] || 0) + entry.change_days;
      }
      return { rows: Object.entries(totals).map(([credit_type, change]) => ({ credit_type, change })) };
    }
    if (text.startsWith("UPDATE leave_requests SET status = 'Approved'")) {
      Object.assign(state.leave.find(row => row.id === params[0]), {
        status: 'Approved', approved_by: params[1], approved_date: params[2], hr_action: JSON.parse(params[3]),
        review_remarks: params[4], days: params[5], working_dates: JSON.parse(params[6]),
      });
      return { rows: [] };
    }
    if (text.startsWith("UPDATE leave_requests SET status = 'Rejected'")) {
      Object.assign(state.leave.find(row => row.id === params[0]), {
        status: 'Rejected', approved_by: params[1], approved_date: params[2], hr_action: JSON.parse(params[3]),
      });
      return { rows: [] };
    }
    if (text.startsWith("UPDATE leave_requests SET status = 'Cancelled'")) {
      Object.assign(state.leave.find(row => row.id === params[0]), { status: 'Cancelled', cancelled_by: params[1], cancel_reason: params[2] });
      return { rows: [] };
    }
    if (text.includes('FROM leave_requests WHERE status = \'Approved\'')) {
      return { rows: state.leave.filter(row => row.status === 'Approved' && row.start_date) };
    }
    throw new Error(`Unexpected SQL: ${text.slice(0, 120)}`);
  }

  const pool = { query: jest.fn(query), connect: async () => ({ query, release: () => {} }) };
  return { pool, state };
}

const vacation = {
  leave_code: 'VL', start_date: '2027-03-01', end_date: '2027-03-05',
  details: { location: 'within_ph', location_detail: 'Baguio City' }, commutation: 'Not Requested',
};

let db;
let service;
beforeEach(() => {
  db = createFakeDb();
  service = createLeaveApplicationService({ pool: db.pool, roles, now: () => new Date('2027-02-01T02:00:00Z') });
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

test('files a CS Form 6 application with the employee snapshot, working days and audit', async () => {
  const filed = await service.fileApplication(employee, vacation);
  expect(filed).toMatchObject({
    status: 'Pending', leave_code: 'VL', leave_type: 'Vacation Leave', days: 4,
    office_department: 'Legal', position_at_filing: 'Attorney III', date_filed: '2027-02-01',
    filed_by: 'PCGG-2024-001', can_review: false, can_cancel: true,
  });
  expect(filed.working_dates).toEqual(['2027-03-01', '2027-03-02', '2027-03-04', '2027-03-05']);
  expect(db.state.audits.map(item => item.action)).toEqual(['LEAVE_APPLICATION_FILED']);
});

test('rejects invalid applications, overlaps and filing for others without HR rights', async () => {
  await expect(service.fileApplication(employee, { ...vacation, details: {} }))
    .rejects.toMatchObject({ status: 400, errors: ['Where the leave will be spent is required.', 'Specify place is required.'] });
  await service.fileApplication(employee, vacation);
  await expect(service.fileApplication(employee, { ...vacation, start_date: '2027-03-05', end_date: '2027-03-08' }))
    .rejects.toMatchObject({ status: 409 });
  await expect(service.fileApplication({ emp_id: 'X-1', role: 'Regular Employee' }, { ...vacation, emp_id: 'PCGG-2024-001' }))
    .rejects.toMatchObject({ status: 403 });
});

test('approval deducts available VL, splits the rest without pay and certifies 7.A', async () => {
  const filed = await service.fileApplication(employee, vacation);
  const approved = await service.reviewApplication(hr, filed.id, { decision: 'Approved' });
  expect(approved.status).toBe('Approved');
  expect(approved.hr_action).toMatchObject({
    recommendation: 'For approval', as_of_date: '2027-02-01',
    vl_earned: 3.5, vl_less: 3, vl_balance: 0.5, sl_earned: 10, sl_less: 0, sl_balance: 10,
    approved_days_with_pay: 3, approved_days_without_pay: 1,
    with_pay_dates: ['2027-03-01', '2027-03-02', '2027-03-04'], without_pay_dates: ['2027-03-05'],
  });
  expect(db.state.balances['PCGG-2024-001']).toEqual({ vacation_leave: '0.5', sick_leave: '10' });
  expect(db.state.ledger).toEqual([expect.objectContaining({ credit_type: 'VL', change_days: -3, balance_before: 3.5, balance_after: 0.5 })]);
  const payroll = await service.listPayrollRecords();
  expect(payroll[0]).toMatchObject({ source: 'HRIS', hr_action: { approved_days_without_pay: 1, without_pay_dates: ['2027-03-05'] } });
});

test('HR may lower the days with pay but not above the available credits', async () => {
  const filed = await service.fileApplication(employee, vacation);
  await expect(service.reviewApplication(hr, filed.id, { decision: 'Approved', days_with_pay: 4 }))
    .rejects.toMatchObject({ status: 400, message: 'Days with pay must be a whole number from 0 to 3.' });
  const approved = await service.reviewApplication(hr, filed.id, { decision: 'Approved', days_with_pay: 1 });
  expect(approved.hr_action).toMatchObject({ approved_days_with_pay: 1, approved_days_without_pay: 3, vl_balance: 2.5 });
});

const pdf = (kind, name = `${kind}.pdf`) => ({ kind, filename: `stored-${kind}.pdf`, originalname: name, size: 10, mimetype: 'application/pdf' });
const paternity = { leave_code: 'PL', start_date: '2027-03-01', end_date: '2027-03-02' };

test('a leave that needs documents cannot be filed without them', async () => {
  await expect(service.fileApplication(employee, paternity)).rejects.toMatchObject({
    status: 400,
    message: expect.stringContaining('Attach the required documents'),
    missing_documents: [
      expect.objectContaining({ kind: 'proof_of_delivery' }),
      expect.objectContaining({ kind: 'marriage_contract' }),
    ],
  });
  await expect(service.fileApplication(employee, paternity, [pdf('proof_of_delivery')])).rejects.toMatchObject({
    status: 400, missing_documents: [expect.objectContaining({ kind: 'marriage_contract' })],
  });
  expect(db.state.leave).toHaveLength(0);
});

test('filing with every required document stores them with the application and HR can approve', async () => {
  const filed = await service.fileApplication(employee, paternity, [pdf('proof_of_delivery', 'birth.pdf'), pdf('marriage_contract')]);
  expect(filed.missing_documents).toEqual([]);
  expect(filed.attachments.map(item => item.kind)).toEqual(['proof_of_delivery', 'marriage_contract']);
  expect(filed.attachments[0]).toMatchObject({ original_name: 'birth.pdf', uploaded_by: 'PCGG-2024-001' });
  expect(filed.attachments[0]).not.toHaveProperty('stored_name');
  expect(db.state.audits.at(-1).details).toMatchObject({ documents: ['proof_of_delivery', 'marriage_contract'] });
  const approved = await service.reviewApplication(hr, filed.id, { decision: 'Approved' });
  expect(approved.hr_action).toMatchObject({ approved_days_with_pay: 2, vl_less: 0, sl_less: 0 });
  expect(db.state.ledger).toEqual([]);
});

test('documents that are not part of the leave type are refused, and extra ones are kept', async () => {
  await expect(service.fileApplication(employee, paternity, [pdf('proof_of_delivery'), pdf('marriage_contract'), pdf('solo_parent_id')]))
    .rejects.toMatchObject({ status: 400, message: '"solo_parent_id" is not a document this type of leave accepts.' });
  const filed = await service.fileApplication(employee, paternity, [pdf('proof_of_delivery'), pdf('marriage_contract'), pdf('other', 'extra.pdf')]);
  expect(filed.attachments.map(item => item.kind)).toEqual(['proof_of_delivery', 'marriage_contract', 'other']);
});

test('more than twenty documents are refused', async () => {
  const many = Array.from({ length: 21 }, (_, index) => pdf('other', `extra-${index}.pdf`));
  await expect(service.fileApplication(employee, paternity, [pdf('proof_of_delivery'), pdf('marriage_contract'), ...many]))
    .rejects.toMatchObject({ status: 400, message: 'At most 20 documents can be attached.' });
});

test('errors in the application itself are reported before missing documents', async () => {
  await expect(service.fileApplication(employee, { ...paternity, end_date: '2027-02-01' }))
    .rejects.toMatchObject({ status: 400, message: 'The end date cannot be before the start date.' });
});

test('documents can still be added later while pending, only for requirements of the leave', async () => {
  const filed = await service.fileApplication(employee, vacation);
  const file = { filename: 'stored-x.pdf', originalname: 'note.pdf', size: 10, mimetype: 'application/pdf' };
  await expect(service.attachDocument(employee, filed.id, file, 'not-a-requirement')).rejects.toMatchObject({ status: 400 });
  const withExtra = await service.attachDocument(employee, filed.id, file, 'other');
  expect(withExtra.attachments).toHaveLength(1);
});

test('approval still refuses a leave whose documents are missing (older applications)', async () => {
  const filed = await service.fileApplication(employee, paternity, [pdf('proof_of_delivery'), pdf('marriage_contract')]);
  db.state.leave[0].attachments = [];
  await expect(service.reviewApplication(hr, filed.id, { decision: 'Approved' })).rejects.toMatchObject({ status: 409 });
});

test('segregation: no self-approval and Super Administrator leave needs an HR Administrator', async () => {
  db.state.employees['HR-1'] = { emp_id: 'HR-1', first_name: 'Hilda', last_name: 'Reyes', department: 'HR', position: 'HRMO', salary: '50000', employee_role: 'HR Administrator', middle_name: null };
  const own = await service.fileApplication(hr, vacation);
  expect(own.can_review).toBe(false);
  await expect(service.reviewApplication(hr, own.id, { decision: 'Approved' })).rejects.toMatchObject({ status: 403 });
  const onBehalf = await service.fileApplication(hr, { ...vacation, emp_id: 'PCGG-2024-001' });
  expect(onBehalf).toMatchObject({ emp_id: 'PCGG-2024-001', filed_by: 'HR-1' });
  await expect(service.reviewApplication(hr, onBehalf.id, { decision: 'Approved' })).rejects.toMatchObject({ status: 403 });
  const superLeave = await service.fileApplication(superAdmin, { ...vacation, start_date: '2027-04-05', end_date: '2027-04-05' });
  expect(superLeave.can_review).toBe(false);
  await expect(service.reviewApplication({ emp_id: 'SA-2', role: 'Super Administrator' }, superLeave.id, { decision: 'Approved' }))
    .rejects.toMatchObject({ status: 403 });
  await expect(service.reviewApplication(hr, superLeave.id, { decision: 'Rejected' }))
    .rejects.toMatchObject({ status: 400, message: 'State the reason for disapproval (7.D).' });
  const rejected = await service.reviewApplication(hr, superLeave.id, { decision: 'Rejected', disapproval_reason: 'Exigency of service' });
  expect(rejected.hr_action).toMatchObject({ recommendation: 'For disapproval', disapproval_reason: 'Exigency of service' });
});

test('approval is blocked when the employee already worked on a leave date', async () => {
  const filed = await service.fileApplication(employee, vacation);
  db.state.attendance.push({ emp_id: 'PCGG-2024-001', date: '2027-03-02' });
  await expect(service.reviewApplication(hr, filed.id, { decision: 'Approved' }))
    .rejects.toMatchObject({ status: 409, message: expect.stringContaining('2027-03-02') });
});

test('cancelling approved leave restores the deducted credits; employees cancel only pending leave', async () => {
  const filed = await service.fileApplication(employee, vacation);
  await service.reviewApplication(hr, filed.id, { decision: 'Approved' });
  await expect(service.cancelApplication(employee, filed.id, { reason: 'x' })).rejects.toMatchObject({ status: 403 });
  await expect(service.cancelApplication(hr, filed.id, {})).rejects.toMatchObject({ status: 400 });
  const cancelled = await service.cancelApplication(hr, filed.id, { reason: 'Recalled for exigency of service' });
  expect(cancelled.status).toBe('Cancelled');
  expect(db.state.balances['PCGG-2024-001']).toEqual({ vacation_leave: '3.5', sick_leave: '10' });
  expect(db.state.ledger.map(entry => [entry.reason, entry.change_days])).toEqual([['APPLICATION_APPROVED', -3], ['APPLICATION_CANCELLED', 3]]);
  await expect(service.cancelApplication(hr, filed.id, { reason: 'again' })).rejects.toMatchObject({ status: 409 });
});

test('monetization deducts the requested credits without dates', async () => {
  const filed = await service.fileApplication(employee, { leave_code: 'MONETIZATION', details: { vl_days: 1, sl_days: 2 } });
  expect(filed.days).toBe(3);
  await expect(service.fileApplication(employee, { leave_code: 'TERMINAL' })).rejects.toMatchObject({ status: 409 });
  const approved = await service.reviewApplication(hr, filed.id, { decision: 'Approved' });
  expect(approved.hr_action).toMatchObject({ vl_less: 1, sl_less: 2, vl_balance: 2.5, sl_balance: 8, approved_days_with_pay: 3 });
  expect(await service.listPayrollRecords()).toEqual([]);
});

test('lists are scoped: employees see their own, supervisors their department, HR everyone', async () => {
  db.pool.query.mockResolvedValue({ rows: [] });
  await service.listApplications(employee, { status: 'Pending', year: '2027' });
  let [sql, params] = db.pool.query.mock.calls.at(-1);
  expect(sql).toContain('(lr.emp_id = $1 OR lr.filed_by = $1)');
  expect(params).toEqual(['PCGG-2024-001', 'Pending', 2027]);
  await service.listApplications({ emp_id: 'S-1', role: 'Department Supervisor', department: 'Legal' });
  [sql, params] = db.pool.query.mock.calls.at(-1);
  expect(sql).toContain('OR e.department = $2');
  await service.listApplications(hr);
  [sql, params] = db.pool.query.mock.calls.at(-1);
  expect(params).toEqual([]);
  await expect(service.listApplications(hr, { status: 'Approved; DROP' })).rejects.toMatchObject({ status: 400 });
});

describe('credit history (ledger)', () => {
  const supervisor = { emp_id: 'SUP-1', role: 'Department Supervisor', department: 'Legal' };
  const otherSupervisor = { emp_id: 'SUP-2', role: 'Department Supervisor', department: 'Finance' };
  const ledgerRow = {
    id: 5, credit_type: 'VL', change_days: '-2.000', balance_before: '5.500', balance_after: '3.500',
    reason: 'APPLICATION_APPROVED', created_at: '2027-02-01 10:00:00', leave_id: 'LV-1', leave_type: 'Vacation Leave',
  };
  let pool;
  let ledgerService;

  beforeEach(() => {
    pool = { query: jest.fn() };
    pool.query.mockImplementation(async sql => {
      if (/COUNT\(\*\)/.test(sql)) return { rows: [{ total: '3' }] };
      if (/FROM leave_credit_ledger l/.test(sql)) return { rows: [ledgerRow] };
      if (/LEFT JOIN salary_grades/.test(sql)) return { rows: [{ emp_id: 'PCGG-2024-001', department: 'Legal' }] };
      return { rows: [] };
    });
    ledgerService = createLeaveApplicationService({ pool, roles });
  });

  test('returns the caller\'s own history newest first with numbers and paging', async () => {
    const result = await ledgerService.listLedger(employee, { per_page: '2' });
    expect(result).toEqual({
      data: [{
        id: 5, credit_type: 'VL', change_days: -2, balance_before: 5.5, balance_after: 3.5,
        reason: 'APPLICATION_APPROVED', leave_id: 'LV-1', leave_type: 'Vacation Leave', created_at: '2027-02-01 10:00:00',
      }],
      page: 1, per_page: 2, total: 3, total_pages: 2,
    });
    const [sql, params] = pool.query.mock.calls[1];
    expect(sql).toContain('ORDER BY l.created_at DESC, l.id DESC');
    expect(params).toEqual(['PCGG-2024-001', 2, 0]);
  });

  test('page 2 offsets by one page, and the credit type filter is bound, not interpolated', async () => {
    await ledgerService.listLedger(employee, { page: '2', per_page: '10', credit_type: 'SL' });
    expect(pool.query.mock.calls[0][1]).toEqual(['PCGG-2024-001', 'SL']);
    expect(pool.query.mock.calls[1][1]).toEqual(['PCGG-2024-001', 'SL', 10, 10]);
    expect(pool.query.mock.calls[1][0]).not.toContain("'SL'");
  });

  test('an empty history is one empty page', async () => {
    pool.query.mockImplementation(async sql => (/COUNT/.test(sql) ? { rows: [{ total: '0' }] } : { rows: [] }));
    await expect(ledgerService.listLedger(employee, {})).resolves.toMatchObject({ data: [], total: 0, total_pages: 1 });
  });

  test('HR and payroll may read anyone; a supervisor only their own department; employees only themselves', async () => {
    await expect(ledgerService.listLedger(hr, { emp_id: 'PCGG-2024-001' })).resolves.toMatchObject({ total: 3 });
    await expect(ledgerService.listLedger({ emp_id: 'PAY-1', role: 'Payroll Officer' }, { emp_id: 'PCGG-2024-001' })).resolves.toMatchObject({ total: 3 });
    await expect(ledgerService.listLedger(supervisor, { emp_id: 'PCGG-2024-001' })).resolves.toMatchObject({ total: 3 });
    await expect(ledgerService.listLedger(otherSupervisor, { emp_id: 'PCGG-2024-001' })).rejects.toMatchObject({ status: 404 });
    await expect(ledgerService.listLedger(employee, { emp_id: 'SA-1' })).rejects.toMatchObject({ status: 404 });
  });

  test.each([
    [{ page: '0' }, 'page must be a positive whole number.'],
    [{ page: 'x' }, 'page must be a positive whole number.'],
    [{ per_page: '201' }, 'per_page must be from 1 to 200.'],
    [{ per_page: '1.5' }, 'per_page must be from 1 to 200.'],
    [{ credit_type: 'CTO' }, 'credit_type must be VL or SL.'],
  ])('rejects %j', async (query, message) => {
    await expect(ledgerService.listLedger(employee, query)).rejects.toMatchObject({ status: 400, message });
  });
});

describe('summary: leave without pay, CTO and yearly entitlements', () => {
  let pool;
  let summaryService;

  function answer({ lwop = { hris_days: '0', external_days: '0' }, cto = [], usage = [], ctoError } = {}) {
    pool.query.mockImplementation(async sql => {
      if (/FROM leave_balances/.test(sql)) return { rows: [{ vacation_leave: '5.000', sick_leave: '7.000' }] };
      if (/GROUP BY 1, 2, 3/.test(sql)) return { rows: usage };
      if (/external_leave_records/.test(sql)) return { rows: [lwop] };
      if (/FROM cto_balances/.test(sql)) {
        if (ctoError) throw Object.assign(new Error('relation "cto_balances" does not exist'), { code: ctoError });
        return { rows: cto };
      }
      return { rows: [] };
    });
  }

  beforeEach(() => {
    pool = { query: jest.fn() };
    summaryService = createLeaveApplicationService({ pool, roles, now: () => new Date('2027-02-01T02:00:00Z') });
  });

  test('adds approved leave without pay for the year (HRIS plus HRDD) and the HRDD CTO balance', async () => {
    answer({ lwop: { hris_days: '2.000', external_days: '1.5' }, cto: [{ balance_hours: '20.00', updated_at: '2027-01-30 08:00:00' }] });
    const summary = await summaryService.getSummary(employee, {});
    expect(summary.lwop).toEqual({ year: 2027, days: 3.5, hris_days: 2, external_days: 1.5 });
    expect(summary.cto).toEqual({ balance_hours: 20, balance_days: 2.5, updated_at: '2027-01-30 08:00:00', source: 'HRDD' });
    expect(summary.balances).toEqual({ vacation_leave: 5, sick_leave: 7 });
  });

  test('LWOP counts only approved, unarchived leave that starts in the requested year', async () => {
    answer();
    await summaryService.getSummary(employee, { year: '2026' });
    const call = pool.query.mock.calls.find(([sql]) => /external_leave_records/.test(sql));
    expect(call[1]).toEqual(['PCGG-2024-001', 2026]);
    const sql = call[0].replace(/\s+/g, ' ');
    expect(sql).toContain("status = 'Approved' AND archived_at IS NULL");
    expect(sql).toContain('make_date($2, 1, 1)');
  });

  test('no LWOP and no CTO record read as zero days and null', async () => {
    answer();
    const summary = await summaryService.getSummary(employee, {});
    expect(summary.lwop).toEqual({ year: 2027, days: 0, hris_days: 0, external_days: 0 });
    expect(summary.cto).toBeNull();
  });

  test('a database without the CTO table still returns the summary; other errors are not hidden', async () => {
    answer({ ctoError: '42P01' });
    await expect(summaryService.getSummary(employee, {})).resolves.toMatchObject({ cto: null });
    answer({ ctoError: '08006' });
    await expect(summaryService.getSummary(employee, {})).rejects.toMatchObject({ code: '08006' });
  });

  test('every yearly-limited leave type is reported with its limit', async () => {
    answer({ usage: [{ leave_code: 'SPL', leave_type: 'Special Privilege Leave', status: 'Approved', days: '2' }] });
    const summary = await summaryService.getSummary(employee, {});
    const codes = summary.usage.map(item => item.code);
    expect(codes).toEqual(expect.arrayContaining(['FL', 'SPL', 'SOLO', 'VAWC', 'SEL']));
    expect(summary.usage.find(item => item.code === 'SPL')).toMatchObject({ cap: 3, approved: 2, pending: 0 });
  });
});

describe('dry-run validation reports database conflicts', () => {
  let pool;
  let dryRun;
  const request = {
    leave_code: 'VL', start_date: '2027-03-01', end_date: '2027-03-02',
    details: { location: 'within_ph', location_detail: 'Baguio' }, commutation: 'Not Requested',
  };

  function answer({ overlap = [], pending = [], worked = [], sex = 'Male', vl = '5.000' } = {}) {
    pool.query.mockImplementation(async sql => {
      const text = sql.replace(/\s+/g, ' ');
      if (/LEFT JOIN salary_grades/.test(text)) {
        return { rows: [{ emp_id: 'PCGG-2024-001', first_name: 'Juan', last_name: 'Dela Cruz', department: 'Legal', sex }] };
      }
      if (/FROM leave_balances/.test(text)) return { rows: [{ vacation_leave: vl, sick_leave: '5.000' }] };
      if (/FROM holidays/.test(text)) return { rows: [] };
      if (/COALESCE\(SUM\(days\), 0\) AS used/.test(text)) return { rows: [{ used: '0' }] };
      if (/leave_code IN \('MONETIZATION', 'TERMINAL'\)/.test(text)) return { rows: pending };
      if (/start_date <= \$3::date AND end_date >= \$2::date/.test(text)) return { rows: overlap };
      if (/FROM attendance/.test(text)) return { rows: worked };
      return { rows: [] };
    });
  }

  beforeEach(() => {
    pool = { query: jest.fn() };
    dryRun = createLeaveApplicationService({ pool, roles, now: () => new Date('2027-02-01T02:00:00Z') });
  });

  test('a clean request has no errors', async () => {
    answer();
    await expect(dryRun.validate(employee, request)).resolves.toMatchObject({ errors: [], days: 2, days_with_pay: 2, days_without_pay: 0 });
  });

  test('overlapping an existing pending or approved leave is an error before submitting', async () => {
    answer({ overlap: [{ leave_id: 'LV-OLD' }] });
    const result = await dryRun.validate(employee, request);
    expect(result.errors).toEqual(['These dates overlap leave application LV-OLD.']);
    expect(pool.query.mock.calls.find(([sql]) => /start_date <= \$3::date/.test(sql))[1]).toEqual(['PCGG-2024-001', '2027-03-01', '2027-03-02']);
  });

  test('existing attendance on the leave dates is a warning for HR, not a block', async () => {
    answer({ worked: [{ date: '2027-03-01' }] });
    const result = await dryRun.validate(employee, request);
    expect(result.errors).toEqual([]);
    expect(result.flags).toEqual([expect.objectContaining({ code: 'ATTENDANCE_ON_LEAVE_DATES', message: expect.stringContaining('2027-03-01') })]);
  });

  test('a pending monetization or terminal application blocks another one', async () => {
    answer({ pending: [{ leave_id: 'LV-MON' }] });
    const result = await dryRun.validate(employee, { leave_code: 'MONETIZATION', details: { vl_days: 1, sl_days: 0 } });
    expect(result.errors).toEqual(['Application LV-MON for monetization/terminal leave is still pending.']);
  });

  test('conflict checks are skipped when the dates are unusable, so the rule error is the only message', async () => {
    answer({ overlap: [{ leave_id: 'LV-OLD' }] });
    const result = await dryRun.validate(employee, { ...request, start_date: '2027-03-05', end_date: '2027-03-01' });
    expect(result.errors).toEqual(['The end date cannot be before the start date.']);
  });

  test('the employee lookup reads the sex from the PDS', async () => {
    answer();
    await dryRun.validate(employee, request);
    const lookup = pool.query.mock.calls.find(([sql]) => /LEFT JOIN salary_grades/.test(sql))[0].replace(/\s+/g, ' ');
    expect(lookup).toContain("data->'personal'->>'sex' AS sex");
    expect(lookup).toMatch(/u\.role AS employee_role, pds\.middle_name, pds\.sex/);
  });

  test('the PDS sex is passed to the eligibility rule', async () => {
    answer({ sex: 'Male' });
    const result = await dryRun.validate(employee, { leave_code: 'ML', start_date: '2027-03-01', end_date: '2027-06-13', details: {} });
    expect(result.errors).toContain('Maternity Leave is available to female employees only.');
    answer({ sex: null });
    const unknown = await dryRun.validate(employee, { leave_code: 'ML', start_date: '2027-03-01', end_date: '2027-06-13', details: {} });
    expect(unknown.errors).toEqual([]);
    expect(unknown.flags.map(flag => flag.code)).toContain('ELIGIBILITY_UNVERIFIED');
  });

  test('credits flow into the paid/unpaid split', async () => {
    answer({ vl: '1.000' });
    await expect(dryRun.validate(employee, request)).resolves.toMatchObject({ days: 2, days_with_pay: 1, days_without_pay: 1, balances: { vacation_leave: 1 } });
  });

  test('another employee cannot be validated for without HR rights', async () => {
    answer();
    await expect(dryRun.validate(employee, { ...request, emp_id: 'PCGG-2024-009' })).rejects.toMatchObject({ status: 403 });
  });
});
