const { sanitizePDS } = require('./pdsValidation');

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
