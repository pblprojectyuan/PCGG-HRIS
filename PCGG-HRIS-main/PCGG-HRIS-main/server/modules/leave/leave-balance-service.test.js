const { createLeaveBalanceService } = require('./leave-balance-service');

describe('leave balance service', () => {
  test('initializes the existing default vacation and sick balances', async () => {
    const client = { query: jest.fn().mockResolvedValue({ rows: [] }) };
    const service = createLeaveBalanceService();

    await service.initializeEmployeeBalances(client, 'EMP-1');

    expect(client.query).toHaveBeenCalledWith(
      'INSERT INTO leave_balances (emp_id, vacation_leave, sick_leave) VALUES ($1, $2, $3)',
      ['EMP-1', 15, 15]
    );
  });

  test('uses supplied balances while preserving an explicitly supplied zero', async () => {
    const client = { query: jest.fn().mockResolvedValue({ rows: [] }) };
    const service = createLeaveBalanceService();

    await service.initializeEmployeeBalances(client, 'EMP-2', { vacation_leave: 0, sick_leave: 7.5 });

    expect(client.query.mock.calls[0][1]).toEqual(['EMP-2', 0, 7.5]);
  });

  test('updates provided balances without replacing omitted balances', async () => {
    const client = { query: jest.fn().mockResolvedValue({ rows: [] }) };
    const service = createLeaveBalanceService();

    await service.updateEmployeeBalances(client, 'EMP-3', { vacation_leave: 0 });

    expect(client.query.mock.calls[0][1]).toEqual(['EMP-3', 0, undefined]);
    expect(client.query.mock.calls[0][0]).toContain('COALESCE($2, vacation_leave)');
    expect(client.query.mock.calls[0][0]).toContain('COALESCE($3, sick_leave)');
  });
});
