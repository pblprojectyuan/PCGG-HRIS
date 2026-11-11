export const DEDUCTION_CATEGORIES = [
  { value: 'STATUTORY', label: 'Statutory' },
  { value: 'LOAN', label: 'Loans' },
  { value: 'DUES', label: 'Dues' },
  { value: 'OTHER', label: 'Other' },
]

export const DEDUCTION_FREQUENCIES = [
  { value: 'PER_PERIOD', label: 'Every payroll period' },
  { value: 'MONTHLY', label: 'Monthly (split across both cut-offs)' },
  { value: 'ONE_TIME', label: 'One-time' },
]

export const categoryLabel = value => DEDUCTION_CATEGORIES.find(item => item.value === value)?.label || 'Other'

export const frequencyLabel = value => DEDUCTION_FREQUENCIES.find(item => item.value === value)?.label || 'Every payroll period'

export function formatPeso(amount) {
  return `₱${Number(amount || 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}`
}

// "₱20,000", a note such as "Depends on net take home pay", or both.
export function maximumText(type) {
  const parts = []
  if (type?.max_amount != null && type.max_amount !== '') parts.push(formatPeso(type.max_amount))
  if (type?.max_note) parts.push(type.max_note)
  return parts.join(' · ') || '—'
}

// Loan maximums are advisory: HR is warned, not blocked.
export function exceedsMaximum(type, principal) {
  if (type?.max_amount == null || type.max_amount === '') return false
  if (principal == null || principal === '') return false
  return Number(principal) > Number(type.max_amount)
}

// Types scoped to one employment type (for example SSS loans for Contract of
// Service) are flagged when assigned to someone else. "INDIVIDUAL" is a
// legacy value that means any employee.
export function appliesToEmployee(type, employee) {
  const scope = type?.applies_to
  if (!scope || scope === 'ALL' || scope === 'INDIVIDUAL') return true
  if (!employee?.employee_type) return true
  return scope.toLowerCase() === String(employee.employee_type).toLowerCase()
}
