/**
 * Apply MFA + email verification schema.
 * Run: node server/apply-mfa-migration.js
 */
const pool = require('./db');
const fs = require('fs');
const path = require('path');

async function main() {
  const sql = fs.readFileSync(
    path.join(__dirname, 'migrations', 'add-mfa-email-verification.sql'),
    'utf-8'
  );
  await pool.query(sql);
  console.log('MFA / email verification migration applied.');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
