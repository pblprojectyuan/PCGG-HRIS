-- ============================================================
-- License Types & Issuing Authorities lookup tables
--
-- Replaces the free-text License Type / Issuing Authority inputs
-- on the License Renewals page with database-driven dropdowns
-- that HR can manage.
--
-- Run: node server/run-migration.js add-license-lookups.sql
-- ============================================================

CREATE TABLE IF NOT EXISTS license_types (
  id          SERIAL PRIMARY KEY,
  name        VARCHAR(120) NOT NULL UNIQUE,
  description TEXT,
  sort_order  INTEGER      NOT NULL DEFAULT 0,
  is_active   BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS issuing_authorities (
  id           SERIAL PRIMARY KEY,
  name         VARCHAR(160) NOT NULL UNIQUE,
  abbreviation VARCHAR(40),
  description  TEXT,
  sort_order   INTEGER      NOT NULL DEFAULT 0,
  is_active    BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Common professional licences held by Philippine government personnel.
INSERT INTO license_types (name, description, sort_order) VALUES
  ('Attorney (Bar)',                 'Member of the Philippine Bar.',                          10),
  ('Certified Public Accountant',    'PRC-licensed accountant.',                               20),
  ('Professional Engineer',          'PRC-licensed engineer (civil, electrical, mechanical).', 30),
  ('Licensed Architect',             'PRC-licensed architect.',                                40),
  ('Registered Nurse',               'PRC-licensed nurse.',                                    50),
  ('Physician',                      'PRC-licensed medical doctor.',                           60),
  ('Licensed Professional Teacher',  'PRC-licensed teacher.',                                  70),
  ('Registered Criminologist',       'PRC-licensed criminologist.',                            80),
  ('Licensed Social Worker',         'PRC-licensed social worker.',                            90),
  ('Real Estate Broker',             'PRC-licensed real estate broker.',                      100),
  ('Driver''s License',              'LTO-issued driver''s licence.',                         110),
  ('Security License',               'PNP-SOSIA security personnel licence.',                 120),
  ('Other',                          'Any licence not listed above.',                         999)
ON CONFLICT (name) DO NOTHING;

INSERT INTO issuing_authorities (name, abbreviation, sort_order) VALUES
  ('Professional Regulation Commission',              'PRC',        10),
  ('Supreme Court of the Philippines',                'SC',         20),
  ('Integrated Bar of the Philippines',               'IBP',        30),
  ('Land Transportation Office',                      'LTO',        40),
  ('Civil Service Commission',                        'CSC',        50),
  ('Philippine National Police',                      'PNP',        60),
  ('Department of Health',                            'DOH',        70),
  ('Maritime Industry Authority',                     'MARINA',     80),
  ('Civil Aviation Authority of the Philippines',     'CAAP',       90),
  ('Bureau of Internal Revenue',                      'BIR',       100),
  ('Other',                                            NULL,       999)
ON CONFLICT (name) DO NOTHING;

-- Preserve any licence types / authorities already captured as free text so
-- existing records keep a valid dropdown option after the switch.
INSERT INTO license_types (name, description, sort_order)
SELECT DISTINCT TRIM(license_type), 'Imported from existing records.', 500
FROM employee_licenses
WHERE license_type IS NOT NULL AND TRIM(license_type) <> ''
ON CONFLICT (name) DO NOTHING;

INSERT INTO issuing_authorities (name, description, sort_order)
SELECT DISTINCT TRIM(issuing_authority), 'Imported from existing records.', 500
FROM employee_licenses
WHERE issuing_authority IS NOT NULL AND TRIM(issuing_authority) <> ''
ON CONFLICT (name) DO NOTHING;
