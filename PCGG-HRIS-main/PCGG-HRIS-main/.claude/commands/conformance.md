---
description: Run the AGENTS.md conformance checks and explain any failures
argument-hint: [base-commit]
---

Run `scripts/check-conformance.sh $ARGUMENTS` from the project root in Git Bash. For each FAIL, explain which rule it enforces (see `.claude/rules/verification.md`), list the offending lines, and propose a fix that follows AGENTS.md. Do not edit the spec files to make a check pass.
