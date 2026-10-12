const { createEmployeeDeploymentService } = require('./employee-deployment-service');

describe('employee deployment service', () => {
  let pool;
  let resolveDeployment;
  let service;

  beforeEach(() => {
    pool = { query: jest.fn() };
    resolveDeployment = jest.fn().mockResolvedValue({ department_id: 2, division_id: 3, sub_unit_id: 4 });
    service = createEmployeeDeploymentService(pool, resolveDeployment);
  });

  test('requires employee and deployed office fields before querying', async () => {
    await expect(service.update({ deployed_department_id: 2 }))
      .rejects.toMatchObject({ status: 400, message: 'emp_id is required.' });
    await expect(service.update({ emp_id: 'EMP-1', deployed_sub_unit_id: 4 }))
      .rejects.toMatchObject({ status: 400, message: 'A deployed division or department is required.' });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('validates hierarchy and updates employee deployment fields', async () => {
    pool.query.mockResolvedValue({ rows: [{
      emp_id: 'EMP-1', deployed_department_id: 2, deployed_division_id: 3,
      deployed_sub_unit_id: 4, is_detached_deployment: false,
    }] });
    const input = { emp_id: 'EMP-1', deployed_division_id: 3, deployed_sub_unit_id: 4 };

    const result = await service.update(input);

    expect(resolveDeployment).toHaveBeenCalledWith(input, pool);
    expect(pool.query.mock.calls[0][0]).toContain('UPDATE employees SET');
    expect(pool.query.mock.calls[0][1]).toEqual(['EMP-1', 2, 3, 4]);
    expect(result).toEqual({
      message: 'Deployment updated.',
      employee: {
        emp_id: 'EMP-1', deployed_department_id: 2, deployed_division_id: 3,
        deployed_sub_unit_id: 4, is_detached_deployment: false,
      },
    });
  });

  test('returns null when the employee does not exist', async () => {
    pool.query.mockResolvedValue({ rows: [] });

    await expect(service.update({ emp_id: 'MISSING', deployed_department_id: 2 })).resolves.toBeNull();
  });
});
