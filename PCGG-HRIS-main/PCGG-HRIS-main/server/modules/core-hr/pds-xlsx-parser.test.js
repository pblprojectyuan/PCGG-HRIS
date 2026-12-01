const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');
const { createPdsXlsxParser, PDS_2026_MAPPING, cleanValue } = require('./pds-xlsx-parser');

const templatePath = path.resolve(__dirname, '../../../docs/file_formats/CS-Form-No.-212-Revised-2026-Personal-Data-Sheet-PDS (1).xlsx');
const blankTemplate = fs.readFileSync(templatePath);

function sampleWorkbook() {
  const workbook = XLSX.read(blankTemplate, { type: 'buffer', cellDates: false });
  const set = (sheetName, cell, value, type) => {
    workbook.Sheets[sheetName][cell] = { t: type || (typeof value === 'number' ? 'n' : typeof value === 'boolean' ? 'b' : 's'), v: value };
  };
  set('C1', 'D3', 'PERSONAL DATA SHEET');
  set('C1', 'D10', '  DE LA   TORRE ');
  set('C1', 'D11', ' JUAN ');
  set('C1', 'D12', 'DE LOS SANTOS');
  set('C1', 'D13', '05/06/1990');
  set('C1', 'D22', 1.65);
  set('C1', 'D33', '001-234-567');
  set('C1', 'I33', '0917-123-4567');
  set('C1', 'D16', false, 'b');
  set('C1', 'E16', true, 'b');
  set('C1', 'E17', true, 'b');
  set('C1', 'K13', true, 'b');
  set('C1', 'L14', true, 'b');
  set('C1', 'J16', 6, 'n');
  set('C1', 'Q16', 'Canada');
  set('C1', 'D59', 'Graduate School');
  set('C1', 'D36', "MARIA-ELENA O'NEIL");
  set('C1', 'I37', 'SOFIA DELA CRUZ');
  set('C1', 'M37', '01/02/2010');
  set('C2', 'A18', '01/01/2020');
  set('C2', 'C18', 'Present');
  set('C2', 'D18', 'Analyst');
  set('C2', 'G18', '  Example   Employer ');
  set('C2', 'M18', 'Y');
  set('C4', 'H31', true, 'b');
  set('C4', 'J31', false, 'b');
  set('C4', 'H34', false, 'b');
  set('C4', 'J34', true, 'b');
  set('C4', 'H33', 'Campaign details');
  set('C4', 'A52', 'ANA MARIA DELOS REYES');
  set('C1', 'L59', '24 units earned');
  const output = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
  return output;
}

test('blank official workbook prunes to an almost-empty document', () => {
  const document = createPdsXlsxParser(XLSX).parse(blankTemplate);
  expect(document).toEqual({ form: 'CS Form 212 (Revised 2026)' });
});

test('normalizes real date cells, null sentinels, and whole-number floats', () => {
  expect(cleanValue(new Date('2026-03-04T00:00:00.000Z'), XLSX, 'date')).toBe('2026-03-04');
  expect(cleanValue('  N/A  ', XLSX)).toBeNull();
  expect(cleanValue(' none ', XLSX)).toBeNull();
  expect(cleanValue(12.0, XLSX, 'number')).toBe(12);
  expect(cleanValue(12.5, XLSX, 'number')).toBe(12.5);
});

test('filled template extracts normalized values, repeating sections, linked controls, and details', () => {
  const document = createPdsXlsxParser(XLSX).parse(sampleWorkbook());
  expect(document.personal).toMatchObject({
    surname: 'De La Torre', first_name: 'Juan', middle_name: 'De Los Santos', date_of_birth: '1990-06-05',
    height_m: 1.65, sex: 'Female', civil_status: 'Married',
    tin_no: '001234567', mobile_no: '+639171234567',
    dual_citizenship: true, citizenship_by: 'birth', dual_citizenship_country: 'Canada',
  });
  expect(document.family.spouse.surname).toBe("Maria-Elena O'Neil");
  expect(document.children[0].name).toBe('Sofia Dela Cruz');
  expect(document.references[0].name).toBe('Ana Maria Delos Reyes');
  expect(document.education.find(row => row.level === 'Graduate Studies').highest_level_units).toBe(24);
  expect(document.work_experience).toEqual([expect.objectContaining({
    from: '2020-01-01', to: null, current: true, position: 'Analyst',
    employer: 'Example Employer', government_service: true,
  })]);
  expect(document.questions.Q38A).toBe(true);
  expect(document.questions.Q38B).toBe(false);
  expect(document.question_details.Q38A).toEqual({ details: 'Campaign details' });
  expect(document.questions.Q34A).toBeUndefined();
  expect(Object.keys(PDS_2026_MAPPING).length).toBeGreaterThan(10);
});

test('rejects a workbook with an incorrect title or missing official continuation tabs', () => {
  const workbook = XLSX.read(blankTemplate, { type: 'buffer' });
  workbook.Sheets.C1.D3.v = 'OTHER FORM';
  expect(() => createPdsXlsxParser(XLSX).parse(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' })))
    .toThrow('does not contain the CS Form 212 Personal Data Sheet title');
  const missing = XLSX.utils.book_new();
  for (const sheet of ['C1', 'C2', 'C3', 'C4']) XLSX.utils.book_append_sheet(missing, {}, sheet);
  expect(() => createPdsXlsxParser(XLSX).parse(XLSX.write(missing, { type: 'buffer', bookType: 'xlsx' })))
    .toThrow('Upload the CS Form 212 (Revised 2026) XLSX template.');
});
