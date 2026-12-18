# Third-party skills

Installed into `.claude/skills/` on 2026-12-19 from three public repositories (all MIT; licences in `third-party-licenses/`). They were reviewed before installing: no network calls, no key or `.env` access, no hooks, and no instructions that override the user. How they are used is governed by `rules/third-party-skills.md`.

| Skill (folder) | Source | Commit | Why it is here |
|---|---|---|---|
| `ui-ux-pro-max` | https://github.com/nextlevelbuilder/ui-ux-pro-max-skill (`.claude/skills/ui-ux-pro-max`) | `babcba7` (2026-12-18) | Design intelligence: accessibility, touch targets, forms, tables, charts, plus a local search over styles, palettes and UX guidelines. Its own checks (contrast 4.5:1, keyboard, visible labels) match `PRODUCT.md` §2. Included: `SKILL.md`, `data/`, `references/`, `scripts/*.py`. Left out: its test suite. |
| `taste-copywriting` | https://github.com/Leonxlnx/taste-skill (`skills/taste-copywriting`) | `bada7b7` (2026-12-17) | Plain-language interface copy and error messages. It works independently of the rest of that kit. |
| `tdd` | https://github.com/mattpocock/skills (`skills/engineering/tdd`) | `349eb10` (2026-12-18) | Test-first discipline and what makes a test worth keeping. |
| `diagnosing-bugs` | same (`skills/engineering/diagnosing-bugs`) | `349eb10` | A loop for hard bugs and regressions. Includes one shell template (`scripts/hitl-loop.template.sh`). |
| `grilling` | same (`skills/productivity/grilling`) | `349eb10` | Stress-tests a plan by interviewing the user. |
| `handoff` | same (`skills/productivity/handoff`) | `349eb10` | Summarises a session for a fresh agent. User-invoked only. |
| `writing-for-agents` | same (`skills/productivity/writing-for-agents`) | `349eb10` | How to write skills and agent documents well. |

## Not installed, and why
- **`taste-skill` (the design kit, 123 MB).** Built for marketing sites, landing pages and portfolios. It registers a Stop hook that runs a Node script and drives a browser, and its instructions (for example "at least eight sections") do not fit an internal HR system with official forms. Its standalone copywriting skill is installed instead.
- **`ui-ux-pro-max-skill`: `ui-styling`, `design`, `brand`, `banner-design`, `slides`, `design-system`.** `ui-styling` is a Tailwind/shadcn guide, which this project does not use. `design` includes logo, icon and corporate-identity generators that read image-API keys from `.env` files. The rest is branding and slide material.
- **`mattpocock/skills`: the planning and tracker workflow** (`setup-matt-pocock-skills`, `to-spec`, `to-tickets`, `implement`, `triage`, `wayfinder`, `domain-modeling`, ...). They depend on a setup step that writes into `AGENTS.md`, which here is a byte-identical spec file. `code-review` is also skipped because Claude Code already has a built-in `code-review`.

## To get the rest, or to update
These repositories also ship as Claude Code plugins. Run these yourself inside Claude Code (they are user commands):
- `/plugin marketplace add nextlevelbuilder/ui-ux-pro-max-skill`
- `/plugin marketplace add Leonxlnx/taste-skill`
- `/plugin marketplace add mattpocock/skills`

To update an installed copy, re-fetch the repository, compare, review the changes the same way, and update the commit above.

## Plugin: Elephant-Goldfish Model (`egm`)
Added 2026-12-19. Source: https://github.com/google/elephant-goldfish-model (Apache-2.0, "not an officially supported Google product"), reviewed at commit `fcbf336` (plugin version 0.2.0). Unlike the skills above it is **not copied into this repository**: its skills read shared files through `${CLAUDE_PLUGIN_ROOT}` (`resources/`, `agents/`, `docs/`), so a partial copy would break. `.claude/settings.json` instead declares the marketplace (`extraKnownMarketplaces`) and enables `egm@egm`; Claude Code asks each user to trust the folder and install it. To install by hand: `claude plugin marketplace add google/elephant-goldfish-model`, then `claude plugin install egm@egm --scope project`.

Review result: no hooks, no scripts run by the plugin skills, no `.env` or key access, no network calls (its only external link, `egm.dev/install`, is marked human-only). It spawns fresh-context subagents (the "goldfish" reviewers) and writes briefs, drafts and reports into the working directory.

Use: `/egm:egm-brainstorm`, `/egm:egm-draft`, `/egm:egm-review`, `/egm:egm-drift-report` for design documents and specs, never as a replacement for `scripts/check-conformance.sh`, code review or tests. Like every third-party skill it ranks below `AGENTS.md`, `PRODUCT.md`, `openapi.yaml` and `rules/`. Its drafts must go under `docs/` only when the project owner wants them there, and must not edit the byte-identical spec files; a line `EGM artifact directory: <path>` in `CLAUDE.md` can redirect its output. Requires Claude Code 2.1.271 or later for verified Goldfish isolation.
