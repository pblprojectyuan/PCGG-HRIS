import { useEffect, useState } from 'react'
import { apiGet } from '../utils/api'
import EmployeeSelect from './EmployeeSelect'

export default function RequestEmployeeSelect({ value, onChange, showError }) {
  const [employees, setEmployees] = useState([])
  useEffect(() => {
    let active = true
    apiGet('/employees')
      .then(data => { if (active) setEmployees(data) })
      .catch(error => { if (active) showError(`Unable to load employees: ${error.message}`) })
    return () => { active = false }
  }, [])

  return <div className="form-group">
    <label htmlFor="request-employee">Employee *</label>
    <EmployeeSelect id="request-employee" employees={employees} value={value}
      onChange={onChange} required showAll={false} />
  </div>
}
