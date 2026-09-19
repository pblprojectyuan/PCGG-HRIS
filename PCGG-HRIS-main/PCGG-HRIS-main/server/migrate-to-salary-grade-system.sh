#!/bin/bash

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
# Usage: bash server/migrate-to-salary-grade-system.sh

set -e  # Exit on error

echo "========================================="
echo "PCGG HRIS - Salary Grade System Migration"
echo "========================================="
echo ""

# Configuration
DB_USER="postgres"
DB_NAME="pcgg_hris"
MIGRATIONS_DIR="server/migrations"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Function to print colored output
print_success() {
    echo -e "${GREEN}✓ $1${NC}"
}

print_error() {
    echo -e "${RED}✗ $1${NC}"
}

print_warning() {
    echo -e "${YELLOW}⚠ $1${NC}"
}

print_info() {
    echo -e "$1"
}

# Check if PostgreSQL is running
print_info "Checking PostgreSQL connection..."
if psql -U $DB_USER -d $DB_NAME -c "SELECT 1;" > /dev/null 2>&1; then
    print_success "PostgreSQL is running"
else
    print_error "Cannot connect to PostgreSQL"
    print_info "Please ensure PostgreSQL is running and database '$DB_NAME' exists"
    exit 1
fi

# Confirm before proceeding
print_warning "This script will:"
print_info "  1. Migrate all employees to salary grade system"
print_info "  2. Remove the legacy salary column (DESTRUCTIVE)"
print_info "  3. Reseed database with clean dummy data"
print_info ""
print_warning "Have you created a database backup? (y/n)"
read -r response
if [[ ! "$response" =~ ^[Yy]$ ]]; then
    print_error "Migration cancelled. Please create a backup first."
    exit 1
fi

print_info ""
print_info "========================================="
print_info "STEP 1: Salary Grade System Setup"
print_info "========================================="
print_info ""

# Check if salary_grades table exists
if psql -U $DB_USER -d $DB_NAME -c "SELECT 1 FROM salary_grades LIMIT 1;" > /dev/null 2>&1; then
    print_success "Salary grades table already exists"
else
    print_info "Running salary grade system migration..."
    psql -U $DB_USER -d $DB_NAME -f "$MIGRATIONS_DIR/add-salary-grade-system.sql"
    print_success "Salary grade system migration completed"
fi

print_info ""
print_info "========================================="
print_info "STEP 2: Migrate Employees"
print_info "========================================="
print_info ""

print_info "Migrating all employees to salary grade system..."
psql -U $DB_USER -d $DB_NAME -f "$MIGRATIONS_DIR/migrate-employees-to-salary-grades.sql"
print_success "Employee migration completed"

print_info ""
print_info "========================================="
print_info "STEP 3: Remove Legacy Salary Column"
print_info "========================================="
print_info ""

print_warning "About to remove legacy salary column (DESTRUCTIVE)"
print_warning "Continue? (y/n)"
read -r response
if [[ ! "$response" =~ ^[Yy]$ ]]; then
    print_error "Migration cancelled at step 3"
    print_info "Employees have been migrated but legacy salary column still exists"
    exit 1
fi

print_info "Removing legacy salary column..."
psql -U $DB_USER -d $DB_NAME -f "$MIGRATIONS_DIR/remove-legacy-salary-system.sql"
print_success "Legacy salary column removed"

print_info ""
print_info "========================================="
print_info "STEP 4: Reseed Database"
print_info "========================================="
print_info ""

print_warning "About to clear all data and reseed with dummy data"
print_warning "Continue? (y/n)"
read -r response
if [[ ! "$response" =~ ^[Yy]$ ]]; then
    print_error "Migration cancelled at step 4"
    print_info "Database structure updated but data not reseeded"
    exit 1
fi

print_info "Reseeding database with clean dummy data..."
node server/seed-salary-grade.js
print_success "Database reseeded successfully"

print_info ""
print_info "========================================="
print_info "MIGRATION COMPLETED SUCCESSFULLY"
print_info "========================================="
print_info ""
print_success "All steps completed successfully!"
print_info ""
print_info "Summary:"
print_info "  ✓ Salary grade system is active"
print_info "  ✓ All employees migrated to salary grades"
print_info "  ✓ Legacy salary column removed"
print_info "  ✓ Database reseeded with clean dummy data"
print_info ""
print_info "Next steps:"
print_info "  1. Test the application thoroughly"
print_info "  2. Verify payroll generation works correctly"
print_info "  3. Check employee management features"
print_info "  4. Review migration logs in migration_log table"
print_info ""
print_info "Login credentials:"
print_info "  Username: PCGG-2024-000"
print_info "  Password: pcgg1234"
print_info ""
