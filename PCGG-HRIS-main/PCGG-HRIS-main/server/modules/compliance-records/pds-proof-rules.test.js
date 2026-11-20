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
