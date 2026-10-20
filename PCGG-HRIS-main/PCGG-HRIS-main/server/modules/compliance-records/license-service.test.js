const { createLicenseService, classifyExpiry } = require('./license-service');

const hr = { emp_id: 'HR-1', role: 'HR Administrator' };

describe('classifyExpiry', () => {
  const today = new Date('2025-01-01T00:00:00Z');

  test.each([
    ['2024-12-31', 'Expired', -1],
    ['2025-01-31', 'Expiring Soon', 30],
    ['2025-03-31', 'Due Soon', 89],
    ['2025-06-01', 'Active', 151],
  ])('%s -> %s', (date, status, days) => {
    expect(classifyExpiry(date, today)).toEqual({ status, days_until_expiry: days });
  });
});

describe('compliance-records license service', () => {
  let pool;
  let service;

  beforeEach(() => {
    pool = { query: jest.fn() };
    service = createLicenseService(pool);
  });

  test('listLicenses builds filters and annotates expiry', async () => {
    const future = new Date(Date.now() + 10 * 86400000).toISOString();
    pool.query.mockResolvedValue({ rows: [{ id: 1, expiration_date: future }, { id: 2, expiration_date: null }] });

    const rows = await service.listLicenses({ emp_id: 'E', status: 'Active', expiring_soon: '60' });

    expect(pool.query.mock.calls[0][1]).toEqual(['E', 'Active', 60]);
    expect(rows[0]).toMatchObject({ id: 1, expiry_status: 'Expiring Soon', days_until_expiry: 10 });
    expect(rows[1]).toMatchObject({ id: 2, expiry_status: null, days_until_expiry: null });
  });

  test('listLicenses ignores a non-numeric expiring_soon', async () => {
    pool.query.mockResolvedValue({ rows: [] });
    await service.listLicenses({ expiring_soon: 'abc' });
    expect(pool.query.mock.calls[0][1]).toEqual([]);
  });

  test('getLicense returns 404 or the license with expiry fields', async () => {
    pool.query.mockResolvedValueOnce({ rows: [] });
    await expect(service.getLicense(1)).rejects.toMatchObject({ status: 404, message: 'License not found.' });

    pool.query.mockResolvedValueOnce({ rows: [{ id: 1, expiration_date: null }] });
    expect(await service.getLicense(1)).toEqual({ id: 1, expiration_date: null, expiry_status: null, days_until_expiry: null });
  });

  test('createLicense validates and inserts with defaults, then audits', async () => {
    await expect(service.createLicense(hr, {})).rejects.toMatchObject({ status: 400, message: 'emp_id is required.' });
    await expect(service.createLicense(hr, { emp_id: 'E' })).rejects.toMatchObject({ status: 400, message: 'license_type is required.' });

    pool.query.mockResolvedValueOnce({ rows: [] });
    await expect(service.createLicense(hr, { emp_id: 'E', license_type: 'PRC' })).rejects.toMatchObject({ status: 400, message: 'Employee not found.' });

    pool.query
      .mockResolvedValueOnce({ rows: [{ emp_id: 'E' }] })
      .mockResolvedValueOnce({ rows: [{ id: 4, emp_id: 'E', license_type: 'PRC', license_number: null }] })
      .mockResolvedValueOnce({ rows: [] });
    const lic = await service.createLicense(hr, { emp_id: 'E', license_type: 'PRC' });
    expect(lic.id).toBe(4);
    expect(pool.query.mock.calls[2][1]).toEqual(['E', 'PRC', null, null, null, null, 'Active', null, null]);
    expect(pool.query.mock.calls[3][1][1]).toBe('LICENSE_CREATED');
  });

  test('updateLicense returns 404 or updates and audits old/new values', async () => {
    pool.query.mockReset();
    pool.query.mockResolvedValueOnce({ rows: [] });
    await expect(service.updateLicense(hr, 1, {})).rejects.toMatchObject({ status: 404 });

    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 1, status: 'Active' }] })
      .mockResolvedValueOnce({ rows: [{ id: 1, status: 'Expired' }] })
      .mockResolvedValueOnce({ rows: [] });
    const updated = await service.updateLicense(hr, 1, { status: 'Expired' });
    expect(updated.status).toBe('Expired');
    expect(pool.query.mock.calls[2][1][6]).toBe('Expired');
    expect(pool.query.mock.calls[3][1][1]).toBe('LICENSE_UPDATED');
  });

  test('audit failures never break the operation', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    pool.query
      .mockResolvedValueOnce({ rows: [{ id: 1, emp_id: 'E', license_type: 'PRC', license_number: 'N' }] })
      .mockRejectedValueOnce(new Error('audit down'));
    await expect(service.deleteLicense(hr, 1)).resolves.toBeUndefined();
    console.error.mockRestore();
  });

  test('deleteLicense returns 404 when missing', async () => {
    pool.query.mockResolvedValueOnce({ rows: [] });
    await expect(service.deleteLicense(hr, 1)).rejects.toMatchObject({ status: 404, message: 'License not found.' });
  });
});
