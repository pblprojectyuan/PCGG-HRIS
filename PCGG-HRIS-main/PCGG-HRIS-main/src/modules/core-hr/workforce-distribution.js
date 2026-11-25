export const genderCategory = employee => employee.pds?.sex || 'Not Specified'

// Plantilla is grouped by the seat's official department.
export const plantillaCategory = employee => employee.plantilla_id
  ? (employee.official_department_name || 'Unassigned Office')
  : 'No Plantilla Item'

export function categoryCounts(employees, categorize) {
  const counts = {}
  for (const employee of employees) {
    const category = categorize(employee)
    counts[category] = (counts[category] || 0) + 1
  }
  return counts
}

export function distributionStatistics(counts) {
  const entries = Object.entries(counts)
  if (!entries.length) return { mean: 0, median: 0, modes: [] }
  const values = entries.map(([, count]) => count).sort((a, b) => a - b)
  const middle = Math.floor(values.length / 2)
  const maximum = values[values.length - 1]
  return {
    mean: values.reduce((sum, value) => sum + value, 0) / values.length,
    median: values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2,
    modes: entries.filter(([, count]) => count === maximum).map(([label]) => label),
  }
}

// Intermediate heights are decorative; only the peak encodes a measured total.
export function totalWavePoints(total, index) {
  const peak = 2 + (index * 0.61803398875 % 1) * 4
  return Array.from({ length: 9 }, (_, position) => {
    const distance = position <= 4 ? position / 4 : (8 - position) / 4
    const x = position <= 4 ? peak * distance : 8 - (8 - peak) * distance
    return { x, y: total * (1 - Math.cos(Math.PI * distance)) / 2 }
  })
}

export function workforceDepartmentCounts(employees) {
  const counts = Object.create(null)
  for (const employee of employees) {
    if (employee.status !== 'Active') continue
    const department = employee.department || 'No department'
    counts[department] = (counts[department] || 0) + 1
  }
  return counts
}

export function workforceEmploymentCounts(employees, department = '') {
  const counts = Object.create(null)
  for (const employee of employees) {
    if (employee.status !== 'Active' || (department && (employee.department || 'No department') !== department)) continue
    const type = employee.employee_type || 'Permanent'
    counts[type] = (counts[type] || 0) + 1
  }
  return counts
}

export function ageSummaryWavePoints(median, modes, minAge, maxAge, index = 0) {
  if (median === null) return []
  const statistics = new Map([[median, ['Median']]])
  for (const mode of modes) statistics.set(mode, [...(statistics.get(mode) || []), 'Mode'])
  const positions = new Set([
    ...Array.from({ length: 33 }, (_, index) => minAge + (maxAge - minAge) * index / 32),
    ...statistics.keys(),
  ])
  const width = Math.max(2, (maxAge - minAge) / 7) * (1 + index % 8 * .15)
  // Height is decorative; only the X positions of the statistic markers encode ages.
  return [...positions].sort((a, b) => a - b).map(age => ({
    x: age, y: Math.exp(-.5 * ((age - median) / width) ** 2),
    statistic: statistics.get(age)?.join(' / ') || null,
  }))
}

export function departmentAgeDistribution(employees, today = new Date()) {
  const departments = new Map()
  let excluded = 0
  const ages = []
  for (const employee of employees) {
    if (employee.status !== 'Active') continue
    const department = employee.department || 'No department'
    if (!departments.has(department)) departments.set(department, new Map())
    const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|T|\s)/.exec(String(employee.pds?.date_of_birth || ''))
    const [year, month, day] = match ? match.slice(1).map(Number) : []
    const birth = new Date(Date.UTC(year, month - 1, day))
    const valid = match && birth.getUTCFullYear() === year && birth.getUTCMonth() === month - 1 && birth.getUTCDate() === day
    const birthdayPending = today.getMonth() + 1 < month || (today.getMonth() + 1 === month && today.getDate() < day)
    const age = today.getFullYear() - year - (birthdayPending ? 1 : 0)
    if (!valid || age < 0 || age > 120) { excluded++; continue }
    const counts = departments.get(department)
    counts.set(age, (counts.get(age) || 0) + 1)
    ages.push(age)
  }
  if (!ages.length) return { series: [], excluded, included: 0 }
  const minAge = Math.min(...ages)
  const maxAge = Math.max(...ages)
  return {
    series: [...departments].sort(([a], [b]) => a.localeCompare(b)).map(([department, counts]) => {
      const sorted = [...counts].sort(([a], [b]) => a - b)
      const count = sorted.reduce((sum, [, frequency]) => sum + frequency, 0)
      const middle = Math.floor(count / 2)
      let cumulative = 0
      let lower
      let upper
      for (const [age, frequency] of sorted) {
        cumulative += frequency
        if (lower === undefined && cumulative > middle - 1) lower = age
        if (cumulative > middle) { upper = age; break }
      }
      const median = count ? (count % 2 ? upper : (lower + upper) / 2) : null
      const highestFrequency = Math.max(0, ...counts.values())
      const modes = highestFrequency > 1 ? sorted.filter(([, frequency]) => frequency === highestFrequency).map(([age]) => age) : []
      // Median anchors frame the modal ages; connecting curves are visual, not extra observations.
      const summaryPoints = median === null ? [] : [
        { x: 0, y: median, statistic: 'Median' },
        ...modes.map((age, index) => ({ x: (index + 1) * 8 / (modes.length + 1), y: age, statistic: 'Mode' })),
        { x: 8, y: median, statistic: 'Median' },
      ]
      return {
        department, count, median, modes, summaryPoints,
        points: Array.from({ length: maxAge - minAge + 1 }, (_, index) => ({
          x: counts.get(minAge + index) || 0, y: minAge + index,
        })),
      }
    }),
    excluded, included: ages.length,
  }
}
