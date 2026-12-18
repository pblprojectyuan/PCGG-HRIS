const { createDocumentService } = require('./document-service');
const { proofEntries } = require('./pds-proof-rules');

const hr = { emp_id: 'HR-1', role: 'HR Administrator' };
const superAdmin = { emp_id: 'SA-1', role: 'Super Administrator' };
const employee = { emp_id: 'EMP-1', role: 'Regular Employee' };
const supervisor = { emp_id: 'SUP-1', role: 'Department Supervisor' };

const PDF_HEADER = Buffer.from('%PDF-1.7');

function makeFixture() {
  const client = {
    query: jest.fn(async sql => {
      if (/INSERT INTO employee_documents/.test(sql)) return { rows: [{ id: 5, emp_id: 'EMP-1', subfolder_slot: 2 }] };
      return { rows: [] };
    }),
    release: jest.fn(),
  };
  const pool = {
    query: jest.fn().mockResolvedValue({ rows: [] }),
    connect: jest.fn().mockResolvedValue(client),
  };
  const storage = {
    readHeader: jest.fn().mockResolvedValue(PDF_HEADER),
    save: jest.fn().mockResolvedValue('employees/EMP-1/subfolder-2/abc-a.pdf'),
    discard: jest.fn().mockResolvedValue(undefined),
    discardStored: jest.fn().mockResolvedValue(undefined),
    resolve: jest.fn(path => (path ? `/private/${path}` : null)),
    exists: jest.fn().mockResolvedValue(true),
  };
  const folderService = {
    listSubfolders: jest.fn().mockResolvedValue([{ slot: 1, name: 'Subfolder 1' }]),
    getSubfolder: jest.fn(async slot => {
      if (!Number.isInteger(Number(slot)) || Number(slot) < 1) {
        throw Object.assign(new Error('Choose a valid subfolder.'), { status: 400, code: 'VALIDATION_FAILED' });
      }
      return { slot: Number(slot), name: `Subfolder ${slot}` };
    }),
    ensureEmployeeFolder: jest.fn().mockResolvedValue(undefined),
  };
  const service = createDocumentService({ pool, folderService, storage });
  return { pool, client, storage, folderService, service };
}

const file = { originalname: 'a.pdf', path: '/tmp/incoming/x', size: 10, mimetype: 'application/pdf' };
const uploadBody = { emp_id: 'EMP-1', subfolder: '2', document_type: 'NOSA', title: 'T', is_confidential: 'false' };

describe('compliance-records document service', () => {
  let fixture;

  beforeEach(() => {
    fixture = makeFixture();
  });

  describe('employee index', () => {
    test('is limited to HR roles', async () => {
      await expect(fixture.service.listEmployeeIndex(employee)).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
      await expect(fixture.service.listEmployeeIndex(supervisor)).rejects.toMatchObject({ status: 403 });
      expect(fixture.pool.query).not.toHaveBeenCalled();
    });

    test('returns one paginated row per employee with defaults', async () => {
      fixture.pool.query
        .mockResolvedValueOnce({ rows: [{ total: 30 }] })
        .mockResolvedValueOnce({ rows: [{ emp_id: 'EMP-1', document_count: 2 }] });

      const result = await fixture.service.listEmployeeIndex(superAdmin, {});

      expect(result).toEqual({
        data: [{ emp_id: 'EMP-1', document_count: 2 }],
        page: 1, per_page: 25, total: 30, total_pages: 2,
      });
      const [sql, params] = fixture.pool.query.mock.calls[1];
      // Aggregates are pre-grouped in a subquery, so employees cannot repeat.
      expect(sql).toContain('GROUP BY emp_id');
      expect(sql).toContain('ORDER BY e.last_name, e.first_name, e.emp_id');
      expect(params).toEqual([25, 0]);
    });

    test('binds the search term, escapes wildcards and never interpolates it', async () => {
      fixture.pool.query.mockResolvedValue({ rows: [{ total: 0 }] });

      await fixture.service.listEmployeeIndex(hr, { search: "' OR 1=1 --", page: '3', per_page: '12' });

      const [countSql, countParams] = fixture.pool.query.mock.calls[0];
      const [rowSql, rowParams] = fixture.pool.query.mock.calls[1];
      expect(countSql).toContain('ILIKE $1');
      expect(countSql).not.toContain('OR 1=1');
      expect(rowSql).not.toContain('OR 1=1');
      expect(countParams).toEqual(["%' OR 1=1 --%"]);
      expect(rowParams).toEqual(["%' OR 1=1 --%", 12, 24]);

      fixture.pool.query.mockClear();
      await fixture.service.listEmployeeIndex(hr, { search: '50%_off\\' });
      expect(fixture.pool.query.mock.calls[0][1]).toEqual(['%50\\%\\_off\\\\%']);
    });

    test('bounds page size and page number', async () => {
      fixture.pool.query.mockResolvedValue({ rows: [{ total: 0 }] });

      await fixture.service.listEmployeeIndex(hr, { per_page: '5000', page: '999999999' });

      expect(fixture.pool.query.mock.calls[1][1]).toEqual([200, 99999 * 200]);
    });
  });

  describe('folders', () => {
    test('listEmployeeFolders allows HR and the owner only', async () => {
      await expect(fixture.service.listEmployeeFolders(employee, 'EMP-2')).rejects.toMatchObject({ status: 403 });
      await expect(fixture.service.listEmployeeFolders(supervisor, 'EMP-1')).rejects.toMatchObject({ status: 403 });
      expect(fixture.pool.query).not.toHaveBeenCalled();
    });

    test('listEmployeeFolders totals the file counts and rejects unknown employees', async () => {
      fixture.pool.query.mockResolvedValueOnce({ rows: [] });
      await expect(fixture.service.listEmployeeFolders(hr, 'EMP-9')).rejects.toMatchObject({ status: 404 });

      fixture.pool.query
        .mockResolvedValueOnce({ rows: [{ emp_id: 'EMP-1' }] })
        .mockResolvedValueOnce({ rows: [
          { slot: 1, name: 'Subfolder 1', document_count: 2 },
          { slot: 2, name: 'Subfolder 2', document_count: 0 },
          { slot: 3, name: 'Subfolder 3', document_count: 1 },
          { slot: 4, name: 'Subfolder 4', document_count: 0 },
        ] })
        .mockResolvedValueOnce({ rows: [] });

      const result = await fixture.service.listEmployeeFolders(employee, 'EMP-1');

      expect(result.total_documents).toBe(3);
      expect(result.folders).toHaveLength(4);
      expect(fixture.pool.query.mock.calls[2][0]).toContain('archived_at IS NULL');
    });

    test('rejects malformed employee ids before querying', async () => {
      await expect(fixture.service.listEmployeeFolders(hr, '../etc')).rejects.toMatchObject({ status: 404 });
      expect(fixture.pool.query).not.toHaveBeenCalled();
    });

    test('listFolderDocuments paginates active files and binds the type filter', async () => {
      fixture.pool.query
        .mockResolvedValueOnce({ rows: [{ emp_id: 'EMP-1' }] })
        .mockResolvedValueOnce({ rows: [{ total: 1 }] })
        .mockResolvedValueOnce({ rows: [{ id: 1, title: 'Med Cert' }] });

      const result = await fixture.service.listFolderDocuments(hr, 'EMP-1', '1', { document_type: "' OR 1=1 --" });

      expect(result).toMatchObject({
        folder: { slot: 1, name: 'Subfolder 1' },
        data: [{ id: 1, title: 'Med Cert' }],
        page: 1, per_page: 25, total: 1, total_pages: 1,
      });
      const [countSql, countParams] = fixture.pool.query.mock.calls[1];
      expect(countSql).toContain('ed.document_type = $3');
      expect(countSql).toContain('ed.archived_at IS NULL');
      expect(countParams).toEqual(['EMP-1', 1, "' OR 1=1 --"]);
      const [rowSql, rowParams] = fixture.pool.query.mock.calls[2];
      expect(rowSql).not.toContain('OR 1=1');
      expect(rowSql).not.toContain('file_path');
      expect(rowParams).toEqual(['EMP-1', 1, "' OR 1=1 --", 25, 0]);
    });

    test('listFolderDocuments denies other employees', async () => {
      await expect(fixture.service.listFolderDocuments(employee, 'EMP-2', '1')).rejects.toMatchObject({ status: 403 });
    });
  });

  describe('legacy listings', () => {
    test('listDocuments scopes non-HR users to their own active documents', async () => {
      fixture.pool.query.mockResolvedValue({ rows: [{ id: 1 }] });

      const rows = await fixture.service.listDocuments(employee);

      expect(rows).toEqual([{ id: 1 }]);
      expect(fixture.pool.query.mock.calls[0][0]).toContain('ed.archived_at IS NULL');
      expect(fixture.pool.query.mock.calls[0][0]).toContain('AND ed.emp_id = $1');
      expect(fixture.pool.query.mock.calls[0][0]).not.toContain('file_path');
      expect(fixture.pool.query.mock.calls[0][1]).toEqual(['EMP-1']);
    });

    test('listDocuments returns everything for HR', async () => {
      await fixture.service.listDocuments(hr);

      expect(fixture.pool.query.mock.calls[0][0]).not.toContain('ed.emp_id = $1');
      expect(fixture.pool.query.mock.calls[0][1]).toEqual([]);
    });

    test('listEmployeeDocuments denies other employees and keeps the type filter bound', async () => {
      await expect(fixture.service.listEmployeeDocuments(employee, 'EMP-2')).rejects.toMatchObject({ status: 403, message: 'Access denied.' });
      expect(fixture.pool.query).not.toHaveBeenCalled();

      await fixture.service.listEmployeeDocuments(employee, 'EMP-1', { document_type: "' OR 1=1 --" });
      expect(fixture.pool.query.mock.calls[0][0]).toContain('ed.document_type = $2');
      expect(fixture.pool.query.mock.calls[0][0]).not.toContain('OR 1=1');
      expect(fixture.pool.query.mock.calls[0][1]).toEqual(['EMP-1', "' OR 1=1 --"]);
    });
  });

  describe('uploadDocument', () => {
    test('requires a file and an HR role, and always discards the temp file', async () => {
      await expect(fixture.service.uploadDocument(hr, uploadBody, null, '::1')).rejects.toMatchObject({ status: 400 });
      await expect(fixture.service.uploadDocument(employee, uploadBody, file, '::1')).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });
      expect(fixture.storage.discard).toHaveBeenCalledWith(file.path);
      expect(fixture.storage.save).not.toHaveBeenCalled();
      expect(fixture.pool.connect).not.toHaveBeenCalled();
    });

    test('validates document type, extension, size and content signature', async () => {
      await expect(fixture.service.uploadDocument(hr, { ...uploadBody, document_type: ' ' }, file, 'ip'))
        .rejects.toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });

      await expect(fixture.service.uploadDocument(hr, uploadBody, { ...file, originalname: 'run.exe' }, 'ip'))
        .rejects.toMatchObject({ status: 400, code: 'INVALID_FILE_TYPE' });

      await expect(fixture.service.uploadDocument(hr, uploadBody, { ...file, size: 10 * 1024 * 1024 + 1 }, 'ip'))
        .rejects.toMatchObject({ status: 413, code: 'FILE_TOO_LARGE' });

      await expect(fixture.service.uploadDocument(hr, uploadBody, { ...file, size: 0 }, 'ip'))
        .rejects.toMatchObject({ status: 400 });

      fixture.storage.readHeader.mockResolvedValue(Buffer.from('MZ\x90\x00 not a pdf'));
      await expect(fixture.service.uploadDocument(hr, uploadBody, file, 'ip'))
        .rejects.toMatchObject({ status: 400, code: 'INVALID_FILE_TYPE' });

      expect(fixture.storage.save).not.toHaveBeenCalled();
      expect(fixture.storage.discard).toHaveBeenCalledTimes(5);
    });

    test('rejects a missing subfolder or unknown employee', async () => {
      await expect(fixture.service.uploadDocument(hr, { ...uploadBody, subfolder: undefined }, file, 'ip'))
        .rejects.toMatchObject({ status: 400 });
      expect(fixture.folderService.getSubfolder).toHaveBeenCalledWith(undefined);

      fixture.pool.query.mockResolvedValueOnce({ rows: [] });
      await expect(fixture.service.uploadDocument(hr, uploadBody, file, 'ip')).rejects.toMatchObject({ status: 404 });
      expect(fixture.storage.save).not.toHaveBeenCalled();
    });

    test('stores the file in the subfolder, inserts metadata, logs UPLOAD and audits', async () => {
      fixture.pool.query.mockResolvedValue({ rows: [{ emp_id: 'EMP-1' }] });

      const doc = await fixture.service.uploadDocument(
        hr,
        { ...uploadBody, title: '  Med   Cert\u0007 ', description: 'Sick leave' },
        { ...file, originalname: '../../Med Cert.pdf' },
        '1.1.1.1'
      );

      expect(doc).toEqual({ id: 5, emp_id: 'EMP-1', subfolder_slot: 2 });
      expect(fixture.folderService.ensureEmployeeFolder).toHaveBeenCalledWith(fixture.client, 'EMP-1', 2);
      const [tempPath, empId, slot, storedName] = fixture.storage.save.mock.calls[0];
      expect([tempPath, empId, slot]).toEqual([file.path, 'EMP-1', 2]);
      expect(storedName).toMatch(/^[0-9a-f]{12}-Med Cert\.pdf$/);

      const insert = fixture.client.query.mock.calls.find(([sql]) => /INSERT INTO employee_documents/.test(sql));
      expect(insert[1]).toEqual([
        'EMP-1', 2, 'NOSA', 'Med Cert', 'Sick leave', 'Med Cert.pdf',
        'employees/EMP-1/subfolder-2/abc-a.pdf', 10, 'application/pdf', 'HR-1', false,
        null,
      ]);
      const log = fixture.client.query.mock.calls.find(([sql]) => /INSERT INTO document_access_log/.test(sql));
      expect(log[1]).toEqual([5, 'HR-1', 'UPLOAD', '1.1.1.1']);
      const order = fixture.client.query.mock.calls.map(([sql]) => sql);
      expect(order[0]).toBe('BEGIN');
      expect(order[order.length - 1]).toBe('COMMIT');

      const auditCall = fixture.pool.query.mock.calls.find(([sql]) => /INSERT INTO audit_trail/.test(sql));
      expect(auditCall[1][1]).toBe('DOCUMENT_UPLOADED');
      expect(JSON.parse(auditCall[1][4])).toMatchObject({ subfolder: 2, filename: 'Med Cert.pdf' });
      expect(fixture.storage.discard).toHaveBeenCalledWith(file.path);
      expect(fixture.storage.discardStored).not.toHaveBeenCalled();
    });

    test('uses the sanitised file name as the title when none is given', async () => {
      fixture.pool.query.mockResolvedValue({ rows: [{ emp_id: 'EMP-1' }] });

      await fixture.service.uploadDocument(hr, { ...uploadBody, title: '' }, file, 'ip');

      const insert = fixture.client.query.mock.calls.find(([sql]) => /INSERT INTO employee_documents/.test(sql));
      expect(insert[1][3]).toBe('a.pdf');
    });

    test('a database failure rolls back and removes the stored file', async () => {
      jest.spyOn(console, 'error').mockImplementation(() => {});
      fixture.pool.query.mockResolvedValue({ rows: [{ emp_id: 'EMP-1' }] });
      fixture.client.query.mockImplementation(async sql => {
        if (/INSERT INTO employee_documents/.test(sql)) throw new Error('db down');
        return { rows: [] };
      });

      await expect(fixture.service.uploadDocument(hr, uploadBody, file, 'ip')).rejects.toThrow('db down');

      expect(fixture.client.query).toHaveBeenCalledWith('ROLLBACK');
      expect(fixture.storage.discardStored).toHaveBeenCalledWith('employees/EMP-1/subfolder-2/abc-a.pdf');
      expect(fixture.client.release).toHaveBeenCalled();
      console.error.mockRestore();
    });

    test('an access-log failure fails the upload', async () => {
      fixture.pool.query.mockResolvedValue({ rows: [{ emp_id: 'EMP-1' }] });
      fixture.client.query.mockImplementation(async sql => {
        if (/INSERT INTO employee_documents/.test(sql)) return { rows: [{ id: 5 }] };
        if (/INSERT INTO document_access_log/.test(sql)) throw new Error('log down');
        return { rows: [] };
      });

      await expect(fixture.service.uploadDocument(hr, uploadBody, file, 'ip')).rejects.toThrow('log down');
      expect(fixture.storage.discardStored).toHaveBeenCalled();
    });

    test('an audit-trail failure is swallowed', async () => {
      jest.spyOn(console, 'error').mockImplementation(() => {});
      fixture.pool.query.mockImplementation(async sql => {
        if (/INSERT INTO audit_trail/.test(sql)) throw new Error('audit down');
        return { rows: [{ emp_id: 'EMP-1' }] };
      });

      await expect(fixture.service.uploadDocument(hr, uploadBody, file, 'ip')).resolves.toMatchObject({ id: 5 });
      console.error.mockRestore();
    });
  });

  describe('PDS supporting documents', () => {
    const pds = { work_experience: [{ position_title: 'Analyst' }, { position_title: 'Officer' }] };
    const entryKey = proofEntries(pds, 2)[0].key;

    test('an employee can upload proof for their own saved entry', async () => {
      fixture.pool.query.mockResolvedValue({ rows: [{ emp_id: 'EMP-1', pds }] });
      fixture.client.query.mockImplementation(async sql => {
        if (/SELECT pds FROM employees/.test(sql)) return { rows: [{ pds }] };
        if (/INSERT INTO employee_documents/.test(sql)) return { rows: [{ id: 5, pds_entry_key: entryKey }] };
        return { rows: [] };
      });
      const doc = await fixture.service.uploadDocument(employee, { ...uploadBody, pds_entry_key: entryKey }, file, 'ip');
      expect(doc.pds_entry_key).toBe(entryKey);
      const insert = fixture.client.query.mock.calls.find(([sql]) => /INSERT INTO employee_documents/.test(sql));
      expect(insert[1][11]).toBe(entryKey);
      expect(fixture.client.query.mock.calls.some(([sql]) => /FOR SHARE/.test(sql))).toBe(true);
    });

    test('employees cannot upload to someone else even with a valid proof key', async () => {
      await expect(fixture.service.uploadDocument(employee, {
        ...uploadBody, emp_id: 'EMP-2', pds_entry_key: entryKey,
      }, file, 'ip')).rejects.toMatchObject({ status: 403 });
      expect(fixture.storage.save).not.toHaveBeenCalled();
      expect(fixture.storage.discard).toHaveBeenCalledWith(file.path);
    });

    test('stale, forged and wrong-folder keys are rejected without storing a file', async () => {
      fixture.pool.query.mockResolvedValue({ rows: [{ emp_id: 'EMP-1' }] });
      fixture.client.query.mockResolvedValue({ rows: [{ pds }] });
      for (const key of ['0'.repeat(64), proofEntries(pds, 1)[0].key]) {
        await expect(fixture.service.uploadDocument(hr, {
          ...uploadBody, pds_entry_key: key,
        }, file, 'ip')).rejects.toMatchObject({ status: 409, code: 'CONFLICT' });
      }
      await expect(fixture.service.uploadDocument(employee, {
        ...uploadBody, pds_entry_key: 'not-a-key',
      }, file, 'ip')).rejects.toMatchObject({ status: 400 });
      expect(fixture.storage.save).not.toHaveBeenCalled();
      expect(fixture.client.query).toHaveBeenCalledWith('ROLLBACK');
    });

    test('summary checks available, active linked files; unrelated files do not complete entries', async () => {
      const documents = [
        { subfolder_slot: 2, pds_entry_key: entryKey, file_path: 'available.pdf' },
        { subfolder_slot: 2, pds_entry_key: proofEntries(pds, 2)[1].key, file_path: 'missing.pdf' },
      ];
      fixture.storage.exists.mockImplementation(async path => path === 'available.pdf');
      fixture.pool.query
        .mockResolvedValueOnce({ rows: [{ emp_id: 'EMP-1', pds }] })
        .mockResolvedValueOnce({ rows: [{ slot: 2, name: 'Work Experience', document_count: 7 }] })
        .mockResolvedValueOnce({ rows: documents });
      const result = await fixture.service.listEmployeeFolders(employee, 'EMP-1');
      expect(result.folders[0].proof).toMatchObject({ required_count: 2, supported_count: 1, complete: false });
      expect(result.folders[0].proof.entries[1].document_count).toBe(0);
      expect(fixture.pool.query.mock.calls[2][0]).toContain('archived_at IS NULL');
      expect(JSON.stringify(result)).not.toContain('available.pdf');
    });
  });

  describe('download and view', () => {
    test('getDocumentForDownload handles 404, 403, missing file and logs a download', async () => {
      await expect(fixture.service.getDocumentForDownload(hr, 'abc', 'ip')).rejects.toMatchObject({ status: 404 });

      fixture.pool.query.mockResolvedValueOnce({ rows: [] });
      await expect(fixture.service.getDocumentForDownload(hr, 1, 'ip')).rejects.toMatchObject({ status: 404 });
      expect(fixture.pool.query.mock.calls[0][0]).toContain('archived_at IS NULL');

      fixture.pool.query.mockResolvedValueOnce({ rows: [{ id: 1, emp_id: 'EMP-2', file_path: 'p' }] });
      await expect(fixture.service.getDocumentForDownload(employee, 1, 'ip')).rejects.toMatchObject({ status: 403 });

      fixture.storage.exists.mockResolvedValueOnce(false);
      fixture.pool.query.mockResolvedValueOnce({ rows: [{ id: 1, emp_id: 'EMP-1', file_path: 'p' }] });
      await expect(fixture.service.getDocumentForDownload(employee, 1, 'ip')).rejects.toMatchObject({ status: 404, code: 'FILE_MISSING' });
      expect(fixture.pool.query.mock.calls.some(([sql]) => /document_access_log/.test(sql))).toBe(false);

      fixture.pool.query.mockResolvedValueOnce({ rows: [{ id: 1, emp_id: 'EMP-1', file_path: 'employees/EMP-1/subfolder-1/x.pdf', filename: 'x.pdf' }] });
      const result = await fixture.service.getDocumentForDownload(employee, 1, 'ip');
      expect(result.filePath).toBe('/private/employees/EMP-1/subfolder-1/x.pdf');
      expect(result.document.file_path).toBeUndefined();
      const log = fixture.pool.query.mock.calls.find(([sql]) => /document_access_log/.test(sql));
      expect(log[1]).toEqual([1, 'EMP-1', 'DOWNLOAD', 'ip']);
    });

    test('a traversal path stored in a row is refused', async () => {
      fixture.storage.resolve.mockReturnValue(null);
      fixture.pool.query.mockResolvedValueOnce({ rows: [{ id: 1, emp_id: 'EMP-1', file_path: '../../etc/passwd' }] });

      await expect(fixture.service.getDocumentForDownload(hr, 1, 'ip')).rejects.toMatchObject({ status: 404 });
    });

    test('getDocument enforces owner/HR access and logs VIEW', async () => {
      fixture.pool.query.mockResolvedValueOnce({ rows: [{ id: 1, emp_id: 'EMP-2' }] });
      await expect(fixture.service.getDocument(employee, 1, 'ip')).rejects.toMatchObject({ status: 403 });

      fixture.pool.query.mockResolvedValueOnce({ rows: [{ id: 1, emp_id: 'EMP-2' }] }).mockResolvedValueOnce({ rows: [] });
      expect(await fixture.service.getDocument(hr, 1, 'ip')).toMatchObject({ id: 1 });
      expect(fixture.pool.query.mock.calls[2][1][2]).toBe('VIEW');
    });
  });

  describe('rename', () => {
    const current = { id: 9, emp_id: 'EMP-1', title: 'Old', filename: 'Old.pdf' };

    test('is HR only and needs a name', async () => {
      await expect(fixture.service.renameDocument(employee, 9, { title: 'New' }, 'ip')).rejects.toMatchObject({ status: 403 });
      await expect(fixture.service.renameDocument(hr, 9, { title: ' \u0001 ' }, 'ip')).rejects.toMatchObject({ status: 400 });
      expect(fixture.pool.connect).not.toHaveBeenCalled();
    });

    test('updates title and file name, keeps the extension, logs RENAME and audits', async () => {
      fixture.client.query.mockImplementation(async sql => {
        if (/SELECT \* FROM employee_documents/.test(sql)) return { rows: [current] };
        if (/UPDATE employee_documents/.test(sql)) return { rows: [{ id: 9, emp_id: 'EMP-1', title: 'New name', filename: 'New name.pdf' }] };
        return { rows: [] };
      });

      const updated = await fixture.service.renameDocument(hr, 9, { title: 'New   name' }, 'ip');

      expect(updated.title).toBe('New name');
      const select = fixture.client.query.mock.calls.find(([sql]) => /SELECT \* FROM employee_documents/.test(sql));
      expect(select[0]).toContain('FOR UPDATE');
      const update = fixture.client.query.mock.calls.find(([sql]) => /UPDATE employee_documents/.test(sql));
      expect(update[1]).toEqual(['New name', 'New name.pdf', 9]);
      const log = fixture.client.query.mock.calls.find(([sql]) => /document_access_log/.test(sql));
      expect(log[1]).toEqual([9, 'HR-1', 'RENAME', 'ip']);
      const auditCall = fixture.pool.query.mock.calls.find(([sql]) => /audit_trail/.test(sql));
      expect(auditCall[1][1]).toBe('DOCUMENT_RENAMED');
      expect(JSON.parse(auditCall[1][4])).toMatchObject({ old_title: 'Old', new_title: 'New name' });
    });

    test('404 for archived or unknown documents', async () => {
      await expect(fixture.service.renameDocument(hr, 9, { title: 'X' }, 'ip')).rejects.toMatchObject({ status: 404 });
      expect(fixture.client.query).toHaveBeenCalledWith('ROLLBACK');
    });
  });

  describe('archive', () => {
    test('is HR only', async () => {
      await expect(fixture.service.archiveDocument(employee, 9, {}, 'ip')).rejects.toMatchObject({ status: 403 });
    });

    test('archives instead of deleting, logs ARCHIVE and audits', async () => {
      fixture.client.query.mockImplementation(async sql => {
        if (/SELECT \* FROM employee_documents/.test(sql)) return { rows: [{ id: 9, emp_id: 'EMP-1' }] };
        if (/UPDATE employee_documents/.test(sql)) {
          return { rows: [{ id: 9, emp_id: 'EMP-1', document_type: 'NOSA', title: 'T', filename: 'a.pdf', subfolder_slot: 1 }] };
        }
        return { rows: [] };
      });

      const archived = await fixture.service.archiveDocument(superAdmin, 9, { reason: 'Uploaded to wrong folder' }, 'ip');

      expect(archived.id).toBe(9);
      const update = fixture.client.query.mock.calls.find(([sql]) => /UPDATE employee_documents/.test(sql));
      expect(update[0]).toContain('archived_at = NOW()');
      expect(update[1]).toEqual([9, 'SA-1', 'Uploaded to wrong folder']);
      const everySql = [...fixture.client.query.mock.calls, ...fixture.pool.query.mock.calls].map(([sql]) => sql).join('\n');
      expect(everySql).not.toMatch(/DELETE FROM/);
      const log = fixture.client.query.mock.calls.find(([sql]) => /document_access_log/.test(sql));
      expect(log[1]).toEqual([9, 'SA-1', 'ARCHIVE', 'ip']);
      const auditCall = fixture.pool.query.mock.calls.find(([sql]) => /audit_trail/.test(sql));
      expect(auditCall[1][1]).toBe('DOCUMENT_ARCHIVED');
    });

    test('404 when already archived or missing', async () => {
      await expect(fixture.service.archiveDocument(hr, 9, {}, 'ip')).rejects.toMatchObject({ status: 404 });
      expect(fixture.client.query).toHaveBeenCalledWith('ROLLBACK');
    });
  });

  test('getAccessLog, listSubfolders and listDocumentTypes', async () => {
    fixture.pool.query.mockResolvedValue({ rows: [{ id: 1 }] });
    expect(await fixture.service.getAccessLog(3)).toEqual([{ id: 1 }]);
    expect(fixture.pool.query.mock.calls[0][1]).toEqual([3]);
    await expect(fixture.service.getAccessLog('x')).rejects.toMatchObject({ status: 404 });

    expect(await fixture.service.listSubfolders()).toEqual([{ slot: 1, name: 'Subfolder 1' }]);
    expect(fixture.service.listDocumentTypes()).toContainEqual({ value: 'NOSA', label: 'Notice of Salary Adjustment' });
  });
});

describe('folders filled from the Leave and Overtime modules', () => {
  const archivedItem = { id: 'leave-12-a1', source: 'leave', subfolder_slot: 7, title: 'Birth certificate', upload_date: '2027-02-20T01:00:00.000Z' };
  let fixture;
  let archivedSources;

  function build() {
    const base = makeFixture();
    archivedSources = {
      counts: jest.fn().mockResolvedValue({ 7: { count: 3, last_updated: '2027-02-20' }, 8: { count: 1, last_updated: null } }),
      list: jest.fn().mockResolvedValue([archivedItem, { ...archivedItem, id: 'leave-12-a2' }, { ...archivedItem, id: 'leave-12-a3' }]),
      resolve: jest.fn().mockResolvedValue({ emp_id: 'EMP-1', filename: 'birth.pdf', filePath: '/private/leave/x-birth.pdf', reference: 'leave:12:a1' }),
      exists: jest.fn().mockResolvedValue(true),
    };
    base.service = createDocumentService({ pool: base.pool, folderService: base.folderService, storage: base.storage, archivedSources });
    return base;
  }

  beforeEach(() => { fixture = build(); });

  test('folder summary adds the leave and overtime documents and marks those folders read-only', async () => {
    fixture.pool.query
      .mockResolvedValueOnce({ rows: [{ emp_id: 'EMP-1', pds: {} }] })
      .mockResolvedValueOnce({ rows: [
        { slot: 6, name: 'Government IDs', document_count: 1, last_updated: null },
        { slot: 7, name: 'Leave Supporting Documents', document_count: 0, last_updated: null },
        { slot: 8, name: 'Overtime Memos', document_count: 0, last_updated: '2027-01-01' },
        { slot: 9, name: 'Other Supporting Documents (Archive)', document_count: 2, last_updated: null },
      ] })
      .mockResolvedValueOnce({ rows: [] });
    const result = await fixture.service.listEmployeeFolders(employee, 'EMP-1');
    const bySlot = Object.fromEntries(result.folders.map(folder => [folder.slot, folder]));
    expect(bySlot[7]).toMatchObject({ document_count: 3, read_only: true, last_updated: '2027-02-20' });
    expect(bySlot[8]).toMatchObject({ document_count: 1, read_only: true, last_updated: '2027-01-01' });
    expect(bySlot[6]).toMatchObject({ document_count: 1 });
    expect(bySlot[6].read_only).toBeUndefined();
    expect(bySlot[9]).toMatchObject({ document_count: 2 });
    expect(result.total_documents).toBe(7);
    expect(bySlot[7].proof).toMatchObject({ applicable: false });
    expect(bySlot[6].proof).toMatchObject({ applicable: true });
    expect(archivedSources.counts).toHaveBeenCalledWith('EMP-1');
  });

  test('opening folder 7 pages through the leave documents instead of querying employee documents', async () => {
    fixture.pool.query.mockResolvedValueOnce({ rows: [{ emp_id: 'EMP-1', pds: {} }] });
    fixture.folderService.getSubfolder.mockResolvedValueOnce({ slot: 7, name: 'Leave Supporting Documents' });
    const result = await fixture.service.listFolderDocuments(employee, 'EMP-1', 7, { page: '2', per_page: '2' });
    expect(result).toMatchObject({ folder: { slot: 7, read_only: true }, page: 2, per_page: 2, total: 3, total_pages: 2 });
    expect(result.data.map(item => item.id)).toEqual(['leave-12-a3']);
    expect(fixture.pool.query.mock.calls.some(([sql]) => /FROM employee_documents/.test(sql))).toBe(false);
  });

  test('an employee cannot open another employee\'s leave documents', async () => {
    await expect(fixture.service.listFolderDocuments(employee, 'EMP-2', 7)).rejects.toMatchObject({ status: 403 });
    expect(archivedSources.list).not.toHaveBeenCalled();
  });

  test('folders 7 and 8 cannot be uploaded into by hand', async () => {
    for (const slot of ['7', '8']) {
      await expect(fixture.service.uploadDocument(hr, { ...uploadBody, subfolder: slot }, { ...file }))
        .rejects.toMatchObject({ status: 400, message: expect.stringContaining('filled automatically') });
    }
    expect(fixture.pool.connect).not.toHaveBeenCalled();
  });

  test('uploads into the other-documents folder and the education and ID folders still work', async () => {
    fixture.pool.query.mockResolvedValue({ rows: [{ emp_id: 'EMP-1' }] });
    for (const slot of ['5', '6', '9']) {
      await expect(fixture.service.uploadDocument(hr, { ...uploadBody, subfolder: slot }, { ...file })).resolves.toBeTruthy();
    }
    expect(fixture.client.query.mock.calls.filter(([sql]) => /INSERT INTO employee_documents/.test(sql)).map(([, params]) => params[1])).toEqual([5, 6, 9]);
  });

  test('the owner and HR can download an archived leave document; others cannot; it is audited', async () => {
    await expect(fixture.service.getArchivedDownload(employee, 'leave', '12', 'a1')).resolves.toEqual({ filename: 'birth.pdf', filePath: '/private/leave/x-birth.pdf' });
    await expect(fixture.service.getArchivedDownload(hr, 'leave', '12', 'a1')).resolves.toBeTruthy();
    await expect(fixture.service.getArchivedDownload({ emp_id: 'EMP-2', role: 'Regular Employee' }, 'leave', '12', 'a1')).rejects.toMatchObject({ status: 403 });
    await expect(fixture.service.getArchivedDownload(supervisor, 'leave', '12', 'a1')).rejects.toMatchObject({ status: 403 });
    const audits = fixture.pool.query.mock.calls.filter(([sql]) => /INSERT INTO audit_trail/.test(sql));
    expect(audits).toHaveLength(2);
    expect(audits[0][1].slice(0, 3)).toEqual(['EMP-1', 'ARCHIVED_DOCUMENT_DOWNLOADED', 'document']);
  });

  test('an unknown document or a file missing from storage is a 404', async () => {
    archivedSources.resolve.mockResolvedValueOnce(null);
    await expect(fixture.service.getArchivedDownload(hr, 'leave', '12', 'zz')).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    archivedSources.exists.mockResolvedValueOnce(false);
    await expect(fixture.service.getArchivedDownload(hr, 'leave', '12', 'a1')).rejects.toMatchObject({ status: 404, code: 'FILE_MISSING' });
  });

  test('without the archive reader the service behaves as before', async () => {
    const plain = createDocumentService({ pool: fixture.pool, folderService: fixture.folderService, storage: fixture.storage });
    await expect(plain.getArchivedDownload(hr, 'leave', '12', 'a1')).rejects.toMatchObject({ status: 404 });
  });
});
