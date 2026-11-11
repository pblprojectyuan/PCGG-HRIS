import { philippineToday } from './attendance-analytics'

export function buildAnalyticsDemoEmployees(today = new Date()) {
  const departments = ['Executive Offices', 'Finance and Administration', 'Legal Department', 'Research and Development']
  const types = ['Permanent', 'Casual', 'Co-terminus', 'Contractual']
  const ages = [26, 29, 32, 32, 36, 40, 40, 45, 50, 60, 61, 62, 63, 64, 65]
  return Array.from({ length: 60 }, (_, index) => {
    const department = departments[index % departments.length]
    const age = index < 40 ? ages[Math.floor(index / 4)]
      : [60, 61, 61, 61, 62, 62, 63, 63, 63, 63, 63, 64, 64, 64, 64, 64, 64, 65, 65, 66][index - 40]
    return {
      emp_id: `PREVIEW-${String(index + 1).padStart(3, '0')}`,
      first_name: 'Demo Employee', last_name: String(index + 1).padStart(3, '0'),
      status: 'Active', department, official_department_name: department,
      position: ['Analyst', 'Administrative Officer', 'Legal Officer'][index % 3],
      employee_type: types[Math.floor(index / 4) % types.length],
      plantilla_id: index % 5 === 0 ? null : index + 1,
      pds: {
        sex: index % 3 === 0 ? 'Male' : 'Female',
        date_of_birth: `${today.getFullYear() - age}-${index >= 40 ? '12-31' : '01-01'}`,
      },
    }
  })
}

export function buildAnalyticsDemoAttendance(employees, month, today = philippineToday()) {
  const first = new Date(`${month}-01T00:00:00Z`)
  if (!Number.isFinite(first.getTime())) throw new RangeError('Invalid demo attendance month')
  const records = []
  for (let day = 1; day <= 31; day++) {
    const date = new Date(first)
    date.setUTCDate(day)
    if (date.getUTCMonth() !== first.getUTCMonth()) break
    const recordDate = `${month}-${String(day).padStart(2, '0')}`
    if (recordDate > today) break
    if ([0, 6].includes(date.getUTCDay())) continue
    const absentCount = 3 + (day * 7 + first.getUTCMonth() * 3) % 12
    employees.forEach((employee, index) => {
      const position = (index + day * 3) % employees.length
      records.push({
        emp_id: employee.emp_id, date: recordDate,
        status: position < absentCount ? 'Absent' : position % 8 === 0 ? 'Late' : 'Present',
      })
    })
  }
  return records
}
