const { sanitizePDS, validPCN, checkEmail, normalizeMobile } = require('./pdsValidation');

test.each(['0917-123-4567', '+63-917-123-4567', '+639171234567'])('normalizes stored mobile %s', value => {
  const { pds, changes } = sanitizePDS({ mobile_no: value });
  expect(pds.mobile_no).toBe('+639171234567');
  expect(changes).toEqual([]);
});

test.each([
  ['+14155552671', '+14155552671'],
  ['+447911123456', '+447911123456'],
  ['+971501234567', '+971501234567'],
])('accepts international mobile %s', (value, normalized) => {
  expect(normalizeMobile(value)).toBe(normalized);
  expect(sanitizePDS({ mobile_no: value }).pds.mobile_no).toBe(normalized);
});

test('validates telephone numbers internationally', () => {
  expect(sanitizePDS({ telephone_no: '(034) 433-7788' }).pds.telephone_no).toBe('+63344337788');
  const { pds, changes } = sanitizePDS({ telephone_no: '+9991234567' });
  expect(pds.telephone_no).toBe('');
  expect(changes[0]).toMatch(/Telephone No\./);
});

test.each(['asfmkpiasfkm@gmail.asdasd', 'name@sample.test', 'name..dot@sample.org'])('rejects email %s', value => {
  expect(() => checkEmail(value)).toThrow(/is invalid/);
});

test('accepts email with a real top-level domain', () => {
  expect(() => checkEmail('first.last@pcgg.gov.ph')).not.toThrow();
});

test('validates new PCNs while leaving legacy values untouched by sanitization', () => {
  expect(validPCN('1234-5678-9012-3456')).toBe(true);
  expect(validPCN('1234567890123456')).toBe(true);
  expect(validPCN('legacy')).toBe(false);
  expect(sanitizePDS({ philsys_no: 'legacy' }).pds.philsys_no).toBe('legacy');
});

test('normalizes TIN and mobile values containing separators and other non-digits', () => {
  const { pds, changes } = sanitizePDS({
    tin_no: '123-456-789-000',
    mobile_no: '(0917) 123-4567',
  });
  expect(pds.tin_no).toBe('123456789000');
  expect(pds.mobile_no).toBe('+639171234567');
  expect(changes).toEqual([]);
});

test.each(['123-456-78', '1234567890123'])('clears TIN outside 9–12 digits: %s', value => {
  const { pds, changes } = sanitizePDS({ tin_no: value });
  expect(pds.tin_no).toBe('');
  expect(changes[0]).toMatch(/9 to 12 digits/);
});

test('clears mobile values that are not valid for their country', () => {
  const { pds, changes } = sanitizePDS({ mobile_no: '0917-123-456' });
  expect(pds.mobile_no).toBe('');
  expect(changes[0]).toMatch(/not a valid mobile number with a valid country code/);
});

describe('sanitizePDS eligibility IDs', () => {
  test('generates a stable ID for a new eligibility row', () => {
    const { pds } = sanitizePDS({
      eligibility: [{ eligibility_name: 'PRC' }],
    });

    expect(pds.eligibility[0].eligibility_id).toEqual(expect.any(String));
    expect(pds.eligibility[0].eligibility_id).not.toHaveLength(0);
  });

  test('preserves an existing eligibility ID while sanitizing the row', () => {
    const { pds } = sanitizePDS({
      eligibility: [{ eligibility_id: 'existing-id', eligibility_name: 'PRC' }],
    });

    expect(pds.eligibility[0].eligibility_id).toBe('existing-id');
  });
});
