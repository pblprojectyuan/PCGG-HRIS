const dayOf = value => String(value || '').slice(0, 10)

// First cut-off covers the 1st-15th, second covers the 16th to month end.
export function cutoffOf(record) {
  const day = parseInt(dayOf(record?.period_start).slice(8, 10), 10)
  return day <= 15 ? 'A' : 'B'
}

export function filterRegisterRecords(records, { period = '', cutoff = '', status = '' } = {}) {
  return (records || []).filter(record => {
    if (period && !dayOf(record.period_start).startsWith(period)) return false
    if (cutoff && cutoffOf(record) !== cutoff) return false
    if (status && record.status !== status) return false
    return true
  })
}

export function registerPeriodLabel(period, cutoff) {
  if (!period) return 'All periods'
  const [year, month] = period.split('-').map(Number)
  const monthName = new Date(year, month - 1, 1).toLocaleString('en-US', { month: 'long' })
  const lastDay = new Date(year, month, 0).getDate()
  if (cutoff === 'A') return `${monthName} 1–15, ${year}`
  if (cutoff === 'B') return `${monthName} 16–${lastDay}, ${year}`
  return `${monthName} ${year}`
}

// Months that have payroll records, newest first, as [YYYY-MM, label] pairs.
export function registerPeriodOptions(records) {
  const months = new Set((records || []).map(record => dayOf(record.period_start).slice(0, 7)).filter(Boolean))
  return [...months].sort().reverse().map(month => [month, registerPeriodLabel(month, '')])
}

// Net pay as released: the adjusted figure when payroll adjustments exist.
export function registerNetPay(record) {
  return record.adjusted_net_pay != null ? parseFloat(record.adjusted_net_pay) : parseFloat(record.net_pay || 0)
}

export function registerAdjustment(record) {
  if (record.adjusted_net_pay == null) return 0
  return Math.round((parseFloat(record.adjusted_net_pay) - parseFloat(record.net_pay || 0)) * 100) / 100
}
