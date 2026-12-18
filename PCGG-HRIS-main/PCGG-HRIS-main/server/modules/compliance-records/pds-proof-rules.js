const { createHash } = require('crypto');

// Folders whose entries come straight from the saved PDS (CS Form 212). Each entry needs its own
// supporting document. Slots 1-4 also drive the 3-working-day compliance deadline; slots 5 and 6
// are tracked and shown the same way but are not part of that deadline.
const SECTIONS = {
  1: { key: 'eligibility', label: 'eligibility_name', fields: ['eligibility_name', 'rating', 'exam_date', 'exam_place', 'license_number', 'license_validity'] },
  2: { key: 'work_experience', label: 'position_title', fields: ['from_date', 'to_date', 'position_title', 'department_agency', 'monthly_salary', 'salary_grade', 'status_of_appointment', 'govt_service'] },
  3: { key: 'learning_development', label: 'title', fields: ['title', 'from_date', 'to_date', 'num_hours', 'ld_type', 'conducted_by'] },
  4: { key: 'voluntary_work', label: 'organization', fields: ['organization', 'from_date', 'to_date', 'num_hours', 'position_nature'] },
  // III. Educational Background. The form keeps one row per level; a row left blank (N/A) is not an entry.
  5: {
    key: 'education',
    fields: ['level', 'school', 'course', 'from_year', 'to_year', 'units_earned', 'year_graduated', 'scholarship'],
    isEntry: row => Boolean(String(row?.school ?? '').trim() || String(row?.course ?? '').trim()),
    describe: row => {
      const level = String(row.level ?? '').trim() || 'Education';
      const course = String(row.course ?? '').trim();
      const school = String(row.school ?? '').trim();
      return [level, [course, school && (course ? `(${school})` : school)].filter(Boolean).join(' ')].filter(Boolean).join(' — ');
    },
  },
};

// The government IDs the PDS records: the numbers in Personal Information (items 10-14 and PhilSys)
// and the "Government Issued ID" of item 42.
const GOVERNMENT_ID_NUMBERS = [
  ['umid_id', 'UMID ID No.'],
  ['pagibig_id', 'PAG-IBIG (MID) No.'],
  ['philhealth_no', 'PhilHealth No.'],
  ['philsys_no', 'PhilSys Card Number (PCN)'],
  ['sss_no', 'SSS No.'],
  ['gsis_no', 'GSIS BP No.'],
  ['tin_no', 'TIN No.'],
];
const GOVERNMENT_ID_SLOT = 6;
const PDS_PROOF_SLOTS = [1, 2, 3, 4, 5, 6];

const digitsOf = value => String(value ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();

function entryKey(content, occurrence) {
  return createHash('sha256').update(JSON.stringify([content, occurrence])).digest('hex');
}

// One entry per government ID filled in on the PDS. The Government Issued ID of item 42 is usually the
// same card as one of the numbers above (e.g. PhilSys): then it is one entry, not two.
function governmentIdEntries(pds) {
  const found = [];
  for (const [field, label] of GOVERNMENT_ID_NUMBERS) {
    const number = String(pds?.[field] ?? '').trim();
    if (number) found.push({ type: label, number, issued: '' });
  }
  const issued = pds?.government_id || {};
  const issuedNumber = String(issued.id_number ?? '').trim();
  if (issuedNumber) {
    const issuedType = String(issued.id_type ?? '').trim();
    const same = found.find(item => digitsOf(item.number) === digitsOf(issuedNumber));
    if (same) same.issued = issuedType || 'Government Issued ID';
    else found.push({ type: issuedType ? `Government Issued ID — ${issuedType}` : 'Government Issued ID', number: issuedNumber, issued: '' });
  }
  return found;
}

// Content keys keep proof attached when rows move; edited entries require new
// proof. Repeated identical rows each require their own document.
function proofEntries(pds, slot) {
  if (Number(slot) === GOVERNMENT_ID_SLOT) {
    const ids = governmentIdEntries(pds);
    const occurrences = new Map();
    return (ids.length ? ids : [null]).map((id, index) => {
      const content = JSON.stringify(id ? ['government_id', id.type, id.number] : ['government_id', 'empty-section']);
      const occurrence = occurrences.get(content) || 0;
      occurrences.set(content, occurrence + 1);
      return {
        key: entryKey(content, occurrence),
        index: id ? index : null,
        label: id
          ? `${id.type}: ${id.number}${id.issued ? ` (also listed as Government Issued ID — ${id.issued})` : ''}`
          : 'Section supporting document (no entries recorded)',
      };
    });
  }

  const section = SECTIONS[Number(slot)];
  if (!section) return [];
  const all = Array.isArray(pds?.[section.key]) ? pds[section.key] : [];
  const rows = section.isEntry ? all.filter(section.isEntry) : all;
  const occurrences = new Map();
  return (rows.length ? rows : [null]).map((row, index) => {
    const values = row ? section.fields.map(field => String(row[field] ?? '').trim()) : ['empty-section'];
    const content = JSON.stringify([section.key, values]);
    const occurrence = occurrences.get(content) || 0;
    occurrences.set(content, occurrence + 1);
    const title = row ? (section.describe ? section.describe(row) : row[section.label]) : null;
    return {
      key: entryKey(content, occurrence),
      index: row ? index : null,
      label: row ? `Entry ${index + 1}: ${title || 'Untitled entry'}` : 'Section supporting document (no entries recorded)',
    };
  });
}

function proofSummary(pds, slot, documents) {
  // Folders that are not PDS sections (leave and overtime archives, other documents) have no proof to track.
  if (!PDS_PROOF_SLOTS.includes(Number(slot))) {
    return { applicable: false, entries: [], required_count: 0, supported_count: 0, complete: false };
  }
  const entries = proofEntries(pds, slot).map(entry => ({
    ...entry,
    document_count: documents.filter(doc => Number(doc.subfolder_slot) === Number(slot) && doc.pds_entry_key === entry.key).length,
  }));
  const supported = entries.filter(entry => entry.document_count > 0).length;
  return { applicable: true, entries, required_count: entries.length, supported_count: supported, complete: entries.length > 0 && supported === entries.length };
}

module.exports = { proofEntries, proofSummary, governmentIdEntries, PDS_PROOF_SLOTS };
