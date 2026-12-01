const { normalizeStoredPhone } = require('../../utils/contactValidation');

const FORM_NAME = 'CS Form 212 (Revised 2026)';

const PDS_2026_MAPPING = Object.freeze({
  sheets: Object.freeze({
    required: ['C1', 'C2', 'C3', 'C4', 'C5_L&D cont.', 'C6_Work Exp cont.',
      'C7_Family Background cont.', 'C8_Educ. Background cont.', 'C9_Elig cont.',
      'C10_Vol. Work cont.', 'C11_Other Info cont.'],
    aliases: {
      familyContinuation: 'C7_Family Background cont.',
      educationContinuation: 'C8_Educ. Background cont.',
      eligibilityContinuation: 'C9_Elig cont.',
      learningContinuation: 'C5_L&D cont.',
      workContinuation: 'C6_Work Exp cont.',
      voluntaryContinuation: 'C10_Vol. Work cont.',
      otherInfoContinuation: 'C11_Other Info cont.',
    },
    titleCell: 'D3',
  }),
  personal: {
    surname: 'D10', first_name: 'D11', name_extension: 'N11', middle_name: 'D12',
    date_of_birth: 'D13', place_of_birth: 'D15', height_m: 'D22', weight_kg: 'D24',
    blood_type: 'D25', umid_no: 'D27', pagibig_no: 'D29', philhealth_no: 'D31',
    philsys_no: 'D32', tin_no: 'D33', agency_employee_no: 'D34',
    telephone_no: 'I32', mobile_no: 'I33', email: 'I34',
  },
  checkboxes: {
    sex: { Male: 'D16', Female: 'E16' },
    civil_status: {
      Single: 'D17', Married: 'E17', Widowed: 'D18', Separated: 'E19', Other: 'D20',
    },
    civil_status_other_text: 'E20',
    citizenship: { Filipino: 'J13', Dual: 'K13' },
    citizenship_by: { birth: 'L14', naturalization: 'M14' },
    dual_citizenship_country_index: 'J16', country_list_column: 'Q', country_list_first_row: 11,
  },
  addresses: {
    residential_address: {
      house_no: 'I17', street: 'L17', subdivision: 'I19', barangay: 'L19',
      city: 'I22', province: 'L22', zip: 'I24',
    },
    permanent_address: {
      house_no: 'I25', street: 'L25', subdivision: 'I27', barangay: 'L27',
      city: 'I29', province: 'L29', zip: 'I31',
    },
  },
  family: {
    spouse: {
      surname: 'D36', first_name: 'D37', name_extension: 'H37', middle_name: 'D38',
      occupation: 'D39', employer: 'D40', business_address: 'D41', telephone_no: 'D42',
    },
    father: { surname: 'D44', first_name: 'D45', name_extension: 'H45', middle_name: 'D46' },
    mother: { maiden_surname: 'D48', first_name: 'D49', middle_name: 'D50' },
  },
  children: [
    { sheet: 'C1', start: 37, end: 49, name: 'I', date_of_birth: 'M' },
    { sheet: 'familyContinuation', start: 4, end: 23, name: 'I', date_of_birth: 'L' },
  ],
  education: {
    fixed: {
      sheet: 'C1', start: 55, levels: ['Elementary', 'Secondary', 'Vocational/Trade Course', 'College', 'Graduate Studies'],
    },
    continuation: { sheet: 'educationContinuation', start: 6, end: 42, level: 'A' },
    columns: {
      school: 'D', course: 'G', from: 'J', to: 'K', highest_level_units: 'L',
      year_graduated: 'M', honors: 'N',
    },
  },
  eligibility: {
    fixed: { sheet: 'C2', start: 5, end: 11, name: 'A', rating: 'F', exam_date: 'G', exam_place: 'I', license_no: 'L', license_valid_until: 'M' },
    continuation: { sheet: 'eligibilityContinuation', start: 5, end: 28, name: 'A', rating: 'F', exam_date: 'G', exam_place: 'I', license_no: 'J', license_valid_until: 'K' },
  },
  work_experience: {
    fixed: { sheet: 'C2', start: 18, end: 41 },
    continuation: { sheet: 'workContinuation', start: 7, end: 39 },
    columns: {
      from: 'A', to: 'C', position: 'D', employer: 'G', monthly_salary: 'J',
      salary_grade_step: 'K', appointment_status: 'L', government_service: 'M',
    },
  },
  learning_development: {
    fixed: { sheet: 'C3', start: 5, end: 21 },
    continuation: { sheet: 'learningContinuation', start: 6, end: 48 },
    columns: { title: 'A', from: 'E', to: 'F', hours: 'G', type: 'H', sponsor: 'I' },
  },
  voluntary_work: {
    fixed: { sheet: 'C3', start: 27, end: 35 },
    continuation: { sheet: 'voluntaryContinuation', start: 6, end: 34 },
    columns: { organization: 'A', from: 'E', to: 'F', hours: 'G', position: 'H' },
  },
  other_info: {
    fixed: { sheet: 'C3', start: 39, end: 45 },
    continuation: { sheet: 'otherInfoContinuation', start: 4, end: 34 },
    columns: { skills_hobbies: 'A', distinctions: 'C', memberships: 'I' },
  },
  questions: [
    { key: 'Q34A', row: 3, details: 'H5' },
    { key: 'Q34B', row: 8, details: 'H11' },
    { key: 'Q35A', row: 13, details: 'H15' },
    { key: 'Q35B', row: 18, details: 'H20', date_filed: 'L20', status: 'L21' },
    { key: 'Q36', row: 23, details: 'H25' },
    { key: 'Q37', row: 27, details: 'H29' },
    { key: 'Q38A', row: 31, details: 'H33' },
    { key: 'Q38B', row: 34, details: 'H36' },
    { key: 'Q39', row: 37, details: 'H39' },
    { key: 'Q40A', row: 43, details: 'H44' },
    { key: 'Q40B', row: 45, details: 'H46' },
    { key: 'Q40C', row: 47, details: 'H48' },
  ],
  questionAnswerColumns: { yes: 'H', no: 'J' },
  references: { sheet: 'C4', start: 52, end: 54, name: 'A', address: 'G', contact: 'H' },
  declaration: { gov_id_type: 'D61', gov_id_no: 'D62', gov_id_issuance: 'D64', date_accomplished: 'G64' },
});

const EMPTY_SENTINELS = new Set(['', 'n/a', 'na', 'none']);

function cleanString(value) {
  const normalized = String(value).replace(/\s+/g, ' ').trim();
  return EMPTY_SENTINELS.has(normalized.toLowerCase()) ? null : normalized;
}

function normalizePersonName(value) {
  if (value === null || value === undefined) return null;
  return String(value).replace(/\s+/g, ' ').trim().toLowerCase()
    .replace(/(^|[\s'-])(\p{L})/gu, (match, separator, letter) =>
      `${separator}${letter.toUpperCase()}`);
}

function normalizeNameFields(person, keys) {
  for (const key of keys) {
    if (person[key] !== undefined && person[key] !== null) person[key] = normalizePersonName(person[key]);
  }
  return person;
}

function cleanValue(raw, xlsx, kind = 'value') {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw === 'boolean') return raw;
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw.toISOString().slice(0, 10);
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null;
    if (kind === 'date') {
      const parsed = xlsx.SSF.parse_date_code(raw);
      if (!parsed) return null;
      return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
    }
    return Number.isInteger(raw) ? raw : raw;
  }
  const text = cleanString(raw);
  if (text === null) return null;
  if (kind === 'date') {
    const dmy = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  }
  if (kind === 'number') {
    const numeric = Number(text);
    if (Number.isFinite(numeric)) return Number.isInteger(numeric) ? numeric : numeric;
  }
  return text;
}

function prune(value) {
  if (Array.isArray(value)) {
    const result = value.map(prune).filter(item => item !== null && item !== undefined
      && item !== '' && (!Array.isArray(item) || item.length > 0)
      && (typeof item !== 'object' || Array.isArray(item) || Object.keys(item).length > 0));
    return result.length ? result : undefined;
  }
  if (value && typeof value === 'object') {
    const result = {};
    for (const [key, child] of Object.entries(value)) {
      const cleaned = prune(child);
      if (cleaned !== undefined && cleaned !== null && cleaned !== '') result[key] = cleaned;
    }
    return Object.keys(result).length ? result : undefined;
  }
  return value;
}

function buildSheetIndex(workbook) {
  const sheets = new Map();
  for (const name of workbook.SheetNames || []) sheets.set(name.trim(), workbook.Sheets[name]);
  return sheets;
}

function getCellValue(sheet, address, xlsx, kind) {
  return cleanValue(sheet?.[address]?.v, xlsx, kind);
}

function digitsInRange(value, min, max) {
  if (value === null || value === undefined) return null;
  const digits = String(value).replace(/\D/g, '');
  return digits.length >= min && digits.length <= max ? digits : null;
}

function normalizeMobile(value) {
  if (value === null || value === undefined) return null;
  return normalizeStoredPhone(value, 'mobile') || null;
}

function extractUnits(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isInteger(value) ? value : value;
  const text = cleanString(value);
  if (!text) return null;
  const match = text.match(/\d+(?:\.\d+)?/);
  if (!match) return null;
  const number = Number(match[0]);
  return Number.isFinite(number) ? (Number.isInteger(number) ? number : number) : null;
}

function getSheet(sheets, key) {
  const actualName = PDS_2026_MAPPING.sheets.aliases[key] || key;
  return sheets.get(actualName.trim());
}

function readMappedObject(sheet, mapping, xlsx, dateKeys = new Set(), numberKeys = new Set()) {
  const result = {};
  for (const [key, cell] of Object.entries(mapping)) {
    result[key] = getCellValue(sheet, cell, xlsx, dateKeys.has(key) ? 'date' : numberKeys.has(key) ? 'number' : 'value');
  }
  return result;
}

function readRows(sheets, xlsx, sheetKey, start, end, readRow) {
  const sheet = getSheet(sheets, sheetKey);
  if (!sheet) return [];
  const rows = [];
  for (let row = start; row <= end; row++) {
    const item = readRow(sheet, row);
    if (Object.values(item).some(value => value !== null && value !== '')) rows.push(item);
  }
  return rows;
}

function createPdsXlsxParser(xlsx) {
  function readWorkbook(buffer) {
    let workbook;
    try {
      workbook = xlsx.read(buffer, {
        type: 'buffer', cellDates: true, cellFormula: false, cellStyles: false,
        bookVBA: false, bookFiles: false, sheetRows: 300,
      });
    } catch {
      throw Object.assign(new Error('The workbook could not be read as an XLSX file.'), { status: 400 });
    }
    const sheets = buildSheetIndex(workbook);
    const mapping = PDS_2026_MAPPING;
    for (const requiredName of mapping.sheets.required) {
      if (!sheets.has(requiredName)) {
        throw Object.assign(new Error('Upload the CS Form 212 (Revised 2026) XLSX template.'), { status: 400 });
      }
    }
    const c1 = getSheet(sheets, 'C1');
    const title = getCellValue(c1, mapping.sheets.titleCell, xlsx);
    if (!title || !/PERSONAL DATA SHEET/i.test(title)) {
      throw Object.assign(new Error('The workbook does not contain the CS Form 212 Personal Data Sheet title.'), { status: 400 });
    }
    return { workbook, sheets };
  }

  function parse(buffer) {
    const { workbook, sheets } = readWorkbook(buffer);
    const map = PDS_2026_MAPPING;
    const c1 = getSheet(sheets, 'C1');
    const c4 = getSheet(sheets, 'C4');
    const personal = readMappedObject(c1, map.personal, xlsx, new Set(['date_of_birth']), new Set(['height_m', 'weight_kg']));
    normalizeNameFields(personal, ['surname', 'first_name', 'name_extension', 'middle_name']);
    personal.tin_no = digitsInRange(personal.tin_no, 9, 12);
    personal.mobile_no = normalizeMobile(personal.mobile_no);

    const checkboxChoice = entries => {
      const selected = entries.filter(([, cell]) => c1?.[cell]?.v === true).map(([label]) => label);
      return selected.length === 1 ? selected[0] : null;
    };
    personal.sex = checkboxChoice(Object.entries(map.checkboxes.sex));
    const civilChoice = checkboxChoice(Object.entries(map.checkboxes.civil_status));
    personal.civil_status = civilChoice;
    if (civilChoice === 'Other') personal.civil_status_other = getCellValue(c1, map.checkboxes.civil_status_other_text, xlsx);
    else delete personal.civil_status_other;
    const dual = c1?.[map.checkboxes.citizenship.Dual]?.v === true;
    const filipino = c1?.[map.checkboxes.citizenship.Filipino]?.v === true;
    if (dual) {
      personal.dual_citizenship = true;
      personal.citizenship_by = c1?.[map.checkboxes.citizenship_by.birth]?.v === true
        ? 'birth' : c1?.[map.checkboxes.citizenship_by.naturalization]?.v === true ? 'naturalization' : null;
      const countryIndex = getCellValue(c1, map.checkboxes.dual_citizenship_country_index, xlsx, 'number');
      const countryRow = Number.isInteger(countryIndex) && countryIndex > 0
        ? map.checkboxes.country_list_first_row + countryIndex - 1 : null;
      personal.dual_citizenship_country = countryRow
        ? getCellValue(c1, `${map.checkboxes.country_list_column}${countryRow}`, xlsx) : null;
    } else if (filipino) {
      personal.citizenship = 'Filipino';
    }

    const addresses = {};
    for (const [addressName, addressMapping] of Object.entries(map.addresses)) {
      addresses[addressName] = readMappedObject(c1, addressMapping, xlsx);
    }

    const family = {};
    for (const [member, memberMapping] of Object.entries(map.family)) {
      family[member] = normalizeNameFields(
        readMappedObject(c1, memberMapping, xlsx),
        ['surname', 'maiden_surname', 'first_name', 'middle_name', 'name_extension']
      );
    }

    const children = map.children.flatMap(section => readRows(sheets, xlsx, section.sheet, section.start, section.end, (sheet, row) => ({
      name: normalizePersonName(getCellValue(sheet, `${section.name}${row}`, xlsx)),
      date_of_birth: getCellValue(sheet, `${section.date_of_birth}${row}`, xlsx, 'date'),
    })));

    const educationFixed = map.education.fixed;
    const education = educationFixed.levels.map((level, index) => {
      const row = educationFixed.start + index;
      const sheet = getSheet(sheets, educationFixed.sheet);
      return {
        level,
        ...Object.fromEntries(Object.entries(map.education.columns).map(([key, column]) => [
          key, key === 'highest_level_units'
            ? extractUnits(sheet?.[`${column}${row}`]?.v)
            : getCellValue(sheet, `${column}${row}`, xlsx, key === 'from' || key === 'to' ? 'number' : 'value'),
        ])),
      };
    }).filter(row => row.school !== null || row.course !== null);
    const educationContinuation = map.education.continuation;
    education.push(...readRows(sheets, xlsx, educationContinuation.sheet, educationContinuation.start, educationContinuation.end, (sheet, row) => ({
      level: getCellValue(sheet, `${educationContinuation.level}${row}`, xlsx),
      ...Object.fromEntries(Object.entries(map.education.columns).map(([key, column]) => [
        key, key === 'highest_level_units'
          ? extractUnits(sheet?.[`${column}${row}`]?.v)
          : getCellValue(sheet, `${column}${row}`, xlsx, key === 'from' || key === 'to' ? 'number' : 'value'),
      ])),
    } )).filter(row => row.school !== null || row.course !== null));

    const eligibility = [];
    for (const section of [map.eligibility.fixed, map.eligibility.continuation]) {
      eligibility.push(...readRows(sheets, xlsx, section.sheet, section.start, section.end, (sheet, row) => ({
        name: getCellValue(sheet, `${section.name}${row}`, xlsx),
        rating: getCellValue(sheet, `${section.rating}${row}`, xlsx, 'number'),
        exam_date: getCellValue(sheet, `${section.exam_date}${row}`, xlsx, 'date'),
        exam_place: getCellValue(sheet, `${section.exam_place}${row}`, xlsx),
        license_no: getCellValue(sheet, `${section.license_no}${row}`, xlsx),
        license_valid_until: getCellValue(sheet, `${section.license_valid_until}${row}`, xlsx, 'date'),
      })));
    }

    const workExperience = [];
    for (const section of [map.work_experience.fixed, map.work_experience.continuation]) {
      workExperience.push(...readRows(sheets, xlsx, section.sheet, section.start, section.end, (sheet, row) => {
        const toRaw = getCellValue(sheet, `${map.work_experience.columns.to}${row}`, xlsx);
        const current = typeof toRaw === 'string' && /^present\b/i.test(toRaw);
        const serviceValue = getCellValue(sheet, `${map.work_experience.columns.government_service}${row}`, xlsx);
        return {
          from: getCellValue(sheet, `${map.work_experience.columns.from}${row}`, xlsx, 'date'),
          to: current ? null : getCellValue(sheet, `${map.work_experience.columns.to}${row}`, xlsx, 'date'),
          ...(current ? { current: true } : {}),
          position: getCellValue(sheet, `${map.work_experience.columns.position}${row}`, xlsx),
          employer: getCellValue(sheet, `${map.work_experience.columns.employer}${row}`, xlsx),
          monthly_salary: getCellValue(sheet, `${map.work_experience.columns.monthly_salary}${row}`, xlsx, 'number'),
          salary_grade_step: getCellValue(sheet, `${map.work_experience.columns.salary_grade_step}${row}`, xlsx),
          appointment_status: getCellValue(sheet, `${map.work_experience.columns.appointment_status}${row}`, xlsx),
          government_service: serviceValue?.toUpperCase() === 'Y' ? true : serviceValue?.toUpperCase() === 'N' ? false : null,
        };
      }));
    }

    const readPairRows = (sectionName, key) => {
      const section = map[sectionName];
      const result = [];
      for (const source of [section.fixed, section.continuation]) {
        result.push(...readRows(sheets, xlsx, source.sheet, source.start, source.end, (sheet, row) => ({
          [key]: getCellValue(sheet, `${section.columns[key]}${row}`, xlsx),
          from: getCellValue(sheet, `${section.columns.from}${row}`, xlsx, 'date'),
          to: getCellValue(sheet, `${section.columns.to}${row}`, xlsx, 'date'),
          ...(section.columns.hours ? { hours: getCellValue(sheet, `${section.columns.hours}${row}`, xlsx, 'number') } : {}),
          ...(section.columns.type ? { type: getCellValue(sheet, `${section.columns.type}${row}`, xlsx) } : {}),
          ...(section.columns.sponsor ? { sponsor: getCellValue(sheet, `${section.columns.sponsor}${row}`, xlsx) } : {}),
          ...(section.columns.position ? { position: getCellValue(sheet, `${section.columns.position}${row}`, xlsx) } : {}),
        })));
      }
      return result;
    };
    const learningDevelopment = readPairRows('learning_development', 'title');
    const voluntaryWork = readPairRows('voluntary_work', 'organization');

    const otherInfo = {};
    for (const [key, column] of Object.entries(map.other_info.columns)) {
      const values = [];
      for (const section of [map.other_info.fixed, map.other_info.continuation]) {
        values.push(...readRows(sheets, xlsx, section.sheet, section.start, section.end, (sheet, row) => ({
          value: getCellValue(sheet, `${column}${row}`, xlsx),
        })).map(item => item.value).filter(Boolean));
      }
      otherInfo[key] = values;
    }

    const questions = {};
    const questionDetails = {};
    for (const question of map.questions.filter(item => item.key)) {
      const yes = c4?.[`${map.questionAnswerColumns.yes}${question.row}`]?.v === true;
      const no = c4?.[`${map.questionAnswerColumns.no}${question.row}`]?.v === true;
      const answer = yes !== no ? yes : null;
      questions[question.key] = answer;
      if (answer === true) {
        const detail = {
          details: getCellValue(c4, question.details, xlsx),
          ...(question.date_filed ? { date_filed: getCellValue(c4, question.date_filed, xlsx, 'date') } : {}),
          ...(question.status ? { status: getCellValue(c4, question.status, xlsx) } : {}),
        };
        if (Object.values(detail).some(value => value !== null)) questionDetails[question.key] = detail;
      }
    }

    const references = readRows(sheets, xlsx, map.references.sheet, map.references.start, map.references.end, (sheet, row) => ({
      name: normalizePersonName(getCellValue(sheet, `${map.references.name}${row}`, xlsx)),
      address: getCellValue(sheet, `${map.references.address}${row}`, xlsx),
      contact: getCellValue(sheet, `${map.references.contact}${row}`, xlsx),
    }));
    const declaration = readMappedObject(c4, map.declaration, xlsx, new Set(['date_accomplished']));

    const document = prune({
      form: FORM_NAME, personal, ...addresses, family, children, education, eligibility,
      work_experience: workExperience, learning_development: learningDevelopment,
      voluntary_work: voluntaryWork, other_info: otherInfo, questions, question_details: questionDetails,
      references, declaration,
    }) || { form: FORM_NAME };
    for (const work of document.work_experience || []) {
      if (work.current) work.to = null;
    }
    return document;
  }

  return { parse, readWorkbook };
}

module.exports = {
  createPdsXlsxParser, PDS_2026_MAPPING, FORM_NAME, cleanValue, prune,
  digitsInRange, normalizeMobile, extractUnits,
};
