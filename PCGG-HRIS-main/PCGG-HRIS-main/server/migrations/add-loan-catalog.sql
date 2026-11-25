-- Payroll deduction catalog: statutory items, lending-agency loans and dues.
--
-- Extends the existing deduction_types / employee_deductions tables so HR can
-- add, edit and remove deduction items (including loans with a start/end date)
-- from Payroll > Deduction Types instead of changing code.
--
-- Run: node server/run-migration.js add-loan-catalog.sql
-- Safe to run more than once; seed rows are only categorised/valued the first
-- time, so later HR edits are never overwritten.

-- ============================================
-- 1. COLUMNS
-- ============================================
ALTER TABLE deduction_types ADD COLUMN IF NOT EXISTS category VARCHAR(20) NOT NULL DEFAULT 'OTHER';
ALTER TABLE deduction_types ADD COLUMN IF NOT EXISTS lender VARCHAR(80);
ALTER TABLE deduction_types ADD COLUMN IF NOT EXISTS max_amount NUMERIC(14,2);
ALTER TABLE deduction_types ADD COLUMN IF NOT EXISTS max_note VARCHAR(200);
-- PER_PERIOD: amount is taken every payroll run (original behaviour)
-- MONTHLY:    monthly amount, split evenly across the two semi-monthly cut-offs
-- ONE_TIME:   taken once, in the payroll period containing the start date
ALTER TABLE deduction_types ADD COLUMN IF NOT EXISTS frequency VARCHAR(12) NOT NULL DEFAULT 'PER_PERIOD';

ALTER TABLE deduction_types DROP CONSTRAINT IF EXISTS chk_deduction_types_category;
ALTER TABLE deduction_types ADD CONSTRAINT chk_deduction_types_category
  CHECK (category IN ('STATUTORY', 'LOAN', 'DUES', 'OTHER'));

ALTER TABLE deduction_types DROP CONSTRAINT IF EXISTS chk_deduction_types_frequency;
ALTER TABLE deduction_types ADD CONSTRAINT chk_deduction_types_frequency
  CHECK (frequency IN ('PER_PERIOD', 'MONTHLY', 'ONE_TIME'));

-- Loan principal / amount borrowed (compared with the type's maximum in the UI).
ALTER TABLE employee_deductions ADD COLUMN IF NOT EXISTS principal_amount NUMERIC(14,2);

CREATE INDEX IF NOT EXISTS idx_deduction_types_category ON deduction_types(category);

-- ============================================
-- 2. STATUTORY CONTRIBUTIONS (rates read by payroll generation)
-- ============================================
-- GSIS 9% and PhilHealth 2.5% of monthly basic salary; Pag-IBIG fixed P100.
-- Job Order / Contract of Service workers contribute to SSS instead of GSIS.
INSERT INTO deduction_types
  (deduction_code, name, description, calculation_method, rate, fixed_amount, applies_to,
   is_mandatory, category, lender, frequency)
VALUES
  ('GSIS', 'GSIS Life & Retirement',
   '9% of monthly basic salary. Job Order / Contract of Service workers use SSS instead.',
   'PERCENTAGE_BASIC', 9, NULL, 'ALL', TRUE, 'STATUTORY', 'GSIS', 'MONTHLY'),
  ('PHIC', 'PhilHealth',
   '2.5% of monthly basic salary.',
   'PERCENTAGE_BASIC', 2.5, NULL, 'ALL', TRUE, 'STATUTORY', 'PhilHealth', 'MONTHLY'),
  ('HDMF', 'Pag-IBIG',
   'Fixed monthly contribution of P100.',
   'FIXED', NULL, 100, 'ALL', TRUE, 'STATUTORY', 'Pag-IBIG', 'MONTHLY')
ON CONFLICT (deduction_code) DO UPDATE
  SET category = 'STATUTORY',
      is_mandatory = TRUE,
      frequency = 'MONTHLY',
      lender = EXCLUDED.lender,
      calculation_method = EXCLUDED.calculation_method,
      rate = EXCLUDED.rate,
      fixed_amount = EXCLUDED.fixed_amount,
      description = EXCLUDED.description,
      updated_at = NOW()
  WHERE deduction_types.category = 'OTHER';

-- ============================================
-- 3. LOANS (amount per employee; HR sets the start/end dates)
-- ============================================
INSERT INTO deduction_types
  (deduction_code, name, description, calculation_method, applies_to, is_mandatory,
   category, lender, max_amount, max_note, frequency)
VALUES
  -- Ginhawa
  ('GINHAWA_BIKE',    'Ginhawa Bike and E-Mobility Loan', NULL, 'FIXED', 'ALL', FALSE, 'LOAN', 'Ginhawa', 300000, NULL, 'MONTHLY'),
  ('GINHAWA_SOLAR',   'Solar Energy Loan',                NULL, 'FIXED', 'ALL', FALSE, 'LOAN', 'Ginhawa', 500000, NULL, 'MONTHLY'),
  ('GINHAWA_GO',      'Ginhawa Go (Lite)',                NULL, 'FIXED', 'ALL', FALSE, 'LOAN', 'Ginhawa', NULL, 'Depends on net take home pay', 'MONTHLY'),
  ('GINHAWA_EMERG',   'Ginhawa Emergency Loan',           NULL, 'FIXED', 'ALL', FALSE, 'LOAN', 'Ginhawa', 20000, NULL, 'MONTHLY'),
  ('GINHAWA_DIGITAL', 'Digital Ginhawa Loan',             NULL, 'FIXED', 'ALL', FALSE, 'LOAN', 'Ginhawa', 60000, NULL, 'MONTHLY'),
  ('GINHAWA_FLEX',    'Ginhawa Flex',                     NULL, 'FIXED', 'ALL', FALSE, 'LOAN', 'Ginhawa', NULL, NULL, 'MONTHLY'),
  ('POLICY_REG',      'Policy Loan (Regular)',            NULL, 'FIXED', 'ALL', FALSE, 'LOAN', 'Ginhawa', NULL, NULL, 'MONTHLY'),
  ('POLICY_OPT',      'Policy Loan (Optional)',           NULL, 'FIXED', 'ALL', FALSE, 'LOAN', 'Ginhawa', NULL, NULL, 'MONTHLY'),
  ('GINHAWA_MAX',     'Ginhawa Max',                      NULL, 'FIXED', 'ALL', FALSE, 'LOAN', 'Ginhawa', NULL, NULL, 'MONTHLY'),
  -- Pag-IBIG
  ('HDMF_HOUSING',    'Pag-IBIG Housing Loan',            NULL, 'FIXED', 'ALL', FALSE, 'LOAN', 'Pag-IBIG', 10000000, NULL, 'MONTHLY'),
  ('HDMF_MPL',        'Pag-IBIG Multi-Purpose Loan',      NULL, 'FIXED', 'ALL', FALSE, 'LOAN', 'Pag-IBIG', 300000, NULL, 'MONTHLY'),
  ('HDMF_CALAMITY',   'Pag-IBIG Calamity Loan',           NULL, 'FIXED', 'ALL', FALSE, 'LOAN', 'Pag-IBIG', NULL, '90% of your savings', 'MONTHLY'),
  ('HDMF_HOMEIMP',    'Pag-IBIG Home Improvement Loan',   NULL, 'FIXED', 'ALL', FALSE, 'LOAN', 'Pag-IBIG', NULL, '90% of Pag-IBIG Regular Savings', 'MONTHLY'),
  ('HDMF_SAFE',       'Pag-IBIG Special Assistance for Financial Emergencies (SAFE)',
                                                          NULL, 'FIXED', 'ALL', FALSE, 'LOAN', 'Pag-IBIG', 10000, '10,000 or 90% of Pag-IBIG Regular Savings, whichever is lower', 'MONTHLY'),
  -- SSS (Job Order / Contract of Service only)
  ('SSS_SALARY',      'SSS Salary Loan',                  NULL, 'FIXED', 'Contract of Service', FALSE, 'LOAN', 'SSS', NULL, 'Up to 2 months basic salary', 'MONTHLY'),
  ('SSS_CALAMITY',    'SSS Calamity Loan',                NULL, 'FIXED', 'Contract of Service', FALSE, 'LOAN', 'SSS', NULL, NULL, 'MONTHLY')
ON CONFLICT (deduction_code) DO NOTHING;

-- ============================================
-- 4. DUES
-- ============================================
INSERT INTO deduction_types
  (deduction_code, name, description, calculation_method, applies_to, is_mandatory,
   category, lender, frequency)
VALUES
  ('ASSOC_DUES',  'Association Dues',  'Monthly fixed amount.',      'FIXED', 'ALL', FALSE, 'DUES', 'Association', 'MONTHLY'),
  ('MEMBER_DUES', 'Membership Dues',   'One-time fixed amount.',     'FIXED', 'ALL', FALSE, 'DUES', 'Association', 'ONE_TIME'),
  ('MAP_EPF',     'MAP/EPF Dues',      'Employees association loans.', 'FIXED', 'ALL', FALSE, 'DUES', 'MAP/EPF',    'MONTHLY')
ON CONFLICT (deduction_code) DO NOTHING;
