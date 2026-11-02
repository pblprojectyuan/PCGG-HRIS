const { safeFilename } = require('./document-file-rules');

// Owns the per-employee subfolder structure of the 201 file:
//   document_subfolders          – the subfolder names (rename with one UPDATE)
//   employee_document_folders    – one row per employee per subfolder
// Files themselves are handled by document-service.
function createEmployeeDocumentFolderService({ pool, storage }) {
  async function listSubfolders(db = pool) {
    const result = await db.query('SELECT slot, name FROM document_subfolders ORDER BY slot');
    return result.rows;
  }

  async function getSubfolder(slot, db = pool) {
    const value = Number(slot);
    if (!Number.isInteger(value) || value < 1) {
      throw createError('Choose a valid subfolder.', 400, 'VALIDATION_FAILED');
    }
    const result = await db.query('SELECT slot, name FROM document_subfolders WHERE slot = $1', [value]);
    if (result.rows.length === 0) throw createError('Subfolder not found.', 404, 'NOT_FOUND');
    return result.rows[0];
  }

  // Called inside the employee-creation transaction (explicit composition,
  // same pattern as leave balances).
  async function initializeEmployeeFolders(client, empId) {
    await client.query(
      `INSERT INTO employee_document_folders (emp_id, slot)
       SELECT $1, slot FROM document_subfolders
       ON CONFLICT (emp_id, slot) DO NOTHING`,
      [empId]
    );
  }

  async function ensureEmployeeFolder(client, empId, slot) {
    await client.query(
      `INSERT INTO employee_document_folders (emp_id, slot) VALUES ($1, $2)
       ON CONFLICT (emp_id, slot) DO NOTHING`,
      [empId, slot]
    );
  }

  async function prepareEmployeeStorage(empId) {
    const subfolders = await listSubfolders();
    for (const { slot } of subfolders) {
      await storage.ensureFolder(empId, slot);
    }
    return subfolders.length;
  }

  // Idempotent backfill for employees created before the folders existed.
  async function backfillAllEmployees() {
    const inserted = await pool.query(
      `INSERT INTO employee_document_folders (emp_id, slot)
       SELECT e.emp_id, s.slot FROM employees e CROSS JOIN document_subfolders s
       ON CONFLICT (emp_id, slot) DO NOTHING`
    );
    const employees = await pool.query('SELECT emp_id FROM employees ORDER BY emp_id');
    let directories = 0;
    const skipped = [];
    for (const { emp_id: empId } of employees.rows) {
      try {
        directories += await prepareEmployeeStorage(empId);
      } catch (err) {
        skipped.push(empId);
      }
    }
    return {
      employees: employees.rows.length,
      folders_created: inserted.rowCount,
      directories_prepared: directories,
      skipped_employee_ids: skipped,
    };
  }

  // Moves legacy flat files (bare filename under the storage root) into the
  // employee/subfolder layout and updates the row. Nothing is deleted: a row
  // whose file is absent is left untouched and reported, so re-running after
  // the file is restored completes it.
  async function relocateLegacyDocuments() {
    const rows = (await pool.query(
      `SELECT id, emp_id, subfolder_slot, filename, file_path
       FROM employee_documents
       WHERE file_path NOT LIKE 'employees/%'
         AND emp_id IS NOT NULL AND subfolder_slot IS NOT NULL
       ORDER BY id`
    )).rows;

    const summary = { examined: rows.length, moved: 0, missing: [], failed: [] };
    for (const row of rows) {
      try {
        if (!(await storage.exists(row.file_path))) {
          summary.missing.push(row.id);
          continue;
        }
        const storedName = `${row.id}-${safeFilename(row.filename)}`;
        const target = `${storage.folderPath(row.emp_id, row.subfolder_slot)}/${storedName}`;
        await storage.move(row.file_path, target);
        await pool.query(
          'UPDATE employee_documents SET file_path = $1 WHERE id = $2',
          [target, row.id]
        );
        summary.moved += 1;
      } catch (err) {
        console.error(`Document ${row.id} relocation failed:`, err.message);
        summary.failed.push(row.id);
      }
    }
    return summary;
  }

  return {
    listSubfolders,
    getSubfolder,
    initializeEmployeeFolders,
    ensureEmployeeFolder,
    prepareEmployeeStorage,
    backfillAllEmployees,
    relocateLegacyDocuments,
  };
}

function createError(message, status = 400, code) {
  const error = new Error(message);
  error.status = status;
  if (code) error.code = code;
  return error;
}

module.exports = { createEmployeeDocumentFolderService };
