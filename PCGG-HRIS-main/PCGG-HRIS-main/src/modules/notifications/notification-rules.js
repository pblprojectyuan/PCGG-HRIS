// Pure helpers for the notification centre.

export const CATEGORY_LABELS = {
  leave: 'Leave',
  overtime: 'Overtime',
  pass_slip: 'Pass slips',
  dtr_correction: 'DTR corrections',
  announcement: 'Announcements',
  security: 'Security',
  system: 'System',
}

export const PRIORITY_LABELS = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' }

export const NOTIFICATIONS_CHANGED = 'hris:notifications-changed'

// "just now", "2m ago", "3h ago", "5d ago"; older than 30 days shows the date.
export function relativeTime(value, now = Date.now()) {
  const time = new Date(value).getTime()
  if (!Number.isFinite(time)) return ''
  const seconds = Math.max(0, Math.floor((now - time) / 1000))
  if (seconds < 45) return 'just now'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${Math.max(1, minutes)}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days <= 30) return `${days}d ago`
  return new Date(time).toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' })
}

export function fullTime(value) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('en-PH')
}

// Only in-app paths are followed; anything else is ignored.
export function safeInternalPath(url) {
  return typeof url === 'string' && url.startsWith('/') && !url.startsWith('//') && !url.includes('\\') ? url : null
}

export function badgeText(count) {
  return count > 99 ? '99+' : String(count)
}

export function priorityBadgeClass(priority) {
  return priority === 'urgent' ? 'badge-danger' : priority === 'high' ? 'badge-warning' : priority === 'low' ? 'badge-default' : 'badge-info'
}
