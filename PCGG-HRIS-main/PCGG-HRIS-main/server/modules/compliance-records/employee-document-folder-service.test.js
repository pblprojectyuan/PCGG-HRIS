const { createEmployeeDocumentFolderService } = require('./employee-document-folder-service');

function makeFixture() {
  const pool = { query: jest.fn().mockResolvedValue({ rows: [], rowCount: 0 }) };
  const storage = {
    ensureFolder: jest.fn().mockResolvedValue(undefined),
    exists: jest.fn().mockResolvedValue(true),
    move: jest.fn().mockResolvedValue(undefined),
    folderPath: jest.fn((empId, slot) => `employees/${empId}/subfolder-${slot}`),
  };
  const service = createEmployeeDocumentFolderService({ pool, storage });
  return { pool, storage, service };
}

describe('employee document folder service', () => {
  test('listSubfolders reads the configured names in slot order', async () => {
    const { pool, service } = makeFixture();
    pool.query.mockResolvedValue({ rows: [{ slot: 1, name: 'Subfolder 1' }, { slot: 2, name: 'Subfolder 2' }] });

    expect(await service.listSubfolders()).toHaveLength(2);
    expect(pool.query.mock.calls[0][0]).toContain('FROM document_subfolders');
    expect(pool.query.mock.calls[0][0]).toContain('ORDER BY slot');
  });

  test('getSubfolder validates the slot and reports unknown subfolders', async () => {
    const { pool, service } = makeFixture();

    for (const bad of [undefined, null, 'abc', '0', -1, 1.5, '1; DROP TABLE x']) {
      await expect(service.getSubfolder(bad)).rejects.toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });
    }
    expect(pool.query).not.toHaveBeenCalled();

    pool.query.mockResolvedValueOnce({ rows: [] });
    await expect(service.getSubfolder('9')).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });

    pool.query.mockResolvedValueOnce({ rows: [{ slot: 2, name: 'Subfolder 2' }] });
    expect(await service.getSubfolder('2')).toEqual({ slot: 2, name: 'Subfolder 2' });
    expect(pool.query.mock.calls[1][1]).toEqual([2]);
  });

  test('initializeEmployeeFolders creates every configured subfolder idempotently on the given client', async () => {
    const { pool, service } = makeFixture();
    const client = { query: jest.fn().mockResolvedValue({ rows: [] }) };

    await service.initializeEmployeeFolders(client, 'EMP-1');

    const [sql, params] = client.query.mock.calls[0];
    expect(sql).toContain('INSERT INTO employee_document_folders');
    expect(sql).toContain('FROM document_subfolders');
    expect(sql).toContain('ON CONFLICT (emp_id, slot) DO NOTHING');
    expect(params).toEqual(['EMP-1']);
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('ensureEmployeeFolder is idempotent', async () => {
    const { service } = makeFixture();
    const client = { query: jest.fn().mockResolvedValue({ rows: [] }) };

    await service.ensureEmployeeFolder(client, 'EMP-1', 2);

    expect(client.query.mock.calls[0][0]).toContain('ON CONFLICT (emp_id, slot) DO NOTHING');
    expect(client.query.mock.calls[0][1]).toEqual(['EMP-1', 2]);
  });

  test('prepareEmployeeStorage creates a directory per configured subfolder', async () => {
    const { pool, storage, service } = makeFixture();
    pool.query.mockResolvedValue({ rows: [{ slot: 1 }, { slot: 2 }, { slot: 3 }, { slot: 4 }] });

    expect(await service.prepareEmployeeStorage('EMP-1')).toBe(4);
    expect(storage.ensureFolder.mock.calls).toEqual([['EMP-1', 1], ['EMP-1', 2], ['EMP-1', 3], ['EMP-1', 4]]);
  });

  test('backfillAllEmployees inserts missing folders and reports employees it could not prepare', async () => {
    const { pool, storage, service } = makeFixture();
    pool.query.mockImplementation(async sql => {
      if (/INSERT INTO employee_document_folders/.test(sql)) return { rows: [], rowCount: 8 };
      if (/SELECT emp_id FROM employees/.test(sql)) return { rows: [{ emp_id: 'EMP-1' }, { emp_id: 'BAD ID' }] };
      return { rows: [{ slot: 1 }, { slot: 2 }] };
    });
    storage.ensureFolder.mockImplementation(async empId => {
      if (empId === 'BAD ID') throw new Error('Invalid employee ID.');
    });

    const result = await service.backfillAllEmployees();

    expect(result).toEqual({
      employees: 2,
      folders_created: 8,
      directories_prepared: 2,
      skipped_employee_ids: ['BAD ID'],
    });
    expect(pool.query.mock.calls[0][0]).toContain('ON CONFLICT (emp_id, slot) DO NOTHING');
  });

  describe('relocateLegacyDocuments', () => {
    const legacyRow = { id: 7, emp_id: 'EMP-1', subfolder_slot: 1, filename: 'Frame 2.png', file_path: '1700-abc-Frame 2.png' };

    test('moves existing files into the employee subfolder and updates the row', async () => {
      const { pool, storage, service } = makeFixture();
      pool.query.mockResolvedValueOnce({ rows: [legacyRow] }).mockResolvedValue({ rows: [] });

      const summary = await service.relocateLegacyDocuments();

      expect(summary).toEqual({ examined: 1, moved: 1, missing: [], failed: [] });
      expect(storage.move).toHaveBeenCalledWith('1700-abc-Frame 2.png', 'employees/EMP-1/subfolder-1/7-Frame 2.png');
      expect(pool.query.mock.calls[1][0]).toContain('UPDATE employee_documents SET file_path');
      expect(pool.query.mock.calls[1][1]).toEqual(['employees/EMP-1/subfolder-1/7-Frame 2.png', 7]);
    });

    test('leaves rows untouched when the file is missing so nothing is lost', async () => {
      const { pool, storage, service } = makeFixture();
      pool.query.mockResolvedValueOnce({ rows: [legacyRow] });
      storage.exists.mockResolvedValue(false);

      const summary = await service.relocateLegacyDocuments();

      expect(summary).toEqual({ examined: 1, moved: 0, missing: [7], failed: [] });
      expect(storage.move).not.toHaveBeenCalled();
      expect(pool.query).toHaveBeenCalledTimes(1);
    });

    test('a failed move is reported and the row keeps its original path', async () => {
      jest.spyOn(console, 'error').mockImplementation(() => {});
      const { pool, storage, service } = makeFixture();
      pool.query.mockResolvedValueOnce({ rows: [legacyRow] });
      storage.move.mockRejectedValue(new Error('EACCES'));

      const summary = await service.relocateLegacyDocuments();

      expect(summary).toEqual({ examined: 1, moved: 0, missing: [], failed: [7] });
      expect(pool.query).toHaveBeenCalledTimes(1);
      console.error.mockRestore();
    });
  });
});
