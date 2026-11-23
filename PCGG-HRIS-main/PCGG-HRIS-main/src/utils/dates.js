// Today's date as YYYY-MM-DD in Philippine time, matching the server's validation.
export function todayManila() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date())
}

export function isIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function formatTime12Hour(timeStr, { showSeconds = false } = {}) {
  if (!timeStr) return '—'
  const [h, m] = timeStr.substring(0, 5).split(':').map(Number)
  if (Number.isNaN(h) || Number.isNaN(m)) return timeStr.substring(0, 5)
  const seconds = timeStr.split(':')[2]
  const secondPart = showSeconds && seconds && seconds !== '00' ? `:${seconds}` : ''
  return `${h % 12 || 12}:${String(m).padStart(2, '0')}${secondPart} ${h >= 12 ? 'PM' : 'AM'}`
}
