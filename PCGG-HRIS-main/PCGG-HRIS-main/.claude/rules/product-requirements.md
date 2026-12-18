---
description: Roles, official forms and end-user definition of done (PRODUCT.md)
---
# Product requirements summary

Full text: docs/product/PRODUCT.md. Status markers there ([exists] / [partial] / [not built] / [to confirm]) are authoritative; don't claim a [to confirm] item is agreed.

## Roles
- **Regular Employee:** own PDS (not name/birth/sex), attendance and DTR, WFH clock, O.B. slips, overtime, shift changes, DTR corrections, leave on CS Form 6, internal reports, training view, announcements, password/MFA. SALN is retired and hidden (records preserved).
- **Department Supervisor:** own department's employees, approve overtime/O.B./shift changes for own staff, read-only leave view, reports.
- **HR Administrator:** onboarding, PDS identity fields, org structure/plantilla/salary grades, shifts/holidays, leave credit certification and approval (not own leave), DTR corrections (not own or Payroll's), documents/licenses/cases/trainings, announcements, audit trail, CrossChex monitoring.
- **Payroll Officer:** generate/adjust/finalise payroll, payslips, deductions/earnings/tax distributions.
- **Finance / Auditor:** read-only payroll and traceability.
- **Super Administrator:** roles/accounts/passwords, DTR corrections for HR and Payroll, system health, NAP disposal (not built).
- Applicant is a planned non-staff role, not built.

## Official forms (must match the current official template exactly)
CS Form 212 (PDS, Rev. 2025), CS Form 48 (DTR, two halves, signature blocks), CS Form 6 (Leave, Rev. 2020, A4 2 pages), Payslip, O.B. slip (OB-GOS), NAP Form 3 (not built). Prints work in Chrome/Edge at 100% with no browser header/footer, show N/A where required, HTML-escaped, names from HRIS records.

## Targets (proposed)
Page load ≤ 2 s, lists ≤ 1 s, save ≤ 1 s, payroll generation ≤ 60 s with progress, CrossChex punch visible ≤ 15 min, availability ≥ 99.5% in office hours, RPO ≤ 15 min, RTO ≤ 4 h. Render free tier cannot meet these.

## End-user definition of done (PRODUCT.md §5)
1. Covers the role tasks it touches, for every role. 2. Meets §2 usability/accessibility. 3. Printables pass a side-by-side check against the official form. 4. A person from the owning office tried it with dummy data and accepted it (record who/when in the PR). 5. `src/data/guideContent.json` explains the new or changed workflow.
