---
description: Scaffold an idempotent migration and register it
argument-hint: <short-description>
---

Create a migration for: $ARGUMENTS. Follow `.claude/rules/database.md`: idempotent SQL in `server/migrations/` with the right name prefix, appended to `STARTUP_MIGRATIONS` in `server/db.js` in dependency order, and verified by running `node server/run-migration.js <file>` twice against a local dummy database only.
