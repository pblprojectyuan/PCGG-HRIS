const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');
const { createEmployeePdsXlsxImportService } = require('./employee-pds-xlsx-import-service');

const templatePath = path.resolve(__dirname, '../../../docs/file_formats/CS-Form-No.-212-Revised-2026-Personal-Data-Sheet-PDS (1).xlsx');

function filledTemplate() {
  const workbook = XLSX.read(fs.readFileSync(templatePath), { type: 'buffer', cellDates: false });
  const set = (sheet, cell, value, type) => { workbook.Sheets[sheet][cell] = { t: type || 's', v: value }; };
  set('C1', 'D3', 'PERSONAL DATA SHEET');
  set('C1', 'D10', 'Lovelace');
  set('C1', 'D11', 'Ada');
  set('C1', 'I34', 'ada@example.gov.ph');
  set('C1', 'D13', '10/12/1815');
  set('C1', 'D22', 1.65, 'n');
  set('C1', 'D33', '123-456-789-000');
  set('C1', 'I33', '0917-123-4567');
  set('C1', 'D59', 'Graduate School');
  set('C1', 'L59', '24 units earned');
  set('C2', 'D18', 'Analyst');
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
}

test('adapts the compact PDS document for the existing employee-create review', () => {
  const result = createEmployeePdsXlsxImportService(XLSX).parseBuffer(filledTemplate(), 'ada.xlsx');
  expect(result.employee).toMatchObject({
    first_name: 'Ada', last_name: 'Lovelace', email: 'ada@example.gov.ph', date_of_birth: '1815-12-10',
  });
  expect(result.pds).toMatchObject({
    middle_name: undefined, height_cm: 165,
    tin_no: '123456789000', mobile_no: '+639171234567',
    education: [expect.objectContaining({ level: 'Graduate Studies', units_earned: 24 })],
    work_experience: [expect.objectContaining({ position_title: 'Analyst' })],
  });
  expect(result.document.form).toBe('CS Form 212 (Revised 2026)');
  expect(result.file_name).toBe('ada.xlsx');
});

test('blank official workbook yields blank employee fields and review warnings', () => {
  const buffer = fs.readFileSync(templatePath);
  const result = createEmployeePdsXlsxImportService(XLSX).parseBuffer(buffer, 'blank.xlsx');
  expect(result.employee.first_name).toBe('');
  expect(result.employee.last_name).toBe('');
  expect(result.warnings).toEqual(expect.arrayContaining([
    'First name is missing.', 'Surname is missing.',
    'PDS email is missing; enter an account email during review.',
  ]));
  expect(result.warnings).not.toContain('Review questionnaire answers 34–40 in the PDS after employee creation.');
});