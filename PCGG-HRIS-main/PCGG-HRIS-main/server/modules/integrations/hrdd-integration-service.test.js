const { createHrddIntegrationService } = require('./hrdd-integration-service');

describe('HRDD integration service', () => {
  let pool;
  let service;

  beforeEach(() => {
    pool = { query: jest.fn() };
    service = createHrddIntegrationService(pool);
  });

  test('requires employee ID and at least one leave balance', async () => {
    await expect(service.syncLeaveBalance({ vacation_leave: 4 }))
      .rejects.toMatchObject({ status: 400, message: 'emp_id is required.' });
    await expect(service.syncLeaveBalance({ emp_id: 'EMP-1' }))
      .rejects.toMatchObject({ status: 400, message: 'At least one of vacation_leave or sick_leave is required.' });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('upserts leave balances and logs the sync', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ emp_id: 'EMP-1', vacation_leave: '10', sick_leave: '8' }] })
      .mockResolvedValueOnce({ rows: [] });

    await expect(service.syncLeaveBalance({ emp_id: 'EMP-1', vacation_leave: 10, sick_leave: 8 }))
      .resolves.toEqual({ emp_id: 'EMP-1', vacation_leave: '10', sick_leave: '8' });
    expect(pool.query.mock.calls[0][1]).toEqual(['EMP-1', 10, 8]);
    expect(pool.query.mock.calls[1][1]).toEqual([
      'EMP-1', 'HRDD_LEAVE_BALANCE_SYNCED', 'leave_balance', 'EMP-1',
      JSON.stringify({ vacation_leave: 10, sick_leave: 8 }), 'HRDD_SYSTEM',
    ]);
  });

  test('syncs only the provided leave balance field', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ emp_id: 'EMP-1', vacation_leave: '12' }] })
      .mockResolvedValueOnce({ rows: [] });

    await service.syncLeaveBalance({ emp_id: 'EMP-1', vacation_leave: 12 });

    expect(pool.query.mock.calls[0][1]).toEqual(['EMP-1', 12, undefined]);
    expect(pool.query.mock.calls[0][0]).toContain('COALESCE($3::numeric, leave_balances.sick_leave)');
  });

  test('requires employee and balance hours for CTO sync', async () => {
    await expect(service.syncCtoBalance({ emp_id: 'EMP-1' }))
      .rejects.toMatchObject({ status: 400, message: 'emp_id and balance_hours are required.' });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('upserts the CTO balance and returns the database row', async () => {
    pool.query.mockResolvedValue({ rows: [{ emp_id: 'EMP-1', balance_hours: '7.5' }] });

    await expect(service.syncCtoBalance({ emp_id: 'EMP-1', balance_hours: 7.5 }))
      .resolves.toEqual({ emp_id: 'EMP-1', balance_hours: '7.5' });
    expect(pool.query.mock.calls[0][1]).toEqual(['EMP-1', 7.5]);
  });

  test('validates required fields and status for leave record sync', async () => {
    await expect(service.syncLeaveRecord({ emp_id: 'EMP-1' }))
      .rejects.toMatchObject({ status: 400, message: 'external_id, emp_id, start_date, and end_date are required.' });
    await expect(service.syncLeaveRecord({
      external_id: 'HRDD-1', emp_id: 'EMP-1', start_date: '2026-10-01', end_date: '2026-10-02', status: 'Pending',
    })).rejects.toMatchObject({ status: 400, message: "status must be 'Approved', 'Rejected', or 'Cancelled'." });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('upserts leave record idempotently with default type/status/day values and audit', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ external_id: 'HRDD-1', status: 'Approved' }] })
      .mockResolvedValueOnce({ rows: [] });

    const result = await service.syncLeaveRecord({
      external_id: 'HRDD-1', emp_id: 'EMP-1', start_date: '2026-10-01', end_date: '2026-10-02',
    });

    expect(result).toEqual({ external_id: 'HRDD-1', status: 'Approved' });
    expect(pool.query.mock.calls[0][1]).toEqual([
      'HRDD-1', 'EMP-1', 'Leave', '2026-10-01', '2026-10-02', undefined, undefined, undefined,
    ]);
    expect(pool.query.mock.calls[0][0]).toContain('ON CONFLICT (external_id) DO UPDATE');
    expect(pool.query.mock.calls[1][1][1]).toBe('HRDD_LEAVE_RECORD_SYNCED');
  });

  test('lists approved records in payroll LWOP shape and filters by employee', async () => {
    pool.query.mockResolvedValue({ rows: [{
      external_id: 'HRDD-1', emp_id: 'EMP-1', leave_type: 'Vacation',
      start_date: '2026-10-01', end_date: '2026-10-02', days_with_pay: '1.5', days_without_pay: '0.5',
    }] });

    await expect(service.listApprovedLeaveRecords('EMP-1')).resolves.toEqual([{
      emp_id: 'EMP-1', leave_type: 'Vacation', start_date: '2026-10-01', end_date: '2026-10-02',
      status: 'Approved', hr_action: { approved_days_with_pay: 1.5, approved_days_without_pay: 0.5 },
    }]);
    expect(pool.query.mock.calls[0][1]).toEqual(['EMP-1']);
    expect(pool.query.mock.calls[0][0]).toContain("status = 'Approved'");
  });
})
