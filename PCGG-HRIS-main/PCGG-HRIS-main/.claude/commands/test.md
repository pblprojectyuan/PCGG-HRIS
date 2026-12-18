---
description: Run the verification suite for the current change and summarise results
---

Determine which areas changed (`git diff --name-only`) and run the matching commands from `.claude/rules/verification.md`: `node --check` on edited backend files, `cd server && npm test`, `npm test`, `npm run build`, and always `scripts/check-conformance.sh`. Summarise pass/fail per command with file:line for failures.
