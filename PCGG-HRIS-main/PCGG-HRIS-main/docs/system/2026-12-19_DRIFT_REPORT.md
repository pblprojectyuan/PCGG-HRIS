# Drift report: document folders, 2026-12-19

Produced with the EGM `egm-drift-report` procedure (`google/elephant-goldfish-model`, commit `fcbf336`), run inline by the main agent over the two design documents that describe the document repository. Report only: no code or design document was edited. A human approves each proposed action.

Scope: `docs/system/CURRENT-STATE.md`, `docs/system/SYSTEM-DOCUMENTATION.md`. `docs/api/openapi.yaml` was updated together with the code and shows no drift.

## docs/system/SYSTEM-DOCUMENTATION.md

*   **[High] Unexplained deviation**: Section 7.7 says "The four folders are Civil Service Eligibility, Work Experience, L&D, Voluntary Work". Every employee now has nine folders.
    *   Design: `SYSTEM-DOCUMENTATION.md:691-712`, "The four folders are ..." and step 3 "Choose the saved PDS entry the file supports".
    *   Code: `server/migrations/add-document-folders-education-ids-archives.sql` adds slots 5-9; `server/modules/compliance-records/pds-proof-rules.js` (`PDS_PROOF_SLOTS = [1..6]`).
    *   Priority: a reader trusting the guide would not know folders 5-9 exist, or that slots 7 and 8 refuse uploads.
    *   Proposed action: Design correction

*   **[Medium] Unexplained deviation**: Step 3 of 7.7 says every upload chooses a saved PDS entry. Uploads into the Archive folder (9) need no PDS entry, and folders 7 and 8 take no manual uploads.
    *   Design: `SYSTEM-DOCUMENTATION.md:697-698`.
    *   Code: `src/pages/documents/DocumentModals.jsx` (`entryRequired`), `server/modules/compliance-records/document-service.js` (`uploadDocument` rejects slots 7 and 8).
    *   Priority: the instruction is wrong for three of the nine folders.
    *   Proposed action: Design correction

*   **[Low] Missing implementation (documentation only)**: FR-13 does not mention the read-only Leave and Overtime folders or the new download route `GET /api/documents/archive/{source}/{request_id}/{file_id}/download`.
    *   Design: `SYSTEM-DOCUMENTATION.md:171`.
    *   Code: `server/routes/documents.js` (archive route), `server/modules/compliance-records/archived-source-documents.js`.
    *   Priority: wording only; the requirement itself still holds.
    *   Proposed action: Design correction

## docs/system/CURRENT-STATE.md

*   **[High] Unexplained deviation**: the "Employee document folders" section says the PDS migration names slots 1-4 and that "the four PDS sections" share the Complete/Incomplete status. Slots 5 and 6 now share it as well, so six folders carry PDS proof status.
    *   Design: `CURRENT-STATE.md:608-611` and `CURRENT-STATE.md:632-634`.
    *   Code: `pds-proof-rules.js` (`proofEntries` for `education` and government IDs), `server/modules/compliance-records/pds-proof-rules.test.js`.
    *   Priority: the document is the checkout's source of truth for what exists.
    *   Proposed action: Design correction

*   **[Medium] Intentional deviation (no entry in the design yet)**: the PDS compliance deadline and the Workforce Updates proof table still cover only slots 1-4, while proof status now covers 1-6. The code records the choice only as an implicit hard-coded `IN (1, 2, 3, 4)`.
    *   Design: `CURRENT-STATE.md:291` "all four repository sections".
    *   Code: `server/modules/compliance-records/pds-compliance-service.js:37,43` (`slot IN (1, 2, 3, 4)`).
    *   Record: none in code comments or commits; the choice is in this session's hand-off only (kept to avoid flipping existing employees to overdue).
    *   Priority: HR could read "Complete" on a folder that does not affect the deadline and assume otherwise.
    *   Proposed action: Accept deviation (a maintainer records the reason in `CURRENT-STATE.md`; extend the deadline to slots 5-6 only if HR agrees)

*   **[Low] Missing implementation (documentation only)**: no entry describes slots 7-9, their read-only behaviour, the archive download route, or the audit action `ARCHIVED_DOCUMENT_DOWNLOADED`.
    *   Design: `CURRENT-STATE.md` (no section after "PDS supporting documents (2026-11-09)").
    *   Code: `document-service.js` (`getArchivedDownload`).
    *   Priority: traceability only.
    *   Proposed action: Design correction

## Searches that found no drift
*   Retention: no `router.delete` or `DELETE FROM` in `server/routes/documents.js`, matching the "Archive, not permanent deletion" rule in 7.7.
*   `docs/api/openapi.yaml` and `docs/api/endpoints.md` describe the nine folders, `read_only`, `proof.applicable` and the new route.
