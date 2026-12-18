# .claude folder

- `../CLAUDE.md` – always-loaded summary: precedence, non-negotiables, commands, definition of done
- `rules/` – topic rules distilled from docs/setup/AGENTS.md and docs/product/PRODUCT.md (some scoped by `paths`)
- `agents/` – code-reviewer, security-reviewer, migration-writer
- `commands/` – /test, /conformance, /new-migration, /new-endpoint, /review
- `skills/hris-conventions/` – feature workflow
- `skills/` (third party): `ui-ux-pro-max`, `taste-copywriting`, `tdd`, `diagnosing-bugs`, `grilling`, `handoff`, `writing-for-agents` – advice only, below this project's rules; sources, versions and exclusions in `THIRD-PARTY-SKILLS.md`, licences in `third-party-licenses/`, precedence in `rules/third-party-skills.md`
- `settings.json` – permissions (denies `.env*`, real-data backup, seed/reset scripts)

Source of truth stays in `docs/`; if a rule here disagrees with AGENTS.md, AGENTS.md wins. Update these files when the spec changes.
