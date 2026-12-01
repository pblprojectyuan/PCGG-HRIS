const { createEmployeeContactService } = require('./employee-contact-service');

function fixture(result = { rows: [{ email: 'a@sample.org', mobile_no: '+14155552671', telephone_no: '' }] }) {
  const pool = { query: jest.fn(async () => result) };
  return { pool, service: createEmployeeContactService(pool) };
}

test('merges only normalized contact keys into the stored PDS', async () => {
  const { pool, service } = fixture();
  await service.update('EMP-1', { email: ' a@sample.org ', mobile_no: '+14155552671', telephone_no: '0344337788' });
  const [sql, params] = pool.query.mock.calls[0];
  expect(sql).toMatch(/COALESCE\(pds, '\{\}'::jsonb\) \|\| \$2::jsonb/);
  expect(params[0]).toBe('EMP-1');
  expect(JSON.parse(params[1])).toEqual({ email: 'a@sample.org', mobile_no: '+14155552671', telephone_no: '+63344337788' });
});

test('allows clearing contact fields', async () => {
  const { pool, service } = fixture();
  await service.update('EMP-1', { telephone_no: '' });
  expect(JSON.parse(pool.query.mock.calls[0][1][1])).toEqual({ telephone_no: '' });
});

test.each([
  [{ tin_no: '123456789' }, /Only the PDS contact email/],
  [{ email: 'asfmkpiasfkm@gmail.asdasd' }, /not a recognized email domain/],
  [{ mobile_no: '0917-123-4567' }, /no spaces or hyphens/],
  [{ mobile_no: '+9991234567' }, /Unknown country calling code/],
  [{ mobile_no: '0344337788' }, /not a Philippines \(\+63\) mobile number/],
  [{ telephone_no: 1234 }, /must be text/],
  [{}, /at least one contact detail/],
])('rejects %j without writing', async (input, message) => {
  const { pool, service } = fixture();
  await expect(service.update('EMP-1', input)).rejects.toMatchObject({ status: 400, message: expect.stringMatching(message) });
  expect(pool.query).not.toHaveBeenCalled();
});

test('returns null for a missing employee and maps stored-PDS constraint failures to 409', async () => {
  expect(await fixture({ rows: [] }).service.update('EMP-404', { email: 'a@sample.org' })).toBeNull();
  const { pool, service } = fixture();
  pool.query.mockRejectedValueOnce(Object.assign(new Error('check violation'), { code: '23514' }));
  await expect(service.update('EMP-1', { email: 'a@sample.org' })).rejects.toMatchObject({ status: 409 });
});
