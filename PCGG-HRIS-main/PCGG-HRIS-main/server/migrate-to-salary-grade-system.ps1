# Migration Script: Complete Legacy Salary to Salary Grade System Migration
# 
# This script automates the complete migration process:
# 1. Runs salary grade system migration (if not already run)
# 2. Migrates all employees to salary grade system
# 3. Removes legacy salary column
# 4. Reseeds database with clean dummy data
#
# Prerequisites:
# - PostgreSQL must be running
# - Database backup should be created before running
# - Node.js and npm packages must be installed
#
# Usage: .\server\migrate-to-salary-grade-system.ps1

$ErrorActionPreference = "Stop"

Write-Host "=========================================" -ForegroundColor Cyan
Write-Host "PCGG HRIS - Salary Grade System Migration" -ForegroundColor Cyan
Write-Host "=========================================" -ForegroundColor Cyan
Write-Host ""

# Configuration
$DB_USER = "postgres"
$DB_NAME = "pcgg_hris"
$MIGRATIONS_DIR = "server/migrations"

# Function to print colored output
function Print-Success {
    param($Message)
    Write-Host "✓ $Message" -ForegroundColor Green
}

function Print-Error {
    param($Message)
    Write-Host "✗ $Message" -ForegroundColor Red
}

function Print-Warning {
    param($Message)
    Write-Host "⚠ $Message" -ForegroundColor Yellow
}

function Print-Info {
    param($Message)
    Write-Host $Message
}

# Check if PostgreSQL is running
Print-Info "Checking PostgreSQL connection..."
try {
    $null = psql -U $DB_USER -d $DB_NAME -c "SELECT 1;" 2>&1
    Print-Success "PostgreSQL is running"
} catch {
    Print-Error "Cannot connect to PostgreSQL"
    Print-Info "Please ensure PostgreSQL is running and database '$DB_NAME' exists"
    exit 1
}

# Confirm before proceeding
Print-Warning "This script will:"
Print-Info "  1. Migrate all employees to salary grade system"
Print-Info "  2. Remove the legacy salary column (DESTRUCTIVE)"
Print-Info "  3. Reseed database with clean dummy data"
Print-Info ""
Print-Warning "Have you created a database backup? (y/n)"
$response = Read-Host
if ($response -notmatch '^[Yy]$') {
    Print-Error "Migration cancelled. Please create a backup first."
    exit 1
}

Print-Info ""
Print-Info "========================================="
Print-Info "STEP 1: Salary Grade System Setup"
Print-Info "========================================="
Print-Info ""

# Check if salary_grades table exists
try {
    $null = psql -U $DB_USER -d $DB_NAME -c "SELECT 1 FROM salary_grades LIMIT 1;" 2>&1
    Print-Success "Salary grades table already exists"
} catch {
    Print-Info "Running salary grade system migration..."
    psql -U $DB_USER -d $DB_NAME -f "$MIGRATIONS_DIR/add-salary-grade-system.sql"
    Print-Success "Salary grade system migration completed"
}

Print-Info ""
Print-Info "========================================="
Print-Info "STEP 2: Migrate Employees"
Print-Info "========================================="
Print-Info ""

Print-Info "Migrating all employees to salary grade system..."
psql -U $DB_USER -d $DB_NAME -f "$MIGRATIONS_DIR/migrate-employees-to-salary-grades.sql"
Print-Success "Employee migration completed"

Print-Info ""
Print-Info "========================================="
Print-Info "STEP 3: Remove Legacy Salary Column"
Print-Info "========================================="
Print-Info ""

Print-Warning "About to remove legacy salary column (DESTRUCTIVE)"
Print-Warning "Continue? (y/n)"
$response = Read-Host
if ($response -notmatch '^[Yy]$') {
    Print-Error "Migration cancelled at step 3"
    Print-Info "Employees have been migrated but legacy salary column still exists"
    exit 1
}

Print-Info "Removing legacy salary column..."
psql -U $DB_USER -d $DB_NAME -f "$MIGRATIONS_DIR/remove-legacy-salary-system.sql"
Print-Success "Legacy salary column removed"

Print-Info ""
Print-Info "========================================="
Print-Info "STEP 4: Reseed Database"
Print-Info "========================================="
Print-Info ""

Print-Warning "About to clear all data and reseed with dummy data"
Print-Warning "Continue? (y/n)"
$response = Read-Host
if ($response -notmatch '^[Yy]$') {
    Print-Error "Migration cancelled at step 4"
    Print-Info "Database structure updated but data not reseeded"
    exit 1
}

Print-Info "Reseeding database with clean dummy data..."
node server/seed-salary-grade.js
Print-Success "Database reseeded successfully"

Print-Info ""
Print-Info "========================================="
Print-Info "MIGRATION COMPLETED SUCCESSFULLY"
Print-Info "========================================="
Print-Info ""
Print-Success "All steps completed successfully!"
Print-Info ""
Print-Info "Summary:"
Print-Info "  ✓ Salary grade system is active"
Print-Info "  ✓ All employees migrated to salary grades"
Print-Info "  ✓ Legacy salary column removed"
Print-Info "  ✓ Database reseeded with clean dummy data"
Print-Info ""
Print-Info "Next steps:"
Print-Info "  1. Test the application thoroughly"
Print-Info "  2. Verify payroll generation works correctly"
Print-Info "  3. Check employee management features"
Print-Info "  4. Review migration logs in migration_log table"
Print-Info ""
Print-Info "Login credentials:"
Print-Info "  Username: PCGG-2024-000"
Print-Info "  Password: pcgg1234"
Print-Info ""
