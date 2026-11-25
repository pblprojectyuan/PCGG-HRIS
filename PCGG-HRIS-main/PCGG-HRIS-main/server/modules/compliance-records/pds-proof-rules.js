const { createHash } = require('crypto');

const SECTIONS = {
  1: { key: 'eligibility', label: 'eligibility_name', fields: ['eligibility_name', 'rating', 'exam_date', 'exam_place', 'license_number', 'license_validity'] },
  2: { key: 'work_experience', label: 'position_title', fields: ['from_date', 'to_date', 'position_title', 'department_agency', 'monthly_salary', 'salary_grade', 'status_of_appointment', 'govt_service'] },
  3: { key: 'learning_development', label: 'title', fields: ['title', 'from_date', 'to_date', 'num_hours', 'ld_type', 'conducted_by'] },
  4: { key: 'voluntary_work', label: 'organization', fields: ['organization', 'from_date', 'to_date', 'num_hours', 'position_nature'] },
};

// Content keys keep proof attached when rows move; edited entries require new
// proof. Repeated identical rows each require their own document.
function proofEntries(pds, slot) {
  const section = SECTIONS[Number(slot)];
  if (!section) return [];
  const rows = Array.isArray(pds?.[section.key]) ? pds[section.key] : [];
  const occurrences = new Map();
  return (rows.length ? rows : [null]).map((row, index) => {
    const values = row ? section.fields.map(field => String(row[field] ?? '').trim()) : ['empty-section'];
    const content = JSON.stringify([section.key, values]);
    const occurrence = occurrences.get(content) || 0;
    occurrences.set(content, occurrence + 1);
    return {
      key: createHash('sha256').update(JSON.stringify([content, occurrence])).digest('hex'),
      index: row ? index : null,
      label: row ? `Entry ${index + 1}: ${row[section.label] || 'Untitled entry'}` : 'Section supporting document (no entries recorded)',
    };
  });
}

function proofSummary(pds, slot, documents) {
  const entries = proofEntries(pds, slot).map(entry => ({
    ...entry,
    document_count: documents.filter(doc => Number(doc.subfolder_slot) === Number(slot) && doc.pds_entry_key === entry.key).length,
  }));
  const supported = entries.filter(entry => entry.document_count > 0).length;
  return { entries, required_count: entries.length, supported_count: supported, complete: entries.length > 0 && supported === entries.length };
}

module.exports = { proofEntries, proofSummary };
