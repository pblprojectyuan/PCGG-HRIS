export function getEmployeeName(employees, empId) {
  const employee = employees.find(item => item.emp_id === empId)
  return employee ? `${employee.first_name} ${employee.last_name}` : empId
}

export function formatDeductionName(code) {
  // Convert deduction_code to readable format
  return code
    .split('_')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ')
}

export function getEmployeeDeductions(deductions) {
  // Extract employee-specific deductions (excluding standard ones)
  const standardKeys = ['tax', 'gsis', 'sss', 'philhealth', 'pagibig', 'late', 'undertime', 'lwop', 'tax_distribution']
  const employeeDeductions = {}

  Object.keys(deductions).forEach(key => {
    if (!standardKeys.includes(key) && deductions[key] > 0) {
      employeeDeductions[key] = deductions[key]
    }
  })

  return employeeDeductions
}

export function getPlantillaOffices(employees) {
  return [...new Map(
    employees.filter(employee => employee.plantilla_id && employee.official_department_id)
      .map(employee => [
        String(employee.official_department_id),
        employee.official_department_name || `Department ${employee.official_department_id}`,
      ])
  ).entries()].sort((a, b) => a[1].localeCompare(b[1]))
}

export function getQuickPayrollPeriod(type, today = new Date()) {
  const year = today.getFullYear()
  const month = String(today.getMonth() + 1).padStart(2, '0')

  if (type === 'current-a') {
    return { start: `${year}-${month}-01`, end: `${year}-${month}-15` }
  }
  if (type === 'current-b') {
    const lastDay = new Date(year, today.getMonth() + 1, 0).getDate()
    return { start: `${year}-${month}-16`, end: `${year}-${month}-${lastDay}` }
  }
  if (type === 'next-a') {
    const nextMonth = String(today.getMonth() + 2).padStart(2, '0')
    const nextYear = today.getMonth() === 11 ? year + 1 : year
    return { start: `${nextYear}-${nextMonth}-01`, end: `${nextYear}-${nextMonth}-15` }
  }
}
