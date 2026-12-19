const { createLicenseService, classifyExpiry, validateLicenseInput } = require('./license-service');

const hr = { emp_id: 'HR-1', role: 'HR Administrator' };
const validDetails = {
  license_type: 'PRC',
  issuing_authority: 'PRC',
  issue_date: '2020-01-01',
  expiration_date: '2099-01-01',
  status: 'Active',
};

describe('license input validation', () => {
  const now = new Date('2026-10-23T08:00:00Z');

  test.each([
    [{ license_type: '' }, 'License type must be selected.'],
    [{ license_type: null }, 'License type must be selected.'],
    [{ issuing_authority: '' }, 'Issuing authority must be selected.'],
    [{ issuing_authority: null }, 'Issuing authority must be selected.'],
    [{ status: '' }, 'Select a valid license status.'],
    [{ status: 'Unknown' }, 'Select a valid license status.'],
    [{ issue_date: null }, 'Issue date is required.'],
    [{ issue_date: '2026-02-30' }, 'Issue date must be a valid date.'],
    [{ expiration_date: '2026-02-30' }, 'Expiration date must be a valid date.'],
    [{ expiration_date: '2020-01-01' }, 'Expiration date must be after the issue date.'],
    [{ expiration_date: '2019-12-31' }, 'Expiration date must be after the issue date.'],
    [{ expiration_date: '2026-10-23' }, 'Expiration date must be in the future.'],
    [{ expiration_date: '2026-10-22' }, 'Expiration date must be in the future.'],
    [{ issue_date: '2099-01-02' }, 'Expiration date must be after the issue date.'],
    [{ notes: {} }, 'Notes must be text or null.'],
  ])('rejects invalid details %j', (overrides, message) => {
    expect(() => validateLicenseInput({ ...validDetails, ...overrides }, null, now))
      .toThrow(message);
  });

  test.each([null, undefined, '', '   '])('accepts optional notes %j as null', notes => {
    expect(validateLicenseInput({ ...validDetails, notes }, null, now).notes).toBeNull();
  });

  test.each([null, '', undefined])('allows a non-expiring entry with expiration %j', expiration_date => {
    expect(validateLicenseInput({ ...validDetails, expiration_date }, null, now).expiration_date).toBeNull();
  });

  test('allows a past issue date and a strictly future expiry, with trimmed notes', () => {
    expect(validateLicenseInput({ ...validDetails, expiration_date: '2026-10-24', notes: '  Evidence  ' }, null, now))
      .toMatchObject({ issue_date: '2020-01-01', expiration_date: '2026-10-24', notes: 'Evidence' });
  });

  test('uses the Manila date across the UTC day boundary', () => {
    const afterMidnight = new Date('2026-10-23T16:30:00Z');
    expect(() => validateLicenseInput({ ...validDetails, expiration_date: '2026-10-24' }, null, afterMidnight))
      .toThrow('Expiration date must be in the future.');
    expect(validateLicenseInput({ ...validDetails, expiration_date: '2026-10-25' }, null, afterMidnight).expiration_date)
      .toBe('2026-10-25');
  });

  test('preserves unchanged historical dates but validates either date when changed', () => {
    const old = { ...validDetails, expiration_date: '2025-01-01' };
    expect(validateLicenseInput({ ...old, status: 'Revoked' }, old, now).status).toBe('Revoked');
    expect(() => validateLicenseInput({ ...old, expiration_date: '2025-02-01' }, old, now))
      .toThrow('Expiration date must be in the future.');
    expect(() => validateLicenseInput({ ...old, issue_date: '2020-02-01' }, old, now))
      .toThrow('Expiration date must be in the future.');
  });
});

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

  test('listLicenses classifies a linked license using its current PDS validity date', async () => {
    const future = new Date(Date.now() + 10 * 86400000).toISOString();
    pool.query.mockResolvedValue({
      rows: [{
        id: 1,
        expiration_date: '2020-01-01',
        pds_linked: true,
        pds_expiration_date: future,
      }],
    });

    const [license] = await service.listLicenses();

    expect(license).toMatchObject({ expiry_status: 'Expiring Soon', days_until_expiry: 10 });
  });

  test('listLicenses returns PDS-only entries without creating renewal records or assuming a status', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{
      id: null,
      emp_id: 'E',
      pds_eligibility_id: 'elig-1',
      pds_linked: true,
      pds_license_type: 'PDS License',
      pds_license_number: 'PDS-123',
      pds_expiration_date: '',
      status: null,
    }] });

    const [license] = await service.listLicenses();

    expect(license).toMatchObject({
      id: null,
      license_type: 'PDS License',
      license_number: 'PDS-123',
      expiration_date: null,
      expiry_status: null,
      days_until_expiry: null,
      status: null,
    });
    expect(pool.query).toHaveBeenCalledTimes(1);
    expect(pool.query.mock.calls[0][0]).toContain('FULL OUTER JOIN (SELECT * FROM employee_licenses WHERE archived_at IS NULL) el');
  });

  test('listLicenses filters untracked entries separately from recorded license statuses', async () => {
    pool.query.mockResolvedValueOnce({ rows: [] });

    await service.listLicenses({ emp_id: 'E', status: 'Untracked', expiring_soon: '30' });

    expect(pool.query.mock.calls[0][1]).toEqual(['E', 30]);
    expect(pool.query.mock.calls[0][0]).toContain('el.id IS NULL');
  });

  test('current PDS fields replace stale snapshots, including cleared license numbers and dates', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{
      id: 4,
      license_type: 'Old Name',
      license_number: 'OLD-123',
      expiration_date: '2020-01-01',
      pds_linked: true,
      pds_license_type: 'Updated Name',
      pds_license_number: '',
      pds_expiration_date: '',
      status: 'Suspended',
      notes: 'Retained renewal notes',
    }] });

    await expect(service.getLicense(4)).resolves.toMatchObject({
      license_type: 'Updated Name',
      license_number: null,
      expiration_date: null,
      expiry_status: null,
      days_until_expiry: null,
      status: 'Suspended',
      notes: 'Retained renewal notes',
    });
  });

  test('getLicense returns 404 or the license with expiry fields', async () => {
    pool.query.mockResolvedValueOnce({ rows: [] });
    await expect(service.getLicense(1)).rejects.toMatchObject({ status: 404, message: 'License not found.' });

    pool.query.mockResolvedValueOnce({ rows: [{ id: 1, expiration_date: null }] });
    expect(await service.getLicense(1)).toEqual({ id: 1, expiration_date: null, expiry_status: null, days_until_expiry: null });
  });

  test('getPdsEligibility returns only named PDS eligibility rows with stable IDs', async () => {
    pool.query.mockResolvedValueOnce({
      rows: [{
        pds: {
          eligibility: [
            { eligibility_id: 'elig-1', eligibility_name: 'PRC', license_number: '123', license_validity: '2027-01-01' },
            { eligibility_id: '', eligibility_name: 'No ID' },
            { eligibility_id: 'elig-2', eligibility_name: '  ' },
          ],
        },
      }],
    });

    await expect(service.getPdsEligibility('E')).resolves.toEqual([{
      eligibility_id: 'elig-1',
      eligibility_name: 'PRC',
      license_number: '123',
      license_validity: '2027-01-01',
      exam_date: '',
    }]);
  });

  test('createLicense validates employee and PDS eligibility, then inserts selected details and audits', async () => {
    await expect(service.createLicense(hr, {})).rejects.toMatchObject({ status: 400, message: 'emp_id is required.' });

    pool.query.mockResolvedValueOnce({ rows: [] });
    await expect(service.createLicense(hr, { emp_id: 'E', pds_eligibility_id: 'elig-1' }))
      .rejects.toMatchObject({ status: 400, message: 'Employee not found.' });

    pool.query
      .mockResolvedValueOnce({ rows: [{ emp_id: 'E' }] })
      .mockResolvedValueOnce({ rows: [] });
    await expect(service.createLicense(hr, { emp_id: 'E', pds_eligibility_id: 'missing' }))
      .rejects.toMatchObject({
        status: 400,
        message: 'The selected PDS eligibility entry was not found for this employee.',
      });

    pool.query
      .mockResolvedValueOnce({ rows: [{ emp_id: 'E' }] })
      .mockResolvedValueOnce({ rows: [{
        eligibility_row: {
          eligibility_id: 'elig-1',
          eligibility_name: 'PRC',
          license_number: '123',
          license_validity: '2099-01-01',
        },
      }] })
      .mockResolvedValueOnce({ rows: [{ name: 'PRC' }] })
      .mockResolvedValueOnce({ rows: [{ id: 4, emp_id: 'E', license_type: 'PRC', license_number: '123' }] })
      .mockResolvedValueOnce({ rows: [] });
    const lic = await service.createLicense(hr, {
      ...validDetails,
      emp_id: 'E',
      pds_eligibility_id: 'elig-1',
      issuing_authority: 'PRC',
    });
    expect(lic.id).toBe(4);
    expect(pool.query.mock.calls.find(([sql]) => sql.includes('INSERT INTO employee_licenses'))[1]).toEqual([
      'E', 'PRC', '123', 'PRC', '2020-01-01', '2099-01-01', 'Active', null, null, 'elig-1',
    ]);
    expect(pool.query.mock.calls.at(-1)[1][1]).toBe('LICENSE_CREATED');
  });

  test('updateLicense returns 404 or updates and audits old/new values', async () => {
    pool.query.mockReset();
    pool.query.mockResolvedValueOnce({ rows: [] });
    await expect(service.updateLicense(hr, 1, {})).rejects.toMatchObject({ status: 404 });

    pool.query
      .mockResolvedValueOnce({ rows: [{ ...validDetails, id: 1 }] })
      .mockResolvedValueOnce({ rows: [{ name: 'PRC' }] })
      .mockResolvedValueOnce({ rows: [{ name: 'PRC' }] })
      .mockResolvedValueOnce({ rows: [{ id: 1, status: 'Expired' }] })
      .mockResolvedValueOnce({ rows: [] });
    const updated = await service.updateLicense(hr, 1, { status: 'Expired' });
    expect(updated.status).toBe('Expired');
    expect(pool.query.mock.calls.find(([sql]) => sql.includes('UPDATE employee_licenses'))[1][6]).toBe('Expired');
    expect(pool.query.mock.calls.at(-1)[1][1]).toBe('LICENSE_UPDATED');
  });

  test('updateLicense keeps unlinked legacy fields editable', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ ...validDetails, id: 1, pds_eligibility_id: null }] })
      .mockResolvedValueOnce({ rows: [{ name: 'PRC' }] })
      .mockResolvedValueOnce({ rows: [{ name: 'Updated Legacy' }] })
      .mockResolvedValueOnce({ rows: [{ id: 1, license_type: 'Updated Legacy' }] })
      .mockResolvedValueOnce({ rows: [] });

    await service.updateLicense(hr, 1, {
      license_type: 'Updated Legacy',
      license_number: 'LEG-2',
      expiration_date: '2099-10-01',
    });

    const params = pool.query.mock.calls.find(([sql]) => sql.includes('UPDATE employee_licenses'))[1];
    expect(params[1]).toBe('Updated Legacy');
    expect(params[2]).toBe('LEG-2');
    expect(params[5]).toBe('2099-10-01');
  });

  test('updateLicense retains an existing PDS link and saves current blank fields instead of stale snapshots', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{
        ...validDetails, id: 4, emp_id: 'E', pds_eligibility_id: 'elig-1',
      }] })
      .mockResolvedValueOnce({ rows: [{
        eligibility_row: { eligibility_id: 'elig-1', eligibility_name: 'PRC', license_number: '', license_validity: '' },
      }] })
      .mockResolvedValueOnce({ rows: [{ name: 'PRC' }] })
      .mockResolvedValueOnce({ rows: [{ id: 4 }] })
      .mockResolvedValueOnce({ rows: [] });

    await service.updateLicense(hr, 4, { status: 'Suspended', license_number: 'Ignored' });

    expect(pool.query.mock.calls[1][1]).toEqual(['E', 'elig-1']);
    expect(pool.query.mock.calls.find(([sql]) => sql.includes('UPDATE employee_licenses'))[1]).toEqual([
      4, 'PRC', null, 'PRC', '2020-01-01', null, 'Suspended', undefined, null, false, 'elig-1',
    ]);
  });

  test('duplicate PDS linkage returns a conflict without logging success', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ emp_id: 'E' }] })
      .mockResolvedValueOnce({ rows: [{
        eligibility_row: { eligibility_name: 'PRC' },
      }] })
      .mockResolvedValueOnce({ rows: [{ name: 'PRC' }] })
      .mockRejectedValueOnce({ code: '23505', constraint: 'uq_employee_licenses_pds_eligibility' });

    await expect(service.createLicense(hr, { ...validDetails, emp_id: 'E', pds_eligibility_id: 'elig-1' }))
      .rejects.toMatchObject({ status: 409 });
    expect(pool.query).toHaveBeenCalledTimes(4);
  });

  test('rejects an issuing authority that is not an available dropdown choice', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ emp_id: 'E' }] })
      .mockResolvedValueOnce({ rows: [{ eligibility_row: { eligibility_name: 'PRC' } }] })
      .mockResolvedValueOnce({ rows: [] });
    await expect(service.createLicense(hr, {
      ...validDetails, emp_id: 'E', pds_eligibility_id: 'elig-1', issuing_authority: 'Not in lookup',
    })).rejects.toMatchObject({ status: 400, message: 'Select an available issuing authority from the dropdown.' });
    expect(pool.query.mock.calls.some(([sql]) => sql.includes('INSERT INTO employee_licenses'))).toBe(false);
  });

  test('uses PDS expiry rather than accepting a forged future expiry in the request', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ emp_id: 'E' }] })
      .mockResolvedValueOnce({ rows: [{
        eligibility_row: { eligibility_name: 'PRC', license_validity: '2021-01-01' },
      }] });
    await expect(service.createLicense(hr, {
      ...validDetails, emp_id: 'E', pds_eligibility_id: 'elig-1',
    })).rejects.toMatchObject({ status: 400, message: expect.stringContaining('in the future') });
    expect(pool.query).toHaveBeenCalledTimes(2);
  });

  test.each([null, '', '   '])('clears existing notes when sent as %j', async notes => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ ...validDetails, id: 4, notes: 'Old note' }] })
      .mockResolvedValueOnce({ rows: [{ name: 'PRC' }] })
      .mockResolvedValueOnce({ rows: [{ name: 'PRC' }] })
      .mockResolvedValueOnce({ rows: [{ id: 4, notes: null }] })
      .mockResolvedValueOnce({ rows: [] });
    await expect(service.updateLicense(hr, 4, { notes })).resolves.toMatchObject({ notes: null });
    const [sql, params] = pool.query.mock.calls.find(([text]) => text.includes('UPDATE employee_licenses'));
    expect(sql).toContain('notes             = $9');
    expect(params[8]).toBeNull();
  });

  test('preserves omitted notes and unchanged historical dates on partial edits', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{
        ...validDetails, id: 4, notes: '  Keep me  ', expiration_date: '2021-01-01',
      }] })
      .mockResolvedValueOnce({ rows: [{ name: 'PRC' }] })
      .mockResolvedValueOnce({ rows: [{ name: 'PRC' }] })
      .mockResolvedValueOnce({ rows: [{ id: 4 }] })
      .mockResolvedValueOnce({ rows: [] });
    await service.updateLicense(hr, 4, { status: 'Revoked' });
    const params = pool.query.mock.calls.find(([sql]) => sql.includes('UPDATE employee_licenses'))[1];
    expect(params[5]).toBe('2021-01-01');
    expect(params[8]).toBe('  Keep me  ');
  });

  test('rejects invalid legacy license-type selections before updating', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ ...validDetails, id: 4 }] })
      .mockResolvedValueOnce({ rows: [{ name: 'PRC' }] })
      .mockResolvedValueOnce({ rows: [] });
    await expect(service.updateLicense(hr, 4, { license_type: 'Unknown' }))
      .rejects.toMatchObject({ status: 400, message: 'Select an available license type from the dropdown.' });
    expect(pool.query.mock.calls.some(([sql]) => sql.includes('UPDATE employee_licenses'))).toBe(false);
  });

  test('keeps the stored inactive lookup choices available on historical edits', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{ ...validDetails, id: 4 }] })
      .mockResolvedValueOnce({ rows: [{ name: 'PRC' }] })
      .mockResolvedValueOnce({ rows: [{ name: 'PRC' }] })
      .mockResolvedValueOnce({ rows: [{ id: 4 }] })
      .mockResolvedValueOnce({ rows: [] });
    await service.updateLicense(hr, 4, { status: 'Revoked' });
    expect(pool.query.mock.calls[1][1]).toEqual(['PRC', 'PRC']);
    expect(pool.query.mock.calls[2][1]).toEqual(['PRC', 'PRC']);
  });

  test('does not apply the historical-date exception when switching PDS entries', async () => {
    pool.query
      .mockResolvedValueOnce({ rows: [{
        ...validDetails, id: 4, emp_id: 'E', pds_eligibility_id: 'old-entry', expiration_date: '2021-01-01',
      }] })
      .mockResolvedValueOnce({ rows: [{
        eligibility_row: { eligibility_id: 'new-entry', eligibility_name: 'PRC', license_validity: '2021-01-01' },
      }] });
    await expect(service.updateLicense(hr, 4, { pds_eligibility_id: 'new-entry' }))
      .rejects.toMatchObject({ status: 400, message: expect.stringContaining('in the future') });
    expect(pool.query).toHaveBeenCalledTimes(2);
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
