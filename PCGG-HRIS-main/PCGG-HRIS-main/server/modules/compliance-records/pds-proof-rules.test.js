const { proofEntries, proofSummary } = require('./pds-proof-rules');

const first = { title: 'Data privacy', from_date: '2025-01-01', to_date: '2025-01-02', ld_type: 'Technical' };
const second = { title: 'Leadership', ld_type: 'Managerial' };
const pds = { learning_development: [first, second] };

test('requires separate proof for every entry, not merely one file in the folder', () => {
  const entries = proofEntries(pds, 3);
  const documents = [{ subfolder_slot: 3, pds_entry_key: entries[0].key }];
  expect(proofSummary(pds, 3, documents)).toMatchObject({ complete: false, required_count: 2, supported_count: 1 });
  documents.push({ subfolder_slot: 3, pds_entry_key: entries[1].key });
  expect(proofSummary(pds, 3, documents).complete).toBe(true);
  expect(proofSummary(pds, 3, [{ subfolder_slot: 1, pds_entry_key: entries[0].key }]).supported_count).toBe(0);
});

test('reordering retains proof, editing or replacing entries invalidates it', () => {
  const [entry] = proofEntries(pds, 3);
  const docs = [{ subfolder_slot: 3, pds_entry_key: entry.key }];
  expect(proofSummary({ learning_development: [second, first] }, 3, docs).supported_count).toBe(1);
  expect(proofSummary({ learning_development: [{ ...first, title: 'Changed' }] }, 3, docs).complete).toBe(false);
  expect(proofSummary({ learning_development: [] }, 3, docs).complete).toBe(false);
});

test('duplicate entries need separate uploads and keys are independent of property order', () => {
  const entries = proofEntries({ learning_development: [first, { ...first }] }, 3);
  expect(entries[0].key).not.toBe(entries[1].key);
  expect(proofEntries({ learning_development: [{ ...first, irrelevant_metadata: 'x' }] }, 3)[0].key).toBe(entries[0].key);
});

test.each([1, 2, 3, 4])('empty section %i stays incomplete until a section document is uploaded', slot => {
  const summary = proofSummary({}, slot, []);
  expect(summary).toMatchObject({ complete: false, required_count: 1, supported_count: 0 });
  expect(summary.entries[0].index).toBeNull();
  expect(proofSummary({}, slot, [{ subfolder_slot: slot, pds_entry_key: summary.entries[0].key }]).complete).toBe(true);
});

test('invalid slots have no proof target', () => {
  expect(proofEntries(pds, 9)).toEqual([]);
});

describe('Educational Background (folder 5)', () => {
  const education = [
    { level: 'Elementary', school: 'Mandalagan Elementary School', course: 'Elementary Education', from_year: 2004, to_year: 2010, year_graduated: '2010' },
    { level: 'Secondary', school: 'Negros Occidental High School', course: '', year_graduated: '2014' },
    { level: 'Vocational/Trade Course', school: '', course: '', from_year: '', to_year: '' },
    { level: 'College', school: 'Dummy University', course: 'BS Information Technology', scholarship: 'Cum Laude' },
    { level: 'Graduate Studies', school: '', course: '' },
  ];
  const pds = { education };

  test('every filled level is an entry; rows left blank are not', () => {
    const entries = proofEntries(pds, 5);
    expect(entries.map(entry => entry.label)).toEqual([
      'Entry 1: Elementary — Elementary Education (Mandalagan Elementary School)',
      'Entry 2: Secondary — Negros Occidental High School',
      'Entry 3: College — BS Information Technology (Dummy University)',
    ]);
    expect(proofSummary(pds, 5, [])).toMatchObject({ applicable: true, required_count: 3, supported_count: 0, complete: false });
  });

  test('proof follows the entry: complete when each has its own document, invalid once the entry is edited', () => {
    const entries = proofEntries(pds, 5);
    const docs = entries.map(entry => ({ subfolder_slot: 5, pds_entry_key: entry.key }));
    expect(proofSummary(pds, 5, docs).complete).toBe(true);
    const edited = { education: education.map(row => (row.level === 'College' ? { ...row, course: 'BS Computer Science' } : row)) };
    expect(proofSummary(edited, 5, docs)).toMatchObject({ required_count: 3, supported_count: 2, complete: false });
    // Filling a blank level adds an entry that needs its own proof.
    const added = { education: education.map(row => (row.level === 'Graduate Studies' ? { ...row, school: 'UP', course: 'MPA' } : row)) };
    expect(proofSummary(added, 5, docs)).toMatchObject({ required_count: 4, supported_count: 3 });
  });

  test('moving rows keeps proof; an all-blank section falls back to one section document', () => {
    const docs = proofEntries(pds, 5).map(entry => ({ subfolder_slot: 5, pds_entry_key: entry.key }));
    expect(proofSummary({ education: [...education].reverse() }, 5, docs).complete).toBe(true);
    const empty = proofSummary({ education: education.map(row => ({ level: row.level })) }, 5, []);
    expect(empty).toMatchObject({ required_count: 1, complete: false });
    expect(empty.entries[0].label).toBe('Section supporting document (no entries recorded)');
  });

  test('a document filed against another folder does not count', () => {
    const [entry] = proofEntries(pds, 5);
    expect(proofSummary(pds, 5, [{ subfolder_slot: 2, pds_entry_key: entry.key }]).supported_count).toBe(0);
  });
});

describe('Government IDs (folder 6)', () => {
  const pds = {
    tin_no: '123-456-789', umid_id: '4567-8901234-5', philsys_no: '4567-8901-2345-6789', sss_no: '', gsis_no: '  ',
    government_id: { id_type: 'PhilSys National ID', id_number: '4567890123456789', date_place_issuance: '12/03/2023 / Iloilo City' },
  };

  test('one entry per ID filled in on the PDS, in form order', () => {
    expect(proofEntries(pds, 6).map(entry => entry.label)).toEqual([
      'UMID ID No.: 4567-8901234-5',
      'PhilSys Card Number (PCN): 4567-8901-2345-6789 (also listed as Government Issued ID — PhilSys National ID)',
      'TIN No.: 123-456-789',
    ]);
  });

  test('the Government Issued ID of item 42 is its own entry when it is a different card', () => {
    const entries = proofEntries({ tin_no: '123-456-789', government_id: { id_type: 'Passport', id_number: 'P1234567A' } }, 6);
    expect(entries.map(entry => entry.label)).toEqual(['TIN No.: 123-456-789', 'Government Issued ID — Passport: P1234567A']);
    expect(proofEntries({ government_id: { id_number: 'X1' } }, 6)[0].label).toBe('Government Issued ID: X1');
  });

  test('proof is per ID and stops counting when the number changes', () => {
    const docs = proofEntries(pds, 6).map(entry => ({ subfolder_slot: 6, pds_entry_key: entry.key }));
    expect(proofSummary(pds, 6, docs)).toMatchObject({ required_count: 3, supported_count: 3, complete: true });
    expect(proofSummary({ ...pds, tin_no: '999-999-999' }, 6, docs)).toMatchObject({ supported_count: 2, complete: false });
    expect(proofSummary({ ...pds, sss_no: '12-3456789-0' }, 6, docs)).toMatchObject({ required_count: 4, supported_count: 3 });
  });

  test('no IDs recorded: one section document is asked for', () => {
    const summary = proofSummary({}, 6, []);
    expect(summary).toMatchObject({ required_count: 1, complete: false });
    expect(summary.entries[0].index).toBeNull();
  });
});

test('folders that are not PDS sections have no proof to track', () => {
  for (const slot of [7, 8, 9, 99]) {
    expect(proofSummary({ education: [{ school: 'x' }] }, slot, [])).toEqual({ applicable: false, entries: [], required_count: 0, supported_count: 0, complete: false });
  }
  expect(proofSummary({}, 1, []).applicable).toBe(true);
});
