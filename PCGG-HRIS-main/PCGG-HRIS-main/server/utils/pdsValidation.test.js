const { sanitizePDS, validPCN } = require('./pdsValidation');

test.each(['0917-123-4567', '+63-917-123-4567', '+639171234567'])('preserves valid mobile %s', value => {
  const { pds, changes } = sanitizePDS({ mobile_no: value });
  expect(pds.mobile_no).toBe('+639171234567');
  expect(changes).toEqual([]);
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

test('clears mobile values that are not 11 digits beginning with 09', () => {
  const { pds, changes } = sanitizePDS({ mobile_no: '0917-123-456' });
  expect(pds.mobile_no).toBe('');
  expect(changes[0]).toMatch(/valid Philippine mobile number/);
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
