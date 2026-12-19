require('./utils/dev-only-guard').assertDevOnly(module, __filename); // dev-only: refuses production/non-local DBs
/**
 * Seed Script: sample employee documents (DEV ONLY, synthetic files).
 *
 * Adds a few clearly labelled "Sample ..." documents to the first three
 * employees through the real upload path (validation, private storage,
 * access log and audit trail), spread across the subfolders. Subfolder 4 is
 * left empty so the empty state can be seen.
 *
 * Insert-only and idempotent: it never deletes anything and skips samples that
 * already exist. Refuses to run unless DATABASE_URL is localhost (or a host in
 * DEV_DATABASE_HOSTS). Never run against a database holding real employees.
 *
 * Run (after the migration): node server/seed-employee-documents.js
 */
const fs = require('fs');
const path = require('path');
const { randomBytes } = require('crypto');
const { createDocumentTools, assertDevDatabase } = require('./utils/document-tools');

function samplePdf(label) {
  const content = `BT /F1 14 Tf 20 70 Td (${label} - synthetic sample, not a real record) Tj ET`;
  return Buffer.from(
    '%PDF-1.4\n' +
    '1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n' +
    '2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n' +
    '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 360 144]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n' +
    `4 0 obj<</Length ${content.length}>>stream\n${content}\nendstream endobj\n` +
    '5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\n' +
    'trailer<</Root 1 0 R>>\n%%EOF\n'
  );
}

const SAMPLE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

const SAMPLES = [
  { slot: 1, type: 'CONTRACT', title: 'Sample Appointment Paper', file: 'sample-appointment-paper.pdf', bytes: () => samplePdf('Appointment Paper') },
  { slot: 1, type: 'MEDICAL', title: 'Sample Medical Certificate', file: 'sample-medical-certificate.pdf', bytes: () => samplePdf('Medical Certificate') },
  { slot: 2, type: 'TRAINING', title: 'Sample Training Certificate', file: 'sample-training-certificate.pdf', bytes: () => samplePdf('Training Certificate') },
  { slot: 2, type: 'OTHER', title: 'Sample ID Photo', file: 'sample-id-photo.png', bytes: () => SAMPLE_PNG },
  { slot: 3, type: 'EVALUATION', title: 'Sample Performance Evaluation', file: 'sample-performance-evaluation.pdf', bytes: () => samplePdf('Performance Evaluation') },
];

async function main() {
  assertDevDatabase();
  const { pool, storage, folderService, documentService } = createDocumentTools();
  try {
    const schema = await pool.query("SELECT to_regclass('public.document_subfolders') AS table_name");
    if (!schema.rows[0].table_name) {
      console.error('document_subfolders does not exist. Run: node server/run-migration.js add-employee-document-folders.sql');
      process.exitCode = 1;
      return;
    }

    const uploader = (await pool.query(
      `SELECT u.emp_id, u.role FROM users u
       WHERE u.role IN ('HR Administrator', 'Super Administrator')
       ORDER BY (u.role = 'HR Administrator') DESC, u.emp_id LIMIT 1`
    )).rows[0];
    if (!uploader) {
      console.error('No HR Administrator or Super Administrator user found to attribute the uploads to.');
      process.exitCode = 1;
      return;
    }

    const employees = (await pool.query('SELECT emp_id FROM employees ORDER BY emp_id LIMIT 3')).rows;
    await folderService.backfillAllEmployees();
    await fs.promises.mkdir(storage.incomingDir(), { recursive: true });

    let created = 0;
    let skipped = 0;
    for (const { emp_id: empId } of employees) {
      for (const sample of SAMPLES) {
        const existing = await pool.query(
          `SELECT 1 FROM employee_documents
           WHERE emp_id = $1 AND subfolder_slot = $2 AND title = $3 AND archived_at IS NULL`,
          [empId, sample.slot, sample.title]
        );
        if (existing.rows.length) {
          skipped += 1;
          continue;
        }
        const bytes = sample.bytes();
        const tempPath = path.join(storage.incomingDir(), randomBytes(16).toString('hex'));
        await fs.promises.writeFile(tempPath, bytes);
        await documentService.uploadDocument(
          { emp_id: uploader.emp_id, role: uploader.role },
          { emp_id: empId, subfolder: String(sample.slot), document_type: sample.type, title: sample.title, description: 'Synthetic sample data' },
          { originalname: sample.file, path: tempPath, size: bytes.length },
          '127.0.0.1'
        );
        created += 1;
      }
    }
    console.log(`Sample documents: ${created} created, ${skipped} already present, for ${employees.length} employees.`);
  } finally {
    await pool.end();
  }
}

main().catch(err => {
  console.error('Seed failed:', err.message);
  process.exit(1);
});
