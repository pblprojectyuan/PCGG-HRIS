---
description: Frontend conventions and usability/accessibility standards (AGENTS.md §8, PRODUCT.md §2)
paths:
  - "src/**"
---
# Frontend

## Conventions
- Functional components + hooks, plain CSS (`src/index.css` tokens, per-component `.css`). No CSS-in-JS, UI framework or state library; use `AuthContext` / `DataContext` and local state.
- Routes in `src/App.jsx` wrapped in `ProtectedRoute` or `HROnlyRoute`; Sidebar entry guarded by the matching `AuthContext` predicate. These mirror, never replace, server checks.
- Reuse `components/Pagination.jsx`, `EmployeeSelect.jsx`, `AppModals.jsx`, `Icons.jsx`.
- Pure logic (payroll, attendance, validation maths) in `src/modules/<context>/`, not components. Money via `src/modules/compensation/*` and `payroll-display-functions.js`. Dates are strings; use `formatDate`.
- `src/` never imports `pg` or references `DATABASE_URL`. HTTP only via `src/utils/api.js`. Known legacy direct `fetch` users (PasswordReset, BiometricImport, DTRCorrection, AnnouncementBoard, DocumentRepository): fix when touched, never copy.
- Printing: HTML from `src/utils/printTemplates.js` with `esc()`, opened same-origin, no inline `<script>`.
- Update `src/data/guideContent.json` (validated by `src/utils/guideValidation.js`) when a page workflow changes.

## Usability (PRODUCT.md §2: a page failing any of these is not done)
- Plain English in PCGG vocabulary (DTR, O.B. slip, plantilla, step increment). Error messages say what happened and what to do next; never raw server text or "Request failed". Validate next to the field; never clear user input on error; confirm successful saves.
- Irreversible/high-impact actions (finalise payroll, archive employee, unseat plantilla, approve/reject, rebuild attendance) need a confirmation dialog naming the record. Say "Archive", not "Delete". Hide menu items and buttons the role can't use.
- Every list/dashboard has loading, explanatory empty, and error-with-retry states. Long operations show progress and don't freeze the page.
- Accessibility target WCAG 2.2 AA: keyboard only, visible focus, dialogs trap/return focus, contrast 4.5:1 (3:1 large/icons), status never by colour alone, visible labels, accessible names on icon buttons, usable at 200% zoom, tables with header cells, announced loading/status updates.
- Desktop first for HR/Payroll/Finance (Chrome/Edge, 1366×768+); self-service pages usable at 360 px.
