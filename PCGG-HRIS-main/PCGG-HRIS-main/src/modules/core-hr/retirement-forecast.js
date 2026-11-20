// Civil Service Commission compulsory retirement age. Optional/early
// retirement (age 60 with 15 years of service) is a personal election and is
// intentionally not forecast.
export const COMPULSORY_RETIREMENT_AGE = 65
export const FORECAST_YEARS = 5

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})/

const pad = n => String(n).padStart(2, '0')
const isLeapYear = year => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0

function parseBirthDate(value) {
  const match = DATE_PATTERN.exec(String(value ?? ''))
  if (!match) return null
  const [year, month, day] = match.slice(1).map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  const valid = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  return valid ? { year, month, day } : null
}

// The 65th birthday as YYYY-MM-DD; a 29 February birthday falls on 28 February
// in a non-leap year.
function compulsoryRetirementDate({ year, month, day }) {
  const retirementYear = year + COMPULSORY_RETIREMENT_AGE
  const adjustedDay = month === 2 && day === 29 && !isLeapYear(retirementYear) ? 28 : day
  return `${retirementYear}-${pad(month)}-${pad(adjustedDay)}`
}

export function formatRetirementDate(isoDate) {
  const [year, month, day] = isoDate.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString('en-PH', {
    year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC',
  })
}

/**
 * Estimates which active employees reach compulsory retirement age.
 *
 * The window is the current calendar year plus the following (years - 1).
 * Employees already past their 65th birthday are listed separately because
 * they need immediate attention. Employees without a valid birth date cannot
 * be estimated and are only counted.
 */
export function buildRetirementForecast(employees, { today = new Date(), years = FORECAST_YEARS } = {}) {
  const todayIso = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`
  const firstYear = today.getFullYear()
  const lastYear = firstYear + years - 1
  const reached = []
  const upcoming = []
  let missingBirthDate = 0

  for (const employee of employees || []) {
    if (employee.status !== 'Active') continue
    const birth = parseBirthDate(employee.pds?.date_of_birth)
    if (!birth) { missingBirthDate++; continue }

    const retirementDate = compulsoryRetirementDate(birth)
    const retirementYear = Number(retirementDate.slice(0, 4))
    const entry = {
      emp_id: employee.emp_id,
      name: [employee.first_name, employee.last_name].filter(Boolean).join(' ') || employee.emp_id,
      office: employee.official_department_name || employee.department || '',
      position: employee.position_title || employee.position || '',
      retirementDate,
      retirementYear,
      reached: retirementDate <= todayIso,
    }
    if (entry.reached) reached.push(entry)
    else if (retirementYear <= lastYear) upcoming.push(entry)
  }

  const byDate = (a, b) => a.retirementDate.localeCompare(b.retirementDate) || a.name.localeCompare(b.name)
  reached.sort(byDate)
  upcoming.sort(byDate)

  return {
    entries: [...reached, ...upcoming],
    byYear: Array.from({ length: years }, (_, i) => ({
      year: firstYear + i,
      count: upcoming.filter(entry => entry.retirementYear === firstYear + i).length,
    })),
    upcomingCount: upcoming.length,
    reachedCount: reached.length,
    missingBirthDate,
    firstYear,
    lastYear,
  }
}
