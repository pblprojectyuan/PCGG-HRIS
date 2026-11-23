const CASE_TYPES = ['Disciplinary', 'Non-Disciplinary']

export default function CaseTypeSelect({ id, value, onChange, existingValue }) {
  const legacyType = existingValue && !CASE_TYPES.includes(existingValue) ? existingValue : null
  return <select id={id} value={value} onChange={event => onChange(event.target.value)} required>
    <option value="">Select case type</option>
    {CASE_TYPES.map(type => <option key={type} value={type}>{type}</option>)}
    {legacyType && <option value={legacyType}>{legacyType} (existing)</option>}
  </select>
}
