---
description: Quality/security/accessibility review modes and report format (AGENTS.md §13)
---
# Review standards

Baselines (apply even if the prompt doesn't mention them): ISO/IEC 25010:2023 quality; OWASP ASVS 5.0.0 L1, L2 for authentication and personal information; WCAG 2.2 AA; ISO 9241-11/-110/-210 usability. Prefer the safer, more accessible option; if a request conflicts, explain the risk and propose the alternative. Cite a standard clause only when certain; never invent clause numbers or claim certification.

Modes: Quality, Security (review authorised code/config only; no attacks on live systems), Accessibility (keyboard/screen-reader/zoom/reflow need manual testing), Usability (state assumed users/tasks/context), Architecture/Database (use project rules in §§2–3, 6; no generic repository layer), Full (merge, no duplicates).

Report format:
```
# Review: <scope>
Standards and targets: <...>
## Summary
## Findings
| # | Standard / area | Severity | Location | Issue | Recommended fix |
## What looks good
## Needs manual verification
## Suggested next steps
```
Severity: Critical, High, Medium, Low, Info. Base findings on evidence reviewed; state what could not be verified.
