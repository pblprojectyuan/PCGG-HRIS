# Revised 2026 PDS XLSX Import

The HR-only API imports the official CS Form 212 Revised 2026 workbook and stores the parsed document in PostgreSQL `pds_records.data` (JSONB) together with the original XLSX bytes in the private `source_xlsx` column. Imports are idempotent by SHA-256 of the uploaded file: uploading the same file again updates that row and preserves its `id`.

TIN extraction removes non-digits and accepts 9–12 digits. Mobile extraction
removes separators and accepts exactly 11 digits beginning with `09`; employee
PDS storage normalizes that value to `+63` format. Education units extraction
reads the numeric value from text such as `24 units earned`.

## API

- `POST /api/pds-records/import?dry_run=true` with multipart field `file`: validate and return extracted JSON without database writes.
- `POST /api/pds-records/import` with multipart field `file`: parse and upsert the compact document; returns the record ID, digest, source name, and import timestamp.
- `GET /api/pds-records/{id}/source.xlsx`: download the retained original XLSX. HR can download any record; employees can download their own linked record.
- `GET /api/pds-records/{id}`: retrieve the stored JSON document and metadata.

Import endpoints require an authenticated HR Administrator or Super Administrator. Record reads and PDF exports are restricted to HR or the employee who owns the linked record. Uploads must have a `.xlsx` extension and be at most 2 MiB. The parser reads cached cell values only, does not execute macros, and validates the expected sheets/title. Source workbooks are stored as private bytea and are never served statically.

The Employees bulk workflow first previews files. HR can review and edit all PDS fields and the employee's assignment details before creation. Those reviewed PDS fields are saved to the employee record; the original uploaded XLSX is retained unchanged as the source workbook. When HR confirms a file, the compact PDS is upserted here and the employee is provisioned through the existing employee workflow. A failed employee creation can be retried; the PDS upsert remains idempotent.

When employee provisioning succeeds, `pds_records.emp_id` is set in the same
employee-creation transaction. The employee's Documents tab lists the linked
PDS record. **Download PDS XLSX** downloads the original filed workbook
byte-for-byte; it does not convert or reconstruct the form. Records imported
before source-workbook retention was added have no XLSX bytes and must be
re-imported before download is available. The uploaded workbook is retained
privately with its parsed record and is not copied into the general
`employee_documents` file store.

## DDL

Startup migration `server/migrations/add-pds-records.sql` creates the table and indexes:

```sql
CREATE TABLE pds_records (
  id BIGSERIAL PRIMARY KEY,
  emp_id VARCHAR(20) REFERENCES employees(emp_id),
  data JSONB NOT NULL,
  source_sha256 TEXT NOT NULL UNIQUE,
  source_name TEXT,
  source_xlsx BYTEA,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  surname TEXT GENERATED ALWAYS AS (data->'personal'->>'surname') STORED,
  first_name TEXT GENERATED ALWAYS AS (data->'personal'->>'first_name') STORED,
  tin_no TEXT GENERATED ALWAYS AS (data->'personal'->>'tin_no') STORED
);

CREATE INDEX pds_records_data_gin_idx ON pds_records USING GIN (data jsonb_path_ops);
CREATE INDEX pds_records_name_idx ON pds_records (surname, first_name);
CREATE INDEX pds_records_employee_idx ON pds_records (emp_id, imported_at DESC) WHERE emp_id IS NOT NULL;
CREATE INDEX pds_records_employee_idx ON pds_records (emp_id, imported_at DESC) WHERE emp_id IS NOT NULL;
```

PostgreSQL manages JSONB storage. No application-level compression is applied.

## Example Queries

Search by name using generated columns:

```sql
SELECT id, surname, first_name, imported_at
FROM pds_records
WHERE surname ILIKE 'dela%' AND first_name ILIKE 'ana%'
ORDER BY surname, first_name;
```

Find a record by TIN using JSONB containment (bind a parameter in application code):

```sql
SELECT id, data
FROM pds_records
WHERE data @> jsonb_build_object('personal', jsonb_build_object('tin_no', $1));
```

Expand work experience into one result row per entry:

```sql
SELECT p.id, p.surname, p.first_name,
       work->>'position' AS position,
       work->>'employer' AS employer,
       work->>'from' AS started_on,
       work->>'to' AS ended_on,
       (work->>'current')::boolean AS is_current
FROM pds_records AS p
CROSS JOIN LATERAL jsonb_array_elements(COALESCE(p.data->'work_experience', '[]'::jsonb)) AS work;
```

## Template Mapping Maintenance

All worksheet names and cell/range mappings are centralized in `server/modules/core-hr/pds-xlsx-parser.js` (`PDS_2026_MAPPING`). The parser intentionally depends on the fixed cell positions and sheet layout of this Revised 2026 template. If the Civil Service Commission changes the form, update that mapping and the filled/blank workbook tests together; do not silently reuse these coordinates for another revision.

Question answers are stored as booleans in `data.questions` (`true` = Yes,
`false` = No, unanswered values are pruned). Affirmative free text and the
Q35B filed-date/status fields are stored in the matching
`data.question_details.<question-key>` object.

During Employee Management import, the generated `pds_record_id` is attached to
the new employee in the same PostgreSQL transaction as employee provisioning.
The employee Documents tab lists the linked structured PDS record and links to
the profile's PDS section. The workbook remains transient and is not copied into
the disk-backed `employee_documents` file store.

Dry-run example (PowerShell):

```powershell
curl.exe -H "Authorization: Bearer <HR_TOKEN>" -F "file=@filled-pds.xlsx" "http://localhost:3001/api/pds-records/import?dry_run=true"
```
