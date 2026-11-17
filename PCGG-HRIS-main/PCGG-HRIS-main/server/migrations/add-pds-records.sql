CREATE TABLE IF NOT EXISTS pds_records (
  id BIGSERIAL PRIMARY KEY,
  data JSONB NOT NULL,
  source_sha256 TEXT NOT NULL UNIQUE,
  source_name TEXT,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  surname TEXT GENERATED ALWAYS AS (data->'personal'->>'surname') STORED,
  first_name TEXT GENERATED ALWAYS AS (data->'personal'->>'first_name') STORED,
  tin_no TEXT GENERATED ALWAYS AS (data->'personal'->>'tin_no') STORED
);

CREATE INDEX IF NOT EXISTS pds_records_data_gin_idx
  ON pds_records USING GIN (data jsonb_path_ops);

CREATE INDEX IF NOT EXISTS pds_records_name_idx
  ON pds_records (surname, first_name);
