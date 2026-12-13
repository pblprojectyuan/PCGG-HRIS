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
        details, start_date, end_date, days, reason, commutation, date_filed, working, flags, required, filed_by, filed_by_role] = params;
      state.leave.push({
        id, leave_id, emp_id, office_department, position_at_filing, salary_at_filing, leave_type, leave_code,
        leave_details: JSON.parse(details), start_date, end_date, days, reason, commutation, status: 'Pending',
        date_filed, approved_by: null, approved_date: null, hr_action: null, working_dates: JSON.parse(working),
        filing_flags: JSON.parse(flags), required_documents: JSON.parse(required), attachments: [],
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

test('approval requires the documents the rules call for', async () => {
  const filed = await service.fileApplication(employee, {
    leave_code: 'PL', start_date: '2027-03-01', end_date: '2027-03-02',
  });
  expect(filed.missing_documents.map(item => item.kind)).toEqual(['proof_of_delivery', 'marriage_contract']);
  await expect(service.reviewApplication(hr, filed.id, { decision: 'Approved' })).rejects.toMatchObject({ status: 409 });
  const file = { filename: 'stored-1.pdf', originalname: 'birth.pdf', size: 10, mimetype: 'application/pdf' };
  await service.attachDocument(employee, filed.id, file, 'proof_of_delivery');
  const withBoth = await service.attachDocument(employee, filed.id, { ...file, filename: 'stored-2.pdf' }, 'marriage_contract');
  expect(withBoth.missing_documents).toEqual([]);
  expect(withBoth.attachments[0]).not.toHaveProperty('stored_name');
  await expect(service.attachDocument(employee, filed.id, file, 'not-a-requirement')).rejects.toMatchObject({ status: 400 });
  const approved = await service.reviewApplication(hr, filed.id, { decision: 'Approved' });
  expect(approved.hr_action).toMatchObject({ approved_days_with_pay: 2, vl_less: 0, sl_less: 0 });
  expect(db.state.ledger).toEqual([]);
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
