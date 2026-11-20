/**
 * Shared bootstrap for the employee-document maintenance scripts
 * (migrate-employee-documents.js, seed-employee-documents.js).
 *
 * Builds their own pg Pool so importing db.js (which runs startup migrations)
 * is not required. Contains no SQL of its own.
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });
const { Pool } = require('pg');
const { createDocumentStorage } = require('../modules/compliance-records/document-storage');
const { createEmployeeDocumentFolderService } = require('../modules/compliance-records/employee-document-folder-service');
const { createDocumentService } = require('../modules/compliance-records/document-service');

function createDocumentTools() {
  const connectionString = process.env.DATABASE_URL;
  const useSSL = process.env.DATABASE_SSL === 'true' || /[?&]sslmode=require/i.test(connectionString || '');
  const pool = new Pool({
    connectionString,
    ssl: useSSL ? { rejectUnauthorized: process.env.DATABASE_SSL_INSECURE !== 'true' } : false,
    max: 2,
  });
  const storage = createDocumentStorage({ rootDir: path.join(__dirname, '..', 'uploads', 'documents') });
  const folderService = createEmployeeDocumentFolderService({ pool, storage });
  const documentService = createDocumentService({ pool, folderService, storage });
  return { pool, storage, folderService, documentService };
}

// Seed data is for dummy databases only (AGENTS.md §6).
function assertDevDatabase() {
  let host = '';
  try {
    host = new URL(process.env.DATABASE_URL || '').hostname;
  } catch {
    host = '';
  }
  const allowed = ['localhost', '127.0.0.1', '::1', '[::1]']
    .concat((process.env.DEV_DATABASE_HOSTS || '').split(',').map(entry => entry.trim()).filter(Boolean));
  if (!allowed.includes(host)) {
    console.error('Refusing to seed: DATABASE_URL does not point at localhost or a host in DEV_DATABASE_HOSTS.');
    process.exit(1);
  }
}

module.exports = { createDocumentTools, assertDevDatabase };
