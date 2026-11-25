/**
 * Employee document folders: backfill + legacy file relocation.
 *
 * 1. Gives every existing employee the standard subfolder rows and private
 *    storage directories (new employees get them automatically).
 * 2. Moves legacy flat uploads (server/uploads/documents/<file>) into
 *    employees/<emp_id>/subfolder-1/ and updates their rows.
 *
 * Non-destructive and idempotent: it never deletes records or files. A legacy
 * document whose file is missing from disk is reported and left untouched.
 * Safe to run on any database. Apply the schema first:
 *   node server/run-migration.js add-employee-document-folders.sql
 *
 * Run: node server/migrate-employee-documents.js
 */
const { createDocumentTools } = require('./utils/document-tools');

async function main() {
  const { pool, folderService } = createDocumentTools();
  try {
    const schema = await pool.query("SELECT to_regclass('public.document_subfolders') AS table_name");
    if (!schema.rows[0].table_name) {
      console.error('document_subfolders does not exist. Run: node server/run-migration.js add-employee-document-folders.sql');
      process.exitCode = 1;
      return;
    }

    const folders = await folderService.backfillAllEmployees();
    console.log('Folders:', JSON.stringify(folders));

    const files = await folderService.relocateLegacyDocuments();
    console.log('Legacy files:', JSON.stringify(files));
    if (files.missing.length) {
      console.log('Document ids whose file is missing from storage (rows kept, re-run after restoring the files):', files.missing.join(', '));
    }
    if (files.failed.length || folders.skipped_employee_ids.length) process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

main().catch(err => {
  console.error('Migration failed:', err.message);
  process.exit(1);
});
