/**
 * Database Migration: High Priority Features
 * 
 * Adds tables for:
 * 1. Tax Distribution System
 * 2. Dynamic Deductions Module
 * 3. Payroll Grouping (Cost Centers)
 * 4. Document Repository (201 Files)
 * 
 * Run: psql -U postgres -d pcgg_hris -f server/migrations/add-new-features.sql
 */

-- ============================================
-- 1. TAX DISTRIBUTION SYSTEM
-- ============================================

CREATE TABLE IF NOT EXISTS tax_distributions (
    id SERIAL PRIMARY KEY,
    emp_id VARCHAR(20) REFERENCES employees(emp_id) ON DELETE CASCADE,
    tax_year INTEGER NOT NULL,
    bonus_type VARCHAR(50) NOT NULL,
    total_bonus_amount NUMERIC(12,2) NOT NULL,
    taxable_amount NUMERIC(12,2) NOT NULL,
    total_tax_due NUMERIC(12,2) NOT NULL,
    monthly_deduction NUMERIC(12,2) NOT NULL,
    distribution_months INTEGER NOT NULL,
    months_remaining INTEGER NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    status VARCHAR(20) DEFAULT 'Active',
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tax_dist_emp_year ON tax_distributions(emp_id, tax_year);
CREATE INDEX IF NOT EXISTS idx_tax_dist_status ON tax_distributions(status);

CREATE TABLE IF NOT EXISTS tax_distribution_settings (
    id SERIAL PRIMARY KEY,
    bonus_type VARCHAR(50) UNIQUE NOT NULL,
    counts_toward_threshold BOOLEAN DEFAULT TRUE,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Seed default bonus types
INSERT INTO tax_distribution_settings (bonus_type, counts_toward_threshold) VALUES
('13th Month Pay', TRUE),
('14th Month Pay', TRUE),
('Performance Bonus', TRUE),
('Mid-Year Bonus', TRUE),
('Holiday Bonus', FALSE)
ON CONFLICT (bonus_type) DO NOTHING;

-- ============================================
-- 2. DYNAMIC DEDUCTIONS MODULE
-- ============================================

CREATE TABLE IF NOT EXISTS deduction_types (
    id SERIAL PRIMARY KEY,
    deduction_code VARCHAR(20) UNIQUE NOT NULL,
    name VARCHAR(100) NOT NULL,
    description TEXT,
    calculation_method VARCHAR(20) NOT NULL,
    rate NUMERIC(10,4),
    fixed_amount NUMERIC(12,2),
    formula TEXT,
    applies_to VARCHAR(20) DEFAULT 'ALL',
    is_mandatory BOOLEAN DEFAULT FALSE,
    is_active BOOLEAN DEFAULT TRUE,
    effective_from DATE,
    effective_to DATE,
    created_by VARCHAR(20),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_deduction_types_active ON deduction_types(is_active);
CREATE INDEX IF NOT EXISTS idx_deduction_types_code ON deduction_types(deduction_code);

CREATE TABLE IF NOT EXISTS employee_deductions (
    id SERIAL PRIMARY KEY,
    emp_id VARCHAR(20) REFERENCES employees(emp_id) ON DELETE CASCADE,
    deduction_type_id INTEGER REFERENCES deduction_types(id) ON DELETE CASCADE,
    custom_amount NUMERIC(12,2),
    start_date DATE NOT NULL,
    end_date DATE,
    is_recurring BOOLEAN DEFAULT TRUE,
    status VARCHAR(20) DEFAULT 'Active',
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_emp_deductions_emp ON employee_deductions(emp_id);
CREATE INDEX IF NOT EXISTS idx_emp_deductions_status ON employee_deductions(status);

-- ============================================
-- 3. PAYROLL GROUPING (COST CENTERS)
-- ============================================

CREATE TABLE IF NOT EXISTS cost_centers (
    id SERIAL PRIMARY KEY,
    code VARCHAR(20) UNIQUE NOT NULL,
    name VARCHAR(100) NOT NULL,
    description TEXT,
    department VARCHAR(100),
    budget_allocation NUMERIC(15,2),
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cost_centers_code ON cost_centers(code);

-- Add cost_center_id and employee_type to employees table
ALTER TABLE employees ADD COLUMN IF NOT EXISTS cost_center_id INTEGER REFERENCES cost_centers(id);
ALTER TABLE employees ADD COLUMN IF NOT EXISTS employee_type VARCHAR(20) DEFAULT 'Permanent';

CREATE INDEX IF NOT EXISTS idx_employees_cost_center ON employees(cost_center_id);
CREATE INDEX IF NOT EXISTS idx_employees_type ON employees(employee_type);

CREATE TABLE IF NOT EXISTS payroll_schedules (
    id SERIAL PRIMARY KEY,
    schedule_name VARCHAR(100) NOT NULL,
    employee_type VARCHAR(20) NOT NULL,
    cost_center_id INTEGER REFERENCES cost_centers(id),
    period_start DATE NOT NULL,
    period_end DATE NOT NULL,
    payment_date DATE NOT NULL,
    status VARCHAR(20) DEFAULT 'Scheduled',
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payroll_schedules_type ON payroll_schedules(employee_type);
CREATE INDEX IF NOT EXISTS idx_payroll_schedules_date ON payroll_schedules(payment_date);

-- ============================================
-- 4. DOCUMENT REPOSITORY (201 FILES)
-- ============================================

CREATE TABLE IF NOT EXISTS employee_documents (
    id SERIAL PRIMARY KEY,
    emp_id VARCHAR(20) REFERENCES employees(emp_id) ON DELETE CASCADE,
    document_type VARCHAR(50) NOT NULL,
    title VARCHAR(255) NOT NULL,
    description TEXT,
    filename VARCHAR(255) NOT NULL,
    file_path VARCHAR(500) NOT NULL,
    file_size INTEGER,
    mime_type VARCHAR(100),
    uploaded_by VARCHAR(20) REFERENCES employees(emp_id),
    upload_date TIMESTAMPTZ DEFAULT NOW(),
    is_confidential BOOLEAN DEFAULT TRUE,
    version INTEGER DEFAULT 1,
    replaced_by INTEGER REFERENCES employee_documents(id),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_emp_docs_emp ON employee_documents(emp_id);
CREATE INDEX IF NOT EXISTS idx_emp_docs_type ON employee_documents(document_type);

CREATE TABLE IF NOT EXISTS document_access_log (
    id SERIAL PRIMARY KEY,
    document_id INTEGER REFERENCES employee_documents(id) ON DELETE CASCADE,
    accessed_by VARCHAR(20) REFERENCES employees(emp_id),
    action VARCHAR(20) NOT NULL,
    ip_address VARCHAR(45),
    timestamp TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_doc_access_log_doc ON document_access_log(document_id);
CREATE INDEX IF NOT EXISTS idx_doc_access_log_user ON document_access_log(accessed_by);

-- ============================================
-- SEED DATA: Cost Centers
-- ============================================

INSERT INTO cost_centers (code, name, department, is_active) VALUES
('CC-EXEC', 'Executive Office', 'Executive', TRUE),
('CC-LEGAL', 'Legal Department', 'Legal', TRUE),
('CC-HR', 'Human Resources', 'Administration', TRUE),
('CC-FIN', 'Finance Department', 'Finance', TRUE),
('CC-IT', 'Information Technology', 'Administration', TRUE),
('CC-ADMIN', 'General Administration', 'Administration', TRUE)
ON CONFLICT (code) DO NOTHING;

-- ============================================
-- VERIFICATION QUERIES
-- ============================================

-- Count tables
SELECT 
    'tax_distributions' as table_name, COUNT(*) as count FROM tax_distributions
UNION ALL
SELECT 'tax_distribution_settings', COUNT(*) FROM tax_distribution_settings
UNION ALL
SELECT 'deduction_types', COUNT(*) FROM deduction_types
UNION ALL
SELECT 'employee_deductions', COUNT(*) FROM employee_deductions
UNION ALL
SELECT 'cost_centers', COUNT(*) FROM cost_centers
UNION ALL
SELECT 'payroll_schedules', COUNT(*) FROM payroll_schedules
UNION ALL
SELECT 'employee_documents', COUNT(*) FROM employee_documents
UNION ALL
SELECT 'document_access_log', COUNT(*) FROM document_access_log;

-- Show all tables
SELECT tablename FROM pg_tables 
WHERE schemaname = 'public' 
ORDER BY tablename;
