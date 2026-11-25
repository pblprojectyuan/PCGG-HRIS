const { createPayrollAdjustmentService, validateCreateAdjustment, validateUpdateAdjustment } = require('./payroll-adjustment-service');

describe('payroll adjustment service', () => {
  let pool;
  let client;
  let service;

  beforeEach(() => {
    client = { query: jest.fn(), release: jest.fn() };
    pool = { query: jest.fn(), connect: jest.fn().mockResolvedValue(client) };
    service = createPayrollAdjustmentService(pool);
  });

  test('lists adjustments with earning and creator projections', async () => {
    pool.query.mockResolvedValue({ rows: [{ id: 1, payroll_id: 'PAY-1', earning_name: 'Bonus' }] });

    await expect(service.list('PAY-1')).resolves.toEqual([{ id: 1, payroll_id: 'PAY-1', earning_name: 'Bonus' }]);
    expect(pool.query.mock.calls[0][0]).toContain('LEFT JOIN earning_types');
    expect(pool.query.mock.calls[0][1]).toEqual(['PAY-1']);
  });

  test('validates new and updated adjustment payloads', () => {
    expect(validateCreateAdjustment({})).toBe('payroll_id is required.');
    expect(validateCreateAdjustment({ payroll_id: 'PAY-1', emp_id: 'EMP-1', adjustment_type: 'deduction', category: 'Other', description: 'Test', amount: 1, earning_type_id: 4 }))
      .toBe('earning_type_id can only be used for "addition" adjustments.');
    expect(validateUpdateAdjustment({ amount: 0 })).toBe('amount must be a positive number.');
    expect(validateUpdateAdjustment({ adjustment_type: 'deduction', earning_type_id: 4 }))
      .toBe('earning_type_id can only be used for "addition" adjustments.');
    expect(validateUpdateAdjustment({ category: 'Other' })).toBeUndefined();
  });

  test('creates adjustment, recalculates adjusted net pay and commits atomically', async () => {
    const adjustment = { id: 7, payroll_id: 'PAY-1', adjustment_type: 'addition', amount: '100.00' };
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ status: 'Draft' }] })
      .mockResolvedValueOnce({ rows: [adjustment] })
      .mockResolvedValueOnce({ rows: [{ net_pay: '1000.00' }] })
      .mockResolvedValueOnce({ rows: [{ total_additions: '100.00', total_deductions: '25.00' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    const result = await service.create({
      payroll_id: 'PAY-1', emp_id: 'EMP-1', adjustment_type: 'addition',
      category: 'Bonus', description: 'Performance bonus', amount: '100', earning_type_id: 3,
    }, { emp_id: 'HR-1' });

    expect(result).toEqual(adjustment);
    expect(client.query).toHaveBeenNthCalledWith(1, 'BEGIN');
    expect(client.query).toHaveBeenNthCalledWith(2,
      'SELECT status FROM payroll_records WHERE payroll_id = $1 FOR UPDATE', ['PAY-1']
    );
    expect(client.query).toHaveBeenNthCalledWith(4,
      'SELECT net_pay FROM payroll_records WHERE payroll_id = $1 FOR UPDATE', ['PAY-1']
    );
    expect(client.query).toHaveBeenNthCalledWith(6,
      'UPDATE payroll_records SET adjusted_net_pay = $2 WHERE payroll_id = $1', ['PAY-1', 1075]
    );
    expect(client.query).toHaveBeenNthCalledWith(8, 'COMMIT');
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  test('rejects creation on missing or released payroll and rolls back', async () => {
    let payrollChecks = 0;
    client.query.mockImplementation(async sql => {
      if (sql === 'SELECT status FROM payroll_records WHERE payroll_id = $1 FOR UPDATE') {
        payrollChecks++;
        return payrollChecks === 1 ? { rows: [] } : { rows: [{ status: 'Released' }] };
      }
      return { rows: [] };
    });
    const input = {
      payroll_id: 'PAY-1', emp_id: 'EMP-1', adjustment_type: 'addition',
      category: 'Bonus', description: 'Test', amount: 10,
    };

    await expect(service.create(input, { emp_id: 'HR-1' }))
      .rejects.toMatchObject({ status: 404, message: 'Payroll record not found.' });
    await expect(service.create(input, { emp_id: 'HR-1' }))
      .rejects.toMatchObject({ status: 409, message: 'Cannot adjust a Released payroll record.' });
    expect(client.query.mock.calls.filter(([sql]) => sql === 'ROLLBACK')).toHaveLength(2);
    expect(client.release).toHaveBeenCalledTimes(2);
  });

  test('updates an adjustment and recalculates its parent payroll net', async () => {
    const old = { id: 7, payroll_id: 'PAY-1', emp_id: 'EMP-1', adjustment_type: 'addition', category: 'Bonus', amount: '100' };
    const updated = { ...old, amount: '150' };
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [old] })
      .mockResolvedValueOnce({ rows: [{ status: 'Draft' }] })
      .mockResolvedValueOnce({ rows: [updated] })
      .mockResolvedValueOnce({ rows: [{ net_pay: '1000' }] })
      .mockResolvedValueOnce({ rows: [{ total_additions: '150', total_deductions: '0' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    await expect(service.update('7', { amount: '150' }, { emp_id: 'HR-1' })).resolves.toEqual(updated);
    expect(client.query.mock.calls[6][1]).toEqual(['PAY-1', 1150]);
    expect(client.query.mock.calls[8][0]).toBe('COMMIT');
  });

  test('returns 404 and 409 for missing adjustments or released payroll updates', async () => {
    let adjustmentReads = 0;
    client.query.mockImplementation(async sql => {
      if (/^SELECT \* FROM payroll_adjustments WHERE id = \$1/.test(sql)) {
        adjustmentReads++;
        return adjustmentReads === 1 ? { rows: [] } : { rows: [{ id: 7, payroll_id: 'PAY-1' }] };
      }
      if (sql === 'SELECT status FROM payroll_records WHERE payroll_id = $1 FOR UPDATE') {
        return { rows: [{ status: 'Released' }] };
      }
      return { rows: [] };
    });

    await expect(service.update('missing', {}, { emp_id: 'HR-1' }))
      .rejects.toMatchObject({ status: 404, message: 'Adjustment not found.' });
    await expect(service.update('7', {}, { emp_id: 'HR-1' }))
      .rejects.toMatchObject({ status: 409, message: 'Cannot adjust a Released payroll record.' });
  });

  test('deletes an adjustment, recalculates adjusted net, audits, and commits', async () => {
    const old = { id: 7, payroll_id: 'PAY-1', emp_id: 'EMP-1', adjustment_type: 'deduction', category: 'Loan', amount: '50' };
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [old] })
      .mockResolvedValueOnce({ rows: [{ status: 'Draft' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ net_pay: '1000' }] })
      .mockResolvedValueOnce({ rows: [{ total_additions: '0', total_deductions: '0' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    await expect(service.archive('7', { emp_id: 'HR-1' })).resolves.toEqual({ message: 'Adjustment archived.' });
    expect(client.query.mock.calls[6][1]).toEqual(['PAY-1', 1000]);
    expect(client.query.mock.calls[8][0]).toBe('COMMIT');
  });
});
