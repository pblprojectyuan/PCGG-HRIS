// Shared date helpers for request validation. Dates are plain YYYY-MM-DD strings.

// Philippine calendar date, so "today" matches the agency's working day.
function manilaToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

// Returns null for empty input, the same string for a real calendar date,
// and throws a 400 error otherwise.
function parseIsoDate(value, label) {
  if (value === undefined || value === null || value === '') return null;
  const text = String(value);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  const parsed = match ? new Date(Date.UTC(+match[1], +match[2] - 1, +match[3])) : null;
  if (!parsed || parsed.toISOString().slice(0, 10) !== text) {
    const error = new Error(`${label} must be a valid date.`);
    error.status = 400;
    throw error;
  }
  return text;
}

module.exports = { manilaToday, parseIsoDate };
