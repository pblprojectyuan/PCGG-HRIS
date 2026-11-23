export function employeeName(row) {
  return row.employee_name || row.full_name || [row.first_name, row.last_name].filter(Boolean).join(' ') || row.name || row.emp_id || ''
}

export const normalizeEmployeeSearch = value => String(value ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
const normalize = normalizeEmployeeSearch

// Suffix keys allow substring suggestions, not just first-name prefix matches.
// Building from sorted keys keeps the binary search tree balanced on every load.
export function buildEmployeeSearchTree(rows, extraFields = []) {
  const entries = new Map()
  rows.forEach((row, index) => {
    const values = [employeeName(row), row.emp_id, ...extraFields.map(field => row[field])]
    for (const value of values) {
      const text = normalize(value)
      for (let offset = 0; offset < text.length; offset++) {
        const key = text.slice(offset)
        if (!entries.has(key)) entries.set(key, new Set())
        entries.get(key).add(index)
      }
    }
  })
  const sorted = [...entries].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
  function build(start, end) {
    if (start >= end) return null
    const middle = Math.floor((start + end) / 2)
    const [key, indexes] = sorted[middle]
    return { key, indexes, left: build(start, middle), right: build(middle + 1, end) }
  }
  return build(0, sorted.length)
}

export function searchEmployeeTree(tree, query) {
  const words = normalize(query).split(/\s+/).filter(Boolean)
  if (!words.length) return null
  let matches = null
  for (const word of words) {
    const found = new Set()
    function visit(node) {
      if (!node) return
      if (node.key.startsWith(word)) {
        node.indexes.forEach(index => found.add(index))
        visit(node.left)
        visit(node.right)
      } else if (node.key < word) visit(node.right)
      else visit(node.left)
    }
    visit(tree)
    matches = matches === null ? found : new Set([...matches].filter(index => found.has(index)))
    if (!matches.size) break
  }
  return matches
}

export function sortEmployeeRows(rows, order, dateKey) {
  if (order === 'original') return [...rows]
  const nameOrder = (a, b) => employeeName(a).localeCompare(employeeName(b)) ||
    String(a.emp_id || '').localeCompare(String(b.emp_id || ''))
  return [...rows].sort((a, b) => {
    if (order === 'name') return nameOrder(a, b)
    const aDate = Date.parse(a[dateKey])
    const bDate = Date.parse(b[dateKey])
    if (!Number.isFinite(aDate)) return Number.isFinite(bDate) ? 1 : nameOrder(a, b)
    if (!Number.isFinite(bDate)) return -1
    return (order === 'oldest' ? aDate - bDate : bDate - aDate) || nameOrder(a, b)
  })
}
