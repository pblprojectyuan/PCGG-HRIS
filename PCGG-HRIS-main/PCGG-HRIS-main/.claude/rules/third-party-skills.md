---
description: How third-party skills in .claude/skills relate to this project's own rules
---
# Third-party skills

`ui-ux-pro-max`, `taste-copywriting`, `tdd`, `diagnosing-bugs`, `grilling`, `handoff` and `writing-for-agents` come from public MIT-licensed repositories (sources, versions and what was left out: `.claude/THIRD-PARTY-SKILLS.md`). They are **advice**, written for general projects. They never override this project.

## Precedence
1. `docs/setup/AGENTS.md`, `docs/product/PRODUCT.md`, `docs/api/openapi.yaml` and `CLAUDE.md`
2. The topic rules in `.claude/rules/`
3. Third-party skills

When a skill disagrees with 1 or 2, follow 1 or 2 and say which skill suggestion you set aside. Never edit the spec files, or restyle them, to match a skill.

## Where they usually clash here
- **UI (`ui-ux-pro-max`).** Use it for accessibility, usability and interaction judgement. Ignore its stack advice: this app uses plain CSS with the tokens in `src/index.css`, no UI framework (no Tailwind, shadcn, GSAP), no external fonts or CDN assets (the CSP forbids them), and no new dependency without approval. Reuse existing components. Official printed forms (CS Form 6, 48, 212, payslip) match the official template exactly; do not "improve" their design.
- **Copy (`taste-copywriting`).** Plain English in PCGG vocabulary, and error messages that say what happened and what to do next (`PRODUCT.md` §2). Skip its German-language and marketing-page advice.
- **Tests and debugging (`tdd`, `diagnosing-bugs`).** Backend tests are Jest and co-located (`*.test.js`, fake `pool`); frontend tests are Vitest. Reproduce only against the dummy database. Never connect to a production database, never use real employee data, redact secrets (`docs/setup/AGENTS.md` §6, §12). `diagnosing-bugs/scripts/hitl-loop.template.sh` is a template: read it before running anything derived from it.
- **Planning and notes (`grilling`, `handoff`).** A handoff must not contain secrets or real employee data (RA 10173). It is written outside the repository, as the skill says.
- **Writing skills (`writing-for-agents`).** Applies to new files under `.claude/`; `CLAUDE.md` is ours to edit, but `AGENTS.md` is a byte-identical spec file and must not be changed this way.

## Running their scripts
Only `ui-ux-pro-max/scripts/*.py` ships code. It is local and read-only (no network, no keys). Run it from that skill's folder with `python -I scripts/search.py "<query>" --domain <domain>`. Do not use `--persist` (it writes design files into the project) unless the user asks, and never into `docs/`.

## Adding or updating third-party skills
Review the files first (scripts, hooks in the `SKILL.md` header, network calls, `.env` access), keep the upstream licence in `.claude/third-party-licenses/`, and record source, commit and exclusions in `.claude/THIRD-PARTY-SKILLS.md`. A skill whose frontmatter registers hooks needs the user's explicit approval.
