ALTER TABLE pds_records
    ADD COLUMN IF NOT EXISTS source_xlsx BYTEA;