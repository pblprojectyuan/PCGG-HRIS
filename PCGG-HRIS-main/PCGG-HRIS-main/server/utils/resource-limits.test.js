const { boundedRows, resourceLimitError } = require('./resource-limits');

describe('resource limits', () => {
  test('retains array identity at the bound and rejects the sentinel row', () => {
    const rows = [{ id: 1 }, { id: 2 }];
    expect(boundedRows(rows, 2, 'List')).toBe(rows);
    expect(() => boundedRows([...rows, {}], 2, 'List')).toThrow(
      expect.objectContaining({ status: 413, code: 'RESOURCE_LIMIT' })
    );
  });

  test('creates an explicit resource error', () => {
    expect(resourceLimitError('Bound exceeded')).toMatchObject({
      status: 413, code: 'RESOURCE_LIMIT', message: 'Bound exceeded',
    });
  });
});
