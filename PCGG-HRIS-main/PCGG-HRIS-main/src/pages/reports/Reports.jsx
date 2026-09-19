import { useState, useEffect } from 'react'
import { useData } from '../../context/DataContext'
import { apiGet } from '../../utils/api'
import PageGuide from '../../components/PageGuide'
import { generateFormalReport } from '../../utils/printTemplates'

export default function Reports() {
  const { getEmployees, getPayrollRecords, getLeaveRequests, getAttendance } = useData()
  const [activeTab, setActiveTab] = useState('payroll-register')
  const [employees, setEmployees] = useState([])
  const [payrolls, setPayrolls] = useState([])
  const [leaves, setLeaves] = useState([])
  const [dtrData, setDtrData] = useState([])
  const [sgReport, setSgReport] = useState(null)
  const [posReport, setPosReport] = useState(null)
  const [costReport, setCostReport] = useState(null)
  const [stepReport, setStepReport] = useState(null)
  const [sgLoading, setSgLoading] = useState(false)
  const [deptFilter, setDeptFilter] = useState('')

  useEffect(() => {
    const load = async () => {
      try {
        const [emp, pay, lv] = await Promise.all([
          getEmployees(), getPayrollRecords(), getLeaveRequests()
        ])
        setEmployees(emp)
        setPayrolls(pay)
        setLeaves(lv)

        // Load DTR data for active employees - use current month
        const currentMonth = new Date().toISOString().substring(0, 7) // e.g., "2026-04"
        const activeEmps = emp.filter(e => e.status === 'Active')
        const dtrEntries = []
        for (const e of activeEmps) {
          const att = await getAttendance({ emp_id: e.emp_id, month: currentMonth })
          dtrEntries.push({ emp: e, att })
        }
        setDtrData(dtrEntries)
      } catch (err) { console.error('Load reports error:', err) }
    }
    load()
  }, [])

  const getEmpName = (id) => { const e = employees.find(e => e.emp_id === id); return e ? `${e.first_name} ${e.last_name}` : id }
  const getEmpDept = (id) => { const e = employees.find(e => e.emp_id === id); return e?.department || '' }

  const released = payrolls.filter(p => p.status === 'Released')
  const remittances = {
    sss: released.reduce((s, p) => s + (p.deductions?.sss || 0), 0),
    philhealth: released.reduce((s, p) => s + (p.deductions?.philhealth || 0), 0),
    pagibig: released.reduce((s, p) => s + (p.deductions?.pagibig || 0), 0),
    tax: released.reduce((s, p) => s + (p.deductions?.tax || 0), 0),
  }

  const leaveByEmp = employees.map(e => {
    const empLeaves = leaves.filter(l => l.emp_id === e.emp_id && l.status === 'Approved')
    const vlUsed = empLeaves.filter(l => l.leave_type === 'Vacation Leave').reduce((s, l) => s + l.days, 0)
    const slUsed = empLeaves.filter(l => l.leave_type === 'Sick Leave').reduce((s, l) => s + l.days, 0)
    return { emp: e, vlUsed, slUsed }
  }).filter(r => r.emp.status === 'Active')

  const exportCSV = (data, filename) => {
    if (!data || data.length === 0) return
    const headers = Object.keys(data[0])
    const rows = data.map(row => headers.map(h => `"${row[h] ?? ''}"`).join(','))
    const csv = [headers.join(','), ...rows].join('\n')
    const blob = new Blob([csv], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.click()
    URL.revokeObjectURL(url)
  }

  const printReport = () => {
    let html = ''
    let filename = ''
    
    switch (activeTab) {
      case 'payroll-register':
        filename = `Payroll_Register_${new Date().toISOString().split('T')[0]}.pdf`
        html = generateFormalReport({
          title: 'Payroll Register',
          subtitle: 'Complete Payroll Records - All Periods',
          data: payrolls,
          columns: [
            { key: 'payroll_id', label: 'Payroll ID' },
            { key: 'emp_id', label: 'Employee', format: (v) => getEmpName(v) },
            { key: 'emp_id', label: 'Department', format: (v) => getEmpDept(v) },
            { key: 'period_start', label: 'Period' },
            { key: 'basic_pay', label: 'Basic Pay', format: (v) => `₱${parseFloat(v).toLocaleString()}` },
            { key: 'allowances', label: 'Allowances', format: (v) => `₱${Object.values(v || {}).reduce((s, x) => s + x, 0).toLocaleString()}` },
            { key: 'deductions', label: 'Deductions', format: (v) => `₱${Object.values(v || {}).reduce((s, x) => s + x, 0).toLocaleString()}` },
            { key: 'net_pay', label: 'Net Pay', format: (v) => `₱${parseFloat(v).toLocaleString()}` },
            { key: 'status', label: 'Status' }
          ],
          summary: {
            'Total Payroll Records': payrolls.length,
            'Total Net Pay': `₱${payrolls.reduce((s, p) => s + parseFloat(p.net_pay || 0), 0).toLocaleString()}`
          }
        })
        break
        
      case 'dtr-summary':
        filename = `DTR_Summary_${new Date().toISOString().split('T')[0]}.pdf`
        html = generateFormalReport({
          title: 'DTR Summary Report',
          subtitle: `Daily Time Record Summary - ${new Date().toLocaleString('default', { month: 'long', year: 'numeric' })}`,
          data: dtrData.map(({ emp, att }) => ({
            emp_id: emp.emp_id,
            name: `${emp.first_name} ${emp.last_name}`,
            department: emp.department,
            present: att.filter(a => a.status === 'Present').length,
            late: att.filter(a => a.status === 'Late').length,
            absent: att.filter(a => a.status === 'Absent').length
          })),
          columns: [
            { key: 'emp_id', label: 'Employee ID' },
            { key: 'name', label: 'Employee Name' },
            { key: 'department', label: 'Department' },
            { key: 'present', label: 'Days Present' },
            { key: 'late', label: 'Late' },
            { key: 'absent', label: 'Absent' }
          ],
          summary: {
            'Total Employees': dtrData.length,
            'Total Present Days': dtrData.reduce((s, { att }) => s + att.filter(a => a.status === 'Present').length, 0),
            'Total Late Instances': dtrData.reduce((s, { att }) => s + att.filter(a => a.status === 'Late').length, 0),
            'Total Absences': dtrData.reduce((s, { att }) => s + att.filter(a => a.status === 'Absent').length, 0)
          }
        })
        break
        
      case 'remittances':
        filename = `Government_Remittances_${new Date().toISOString().split('T')[0]}.pdf`
        const remitData = released.reduce((acc, p) => {
          const prev = acc.find(a => a.emp_id === p.emp_id)
          if (prev) {
            prev.sss += p.deductions.sss || 0
            prev.philhealth += p.deductions.philhealth || 0
            prev.pagibig += p.deductions.pagibig || 0
            prev.tax += p.deductions.tax || 0
          } else {
            acc.push({
              emp_id: p.emp_id,
              name: getEmpName(p.emp_id),
              sss: p.deductions.sss || 0,
              philhealth: p.deductions.philhealth || 0,
              pagibig: p.deductions.pagibig || 0,
              tax: p.deductions.tax || 0
            })
          }
          return acc
        }, [])
        
        html = generateFormalReport({
          title: 'Government Remittances Report',
          subtitle: 'SSS, PhilHealth, Pag-IBIG, and BIR Withholding Tax',
          data: remitData,
          columns: [
            { key: 'emp_id', label: 'Employee ID' },
            { key: 'name', label: 'Employee Name' },
            { key: 'sss', label: 'SSS', format: (v) => `₱${v.toLocaleString()}` },
            { key: 'philhealth', label: 'PhilHealth', format: (v) => `₱${v.toLocaleString()}` },
            { key: 'pagibig', label: 'Pag-IBIG', format: (v) => `₱${v.toLocaleString()}` },
            { key: 'tax', label: 'Withholding Tax', format: (v) => `₱${v.toLocaleString()}` },
            { key: 'total', label: 'Total', format: (v, row) => `₱${(row.sss + row.philhealth + row.pagibig + row.tax).toLocaleString()}` }
          ],
          summary: {
            'Total SSS Contributions': `₱${remittances.sss.toLocaleString()}`,
            'Total PhilHealth Contributions': `₱${remittances.philhealth.toLocaleString()}`,
            'Total Pag-IBIG Contributions': `₱${remittances.pagibig.toLocaleString()}`,
            'Total BIR Withholding Tax': `₱${remittances.tax.toLocaleString()}`,
            'Grand Total Remittances': `₱${(remittances.sss + remittances.philhealth + remittances.pagibig + remittances.tax).toLocaleString()}`
          }
        })
        break
        
      case 'leave-utilization':
        filename = `Leave_Utilization_${new Date().toISOString().split('T')[0]}.pdf`
        html = generateFormalReport({
          title: 'Leave Utilization Report',
          subtitle: 'Vacation and Sick Leave Usage Summary',
          data: leaveByEmp.map(({ emp, vlUsed, slUsed }) => ({
            emp_id: emp.emp_id,
            name: `${emp.first_name} ${emp.last_name}`,
            department: emp.department,
            vl_balance: emp.leave_balances?.vacation_leave ?? 0,
            vl_used: vlUsed,
            sl_balance: emp.leave_balances?.sick_leave ?? 0,
            sl_used: slUsed,
            total_used: parseFloat(vlUsed) + parseFloat(slUsed)
          })),
          columns: [
            { key: 'emp_id', label: 'Employee ID' },
            { key: 'name', label: 'Employee Name' },
            { key: 'department', label: 'Department' },
            { key: 'vl_balance', label: 'VL Balance' },
            { key: 'vl_used', label: 'VL Used' },
            { key: 'sl_balance', label: 'SL Balance' },
            { key: 'sl_used', label: 'SL Used' },
            { key: 'total_used', label: 'Total Used' }
          ],
          summary: {
            'Total Employees': leaveByEmp.length,
            'Total VL Days Used': leaveByEmp.reduce((s, { vlUsed }) => s + parseFloat(vlUsed), 0),
            'Total SL Days Used': leaveByEmp.reduce((s, { slUsed }) => s + parseFloat(slUsed), 0),
            'Total Leave Days Used': leaveByEmp.reduce((s, { vlUsed, slUsed }) => s + parseFloat(vlUsed) + parseFloat(slUsed), 0)
          }
        })
        break
        
      case 'salary-distribution':
        if (!sgReport) {
          alert('Please generate the report first')
          return
        }
        filename = `Salary_Distribution_${new Date().toISOString().split('T')[0]}.pdf`
        html = generateFormalReport({
          title: 'Salary Distribution Report',
          subtitle: 'Salary Analysis by Grade',
          data: sgReport.by_grade,
          columns: [
            { key: 'grade', label: 'Salary Grade', format: (v) => `SG ${v}` },
            { key: 'employee_count', label: 'Employees' },
            { key: 'min_salary', label: 'Min Salary', format: (v) => `₱${v.toLocaleString()}` },
            { key: 'avg_salary', label: 'Avg Salary', format: (v) => `₱${Math.round(v).toLocaleString()}` },
            { key: 'median_salary', label: 'Median Salary', format: (v) => `₱${v.toLocaleString()}` },
            { key: 'max_salary', label: 'Max Salary', format: (v) => `₱${v.toLocaleString()}` }
          ],
          summary: {
            'Total Employees': sgReport.overall.total_employees,
            'Overall Min Salary': `₱${sgReport.overall.min_salary.toLocaleString()}`,
            'Overall Avg Salary': `₱${Math.round(sgReport.overall.avg_salary).toLocaleString()}`,
            'Overall Max Salary': `₱${sgReport.overall.max_salary.toLocaleString()}`
          },
          filters: deptFilter || 'All Departments'
        })
        break
        
      case 'position-assignments':
        if (!posReport) {
          alert('Please generate the report first')
          return
        }
        filename = `Position_Assignments_${new Date().toISOString().split('T')[0]}.pdf`
        html = generateFormalReport({
          title: 'Position Assignments Report',
          subtitle: 'Position Allocation and Vacancy Status',
          data: posReport,
          columns: [
            { key: 'position_title', label: 'Position Title' },
            { key: 'department', label: 'Department' },
            { key: 'grade', label: 'SG', format: (v) => v ? `SG ${v}` : '—' },
            { key: 'monthly_salary', label: 'Monthly Salary', format: (v) => v ? `₱${v.toLocaleString()}` : '—' },
            { key: 'employee_count', label: 'Employees' },
            { key: 'active_count', label: 'Active' },
            { key: 'is_vacant', label: 'Status', format: (v) => v ? 'Vacant' : 'Filled' }
          ],
          summary: {
            'Total Positions': posReport.length,
            'Filled Positions': posReport.filter(p => !p.is_vacant).length,
            'Vacant Positions': posReport.filter(p => p.is_vacant).length,
            'Total Employees Assigned': posReport.reduce((s, p) => s + p.employee_count, 0)
          },
          filters: deptFilter || 'All Departments'
        })
        break
        
      case 'payroll-cost':
        if (!costReport) {
          alert('Please generate the report first')
          return
        }
        filename = `Payroll_Cost_${new Date().toISOString().split('T')[0]}.pdf`
        html = generateFormalReport({
          title: 'Payroll Cost Report',
          subtitle: 'Monthly Payroll Cost Analysis by Department',
          data: costReport.by_department,
          columns: [
            { key: 'department', label: 'Department' },
            { key: 'employee_count', label: 'Employees' },
            { key: 'total_monthly_cost', label: 'Monthly Cost', format: (v) => `₱${v.toLocaleString('en-PH', { minimumFractionDigits: 2 })}` },
            { key: 'avg_monthly_salary', label: 'Avg Salary', format: (v) => `₱${Math.round(v).toLocaleString()}` }
          ],
          summary: {
            'Grand Total Monthly Payroll Cost': `₱${costReport.grand_total_monthly.toLocaleString('en-PH', { minimumFractionDigits: 2 })}`,
            'Total Employees': costReport.by_department.reduce((s, d) => s + d.employee_count, 0)
          },
          filters: deptFilter || 'All Departments'
        })
        break
        
      case 'step-eligibility':
        if (!stepReport) {
          alert('Please generate the report first')
          return
        }
        filename = `Step_Eligibility_${new Date().toISOString().split('T')[0]}.pdf`
        html = generateFormalReport({
          title: 'Step Increment Eligibility Report',
          subtitle: 'Employees Eligible for Step Increments',
          data: stepReport,
          columns: [
            { key: 'emp_id', label: 'Employee ID' },
            { key: 'first_name', label: 'First Name' },
            { key: 'last_name', label: 'Last Name' },
            { key: 'department', label: 'Department' },
            { key: 'position_title', label: 'Position' },
            { key: 'grade', label: 'SG', format: (v) => `SG ${v}` },
            { key: 'current_step', label: 'Current Step' },
            { key: 'max_step', label: 'Max Step' },
            { key: 'steps_remaining', label: 'Steps Left' },
            { key: 'last_increment_date', label: 'Last Increment', format: (v) => v ? new Date(v).toLocaleDateString() : '—' }
          ],
          summary: {
            'Total Eligible Employees': stepReport.length,
            'Total Steps Available': stepReport.reduce((s, r) => s + r.steps_remaining, 0)
          },
          filters: deptFilter || 'All Departments'
        })
        break
        
      default:
        alert('No report selected')
        return
    }
    
    // Create a hidden iframe for printing
    const iframe = document.createElement('iframe')
    iframe.style.position = 'fixed'
    iframe.style.right = '0'
    iframe.style.bottom = '0'
    iframe.style.width = '0'
    iframe.style.height = '0'
    iframe.style.border = 'none'
    document.body.appendChild(iframe)
    
    const iframeDoc = iframe.contentWindow.document
    iframeDoc.open()
    iframeDoc.write(html)
    iframeDoc.close()
    
    // Wait for content to load then print
    iframe.onload = () => {
      setTimeout(() => {
        iframe.contentWindow.focus()
        iframe.contentWindow.print()
        
        // Clean up after printing
        setTimeout(() => {
          document.body.removeChild(iframe)
        }, 1000)
      }, 500)
    }
  }

  const loadSgReport = async () => {
    setSgLoading(true)
    try {
      const params = deptFilter ? `?department=${encodeURIComponent(deptFilter)}` : ''
      const data = await apiGet(`/reports/salary-distribution${params}`)
      setSgReport(data)
    } catch (err) { console.error(err) }
    setSgLoading(false)
  }

  const loadPosReport = async () => {
    setSgLoading(true)
    try {
      const params = deptFilter ? `?department=${encodeURIComponent(deptFilter)}` : ''
      const data = await apiGet(`/reports/position-assignments${params}`)
      setPosReport(data)
    } catch (err) { console.error(err) }
    setSgLoading(false)
  }

  const loadCostReport = async () => {
    setSgLoading(true)
    try {
      const params = deptFilter ? `?department=${encodeURIComponent(deptFilter)}` : ''
      const data = await apiGet(`/reports/payroll-cost${params}`)
      setCostReport(data)
    } catch (err) { console.error(err) }
    setSgLoading(false)
  }

  const loadStepReport = async () => {
    setSgLoading(true)
    try {
      const params = deptFilter ? `?department=${encodeURIComponent(deptFilter)}` : ''
      const data = await apiGet(`/reports/step-increment-eligibility${params}`)
      setStepReport(data)
    } catch (err) { console.error(err) }
    setSgLoading(false)
  }

  const tabs = [
    { id: 'payroll-register', label: 'Payroll Register' },
    { id: 'dtr-summary', label: 'DTR Summary' },
    { id: 'remittances', label: "Gov't Remittances" },
    { id: 'leave-utilization', label: 'Leave Utilization' },
    { id: 'salary-distribution', label: 'Salary Distribution' },
    { id: 'position-assignments', label: 'Position Assignments' },
    { id: 'payroll-cost', label: 'Payroll Cost' },
    { id: 'step-eligibility', label: 'Step Eligibility' },
  ]

  return (
    <>
      <PageGuide pageId="reports" />
      
      <div className="page-header">
        <div className="page-header-left">
          <h2>Reports Center</h2>
          <p>Generate and export PCGG HR reports</p>
        </div>
        <button className="btn btn-primary" onClick={printReport}>Print Report</button>
      </div>

      <div style={{ display: 'flex', gap: 4, marginBottom: 20, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, padding: 4 }}>
        {tabs.map(t => (
          <button key={t.id} onClick={() => setActiveTab(t.id)}
            style={{
              flex: 1, padding: '8px 12px', border: 'none', borderRadius: 6, cursor: 'pointer',
              fontWeight: activeTab === t.id ? 600 : 400,
              background: activeTab === t.id ? 'var(--primary)' : 'transparent',
              color: activeTab === t.id ? 'white' : 'var(--text-muted)',
              fontSize: 13, transition: 'all 0.15s',
            }}>
            {t.label}
          </button>
        ))}
      </div>

      {activeTab === 'payroll-register' && (
        <div className="card">
          <div className="card-header"><h3>Payroll Register — All Periods</h3></div>
          <div className="table-wrapper">
            <table>
              <thead><tr><th>Payroll ID</th><th>Employee</th><th>Department</th><th>Period</th><th>Basic Pay</th><th>Allowances</th><th>Deductions</th><th>Net Pay</th><th>Status</th></tr></thead>
              <tbody>
                {payrolls.map(p => {
                  const totalAllow = Object.values(p.allowances || {}).reduce((s, v) => s + v, 0)
                  const totalDed = Object.values(p.deductions || {}).reduce((s, v) => s + v, 0)
                  return (
                    <tr key={p.payroll_id}>
                      <td><code style={{ fontSize: 11 }}>{p.payroll_id}</code></td>
                      <td>{getEmpName(p.emp_id)}</td>
                      <td style={{ fontSize: 12 }}>{getEmpDept(p.emp_id)}</td>
                      <td style={{ fontSize: 12 }}>{p.period_start}</td>
                      <td>₱{parseFloat(p.basic_pay).toLocaleString()}</td>
                      <td style={{ color: 'var(--success)' }}>₱{totalAllow.toLocaleString()}</td>
                      <td style={{ color: 'var(--danger)' }}>₱{totalDed.toLocaleString()}</td>
                      <td style={{ fontWeight: 700 }}>₱{parseFloat(p.net_pay).toLocaleString()}</td>
                      <td><span className={`badge badge-${p.status === 'Released' ? 'success' : 'warning'}`}>{p.status}</span></td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot>
                <tr style={{ background: 'var(--surface2)', fontWeight: 700 }}>
                  <td colSpan="7" style={{ textAlign: 'right', padding: '12px 14px' }}>Grand Total Net Pay:</td>
                  <td style={{ padding: '12px 14px', color: 'var(--primary)', fontSize: 15 }}>₱{payrolls.reduce((s, p) => s + parseFloat(p.net_pay || 0), 0).toLocaleString()}</td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'dtr-summary' && (
        <div className="card">
          <div className="card-header"><h3>DTR Summary — {new Date().toLocaleString('default', { month: 'long', year: 'numeric' })}</h3></div>
          <div className="table-wrapper">
            <table>
              <thead><tr><th>Employee</th><th>Department</th><th>Days Present</th><th>Late</th><th>Absent</th><th>DTR Link</th></tr></thead>
              <tbody>
                {dtrData.map(({ emp: e, att }) => (
                  <tr key={e.emp_id}>
                    <td><div style={{ fontWeight: 500 }}>{e.first_name} {e.last_name}</div><div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{e.emp_id}</div></td>
                    <td>{e.department}</td>
                    <td style={{ color: 'var(--success)', fontWeight: 600 }}>{att.filter(a => a.status === 'Present').length}</td>
                    <td style={{ color: 'var(--warning)', fontWeight: 600 }}>{att.filter(a => a.status === 'Late').length}</td>
                    <td style={{ color: 'var(--danger)', fontWeight: 600 }}>{att.filter(a => a.status === 'Absent').length}</td>
                    <td><a href={`/attendance/dtr/${e.emp_id}/${att.length > 0 ? att[0].date.substring(0, 7) : '2026-04'}`} className="btn btn-secondary btn-sm">View DTR</a></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'remittances' && (
        <div className="card">
          <div className="card-header"><h3>Government Remittances Summary</h3></div>
          <div className="card-body">
            <div className="stat-grid">
              <div className="stat-card"><div className="stat-card-header"><div className="stat-card-label">SSS Total Contributions</div></div><div className="stat-card-value">{'₱'}{remittances.sss.toLocaleString()}</div></div>
              <div className="stat-card"><div className="stat-card-header"><div className="stat-card-label">PhilHealth Contributions</div></div><div className="stat-card-value">{'₱'}{remittances.philhealth.toLocaleString()}</div></div>
              <div className="stat-card"><div className="stat-card-header"><div className="stat-card-label">Pag-IBIG Contributions</div></div><div className="stat-card-value">{'₱'}{remittances.pagibig.toLocaleString()}</div></div>
              <div className="stat-card"><div className="stat-card-header"><div className="stat-card-label">BIR Withholding Tax</div></div><div className="stat-card-value">{'₱'}{remittances.tax.toLocaleString()}</div></div>
            </div>

            <div className="card mt-16">
              <div className="card-header"><h3>Per-Employee Remittance Breakdown</h3></div>
              <div className="table-wrapper">
                <table>
                  <thead><tr><th>Employee</th><th>SSS</th><th>PhilHealth</th><th>Pag-IBIG</th><th>Withholding Tax</th><th>Total</th></tr></thead>
                  <tbody>
                    {released.reduce((acc, p) => {
                      const prev = acc.find(a => a.emp_id === p.emp_id)
                      if (prev) {
                        prev.sss += p.deductions.sss || 0
                        prev.ph += p.deductions.philhealth || 0
                        prev.pi += p.deductions.pagibig || 0
                        prev.tax += p.deductions.tax || 0
                      } else {
                        acc.push({ emp_id: p.emp_id, sss: p.deductions.sss || 0, ph: p.deductions.philhealth || 0, pi: p.deductions.pagibig || 0, tax: p.deductions.tax || 0 })
                      }
                      return acc
                    }, []).map((r, index) => (
                      <tr key={`remit-${r.emp_id}-${index}`}>
                        <td><div style={{ fontWeight: 500 }}>{getEmpName(r.emp_id)}</div><div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{r.emp_id}</div></td>
                        <td>₱{r.sss.toLocaleString()}</td>
                        <td>₱{r.ph.toLocaleString()}</td>
                        <td>₱{r.pi.toLocaleString()}</td>
                        <td>₱{r.tax.toLocaleString()}</td>
                        <td style={{ fontWeight: 700 }}>₱{(r.sss + r.ph + r.pi + r.tax).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'leave-utilization' && (
        <div className="card">
          <div className="card-header"><h3>Leave Utilization Report</h3></div>
          <div className="table-wrapper">
            <table>
              <thead><tr><th>Employee</th><th>Department</th><th>VL Balance</th><th>VL Used</th><th>SL Balance</th><th>SL Used</th><th>Total Days Used</th></tr></thead>
              <tbody>
                {leaveByEmp.map(({ emp, vlUsed, slUsed }, index) => (
                  <tr key={`leave-${emp.emp_id}-${index}`}>
                    <td><div style={{ fontWeight: 500 }}>{emp.first_name} {emp.last_name}</div><div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{emp.emp_id}</div></td>
                    <td>{emp.department}</td>
                    <td style={{ color: 'var(--info)' }}>{parseFloat(emp.leave_balances?.vacation_leave ?? 0)}</td>
                    <td>{parseFloat(vlUsed) || 0}</td>
                    <td style={{ color: 'var(--success)' }}>{parseFloat(emp.leave_balances?.sick_leave ?? 0)}</td>
                    <td>{parseFloat(slUsed) || 0}</td>
                    <td style={{ fontWeight: 700 }}>{parseFloat(vlUsed) + parseFloat(slUsed)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'salary-distribution' && (
        <div className="card">
          <div className="card-header">
            <h3>Salary Distribution Report</h3>
            <div style={{ display: 'flex', gap: 8 }}>
              <input placeholder="Filter by department..." value={deptFilter} onChange={e => setDeptFilter(e.target.value)} style={{ padding: '6px 10px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 13 }} />
              <button className="btn btn-primary btn-sm" onClick={loadSgReport} disabled={sgLoading}>
                {sgLoading ? 'Loading...' : 'Generate'}
              </button>
              {sgReport && <button className="btn btn-secondary btn-sm" onClick={() => exportCSV(sgReport.by_grade, 'salary-distribution.csv')}>Export CSV</button>}
            </div>
          </div>
          {sgReport && (
            <div className="card-body">
              <div className="stat-grid" style={{ gridTemplateColumns: 'repeat(4,1fr)', marginBottom: 16 }}>
                <div className="stat-card"><div className="stat-card-label">Total Employees</div><div className="stat-card-value">{sgReport.overall.total_employees}</div></div>
                <div className="stat-card"><div className="stat-card-label">Min Salary</div><div className="stat-card-value">₱{sgReport.overall.min_salary.toLocaleString()}</div></div>
                <div className="stat-card"><div className="stat-card-label">Avg Salary</div><div className="stat-card-value">₱{Math.round(sgReport.overall.avg_salary).toLocaleString()}</div></div>
                <div className="stat-card"><div className="stat-card-label">Max Salary</div><div className="stat-card-value">₱{sgReport.overall.max_salary.toLocaleString()}</div></div>
              </div>
              <div className="table-wrapper">
                <table>
                  <thead><tr><th>Salary Grade</th><th>Employees</th><th>Min Salary</th><th>Avg Salary</th><th>Median Salary</th><th>Max Salary</th></tr></thead>
                  <tbody>
                    {sgReport.by_grade.map((r, index) => (
                      <tr key={`sg-${r.grade}-${index}`}>
                        <td><strong>SG {r.grade}</strong></td>
                        <td>{r.employee_count}</td>
                        <td>₱{r.min_salary.toLocaleString()}</td>
                        <td>₱{Math.round(r.avg_salary).toLocaleString()}</td>
                        <td>₱{r.median_salary.toLocaleString()}</td>
                        <td>₱{r.max_salary.toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          {!sgReport && <div className="card-body" style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>Click "Generate" to load the report.</div>}
        </div>
      )}

      {activeTab === 'position-assignments' && (
        <div className="card">
          <div className="card-header">
            <h3>Position Assignments Report</h3>
            <div style={{ display: 'flex', gap: 8 }}>
              <input placeholder="Filter by department..." value={deptFilter} onChange={e => setDeptFilter(e.target.value)} style={{ padding: '6px 10px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 13 }} />
              <button className="btn btn-primary btn-sm" onClick={loadPosReport} disabled={sgLoading}>
                {sgLoading ? 'Loading...' : 'Generate'}
              </button>
              {posReport && <button className="btn btn-secondary btn-sm" onClick={() => exportCSV(posReport, 'position-assignments.csv')}>Export CSV</button>}
            </div>
          </div>
          {posReport && (
            <div className="table-wrapper">
              <table>
                <thead><tr><th>Position</th><th>Department</th><th>SG</th><th>Monthly Salary</th><th>Employees</th><th>Active</th><th>Status</th></tr></thead>
                <tbody>
                  {posReport.map((r, index) => (
                    <tr key={`pos-${r.position_id}-${index}`}>
                      <td style={{ fontWeight: 500 }}>{r.position_title}</td>
                      <td>{r.department || '—'}</td>
                      <td>{r.grade ? `SG ${r.grade}` : '—'}</td>
                      <td>{r.monthly_salary ? `₱${r.monthly_salary.toLocaleString()}` : '—'}</td>
                      <td>{r.employee_count}</td>
                      <td>{r.active_count}</td>
                      <td>{r.is_vacant ? <span className="badge badge-default">Vacant</span> : <span className="badge badge-success">Filled</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {!posReport && <div className="card-body" style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>Click "Generate" to load the report.</div>}
        </div>
      )}

      {activeTab === 'payroll-cost' && (
        <div className="card">
          <div className="card-header">
            <h3>Payroll Cost Report</h3>
            <div style={{ display: 'flex', gap: 8 }}>
              <input placeholder="Filter by department..." value={deptFilter} onChange={e => setDeptFilter(e.target.value)} style={{ padding: '6px 10px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 13 }} />
              <button className="btn btn-primary btn-sm" onClick={loadCostReport} disabled={sgLoading}>
                {sgLoading ? 'Loading...' : 'Generate'}
              </button>
              {costReport && <button className="btn btn-secondary btn-sm" onClick={() => exportCSV(costReport.by_department, 'payroll-cost-by-dept.csv')}>Export CSV</button>}
            </div>
          </div>
          {costReport && (
            <div className="card-body">
              <div style={{ marginBottom: 16, padding: '12px 16px', background: 'var(--surface2)', borderRadius: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontWeight: 600 }}>Grand Total Monthly Payroll Cost:</span>
                <span style={{ fontSize: 20, fontWeight: 700, color: 'var(--primary)' }}>₱{costReport.grand_total_monthly.toLocaleString('en-PH', { minimumFractionDigits: 2 })}</span>
              </div>
              <div className="grid-2" style={{ gap: 16 }}>
                <div>
                  <h4 style={{ marginBottom: 8, fontSize: 13, fontWeight: 600 }}>By Department</h4>
                  <div className="table-wrapper">
                    <table>
                      <thead><tr><th>Department</th><th>Employees</th><th>Monthly Cost</th><th>Avg Salary</th></tr></thead>
                      <tbody>
                        {costReport.by_department.map((r, index) => (
                          <tr key={`dept-${r.department}-${index}`}>
                            <td>{r.department}</td>
                            <td>{r.employee_count}</td>
                            <td style={{ fontWeight: 600 }}>₱{r.total_monthly_cost.toLocaleString('en-PH', { minimumFractionDigits: 2 })}</td>
                            <td>₱{Math.round(r.avg_monthly_salary).toLocaleString()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
                <div>
                  <h4 style={{ marginBottom: 8, fontSize: 13, fontWeight: 600 }}>By Salary Grade</h4>
                  <div className="table-wrapper">
                    <table>
                      <thead><tr><th>Grade</th><th>Employees</th><th>Monthly Cost</th></tr></thead>
                      <tbody>
                        {costReport.by_grade.map((r, index) => (
                          <tr key={`grade-${r.grade}-${index}`}>
                            <td><strong>SG {r.grade}</strong></td>
                            <td>{r.employee_count}</td>
                            <td style={{ fontWeight: 600 }}>₱{r.total_monthly_cost.toLocaleString('en-PH', { minimumFractionDigits: 2 })}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          )}
          {!costReport && <div className="card-body" style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>Click "Generate" to load the report.</div>}
        </div>
      )}

      {activeTab === 'step-eligibility' && (
        <div className="card">
          <div className="card-header">
            <h3>Step Increment Eligibility Report</h3>
            <div style={{ display: 'flex', gap: 8 }}>
              <input placeholder="Filter by department..." value={deptFilter} onChange={e => setDeptFilter(e.target.value)} style={{ padding: '6px 10px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 13 }} />
              <button className="btn btn-primary btn-sm" onClick={loadStepReport} disabled={sgLoading}>
                {sgLoading ? 'Loading...' : 'Generate'}
              </button>
              {stepReport && <button className="btn btn-secondary btn-sm" onClick={() => exportCSV(stepReport, 'step-eligibility.csv')}>Export CSV</button>}
            </div>
          </div>
          {stepReport && (
            <div className="table-wrapper">
              <table>
                <thead><tr><th>Employee</th><th>Department</th><th>Position</th><th>SG</th><th>Current Step</th><th>Max Step</th><th>Steps Left</th><th>Last Increment</th></tr></thead>
                <tbody>
                  {stepReport.map((r, index) => (
                    <tr key={`step-${r.emp_id}-${index}`}>
                      <td><div style={{ fontWeight: 500 }}>{r.first_name} {r.last_name}</div><div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{r.emp_id}</div></td>
                      <td>{r.department}</td>
                      <td style={{ fontSize: 12 }}>{r.position_title || '—'}</td>
                      <td>SG {r.grade}</td>
                      <td style={{ textAlign: 'center' }}>{r.current_step}</td>
                      <td style={{ textAlign: 'center', color: 'var(--text-muted)' }}>{r.max_step}</td>
                      <td style={{ textAlign: 'center' }}><span className="badge badge-success">{r.steps_remaining}</span></td>
                      <td style={{ fontSize: 12, color: 'var(--text-muted)' }}>{r.last_increment_date ? new Date(r.last_increment_date).toLocaleDateString() : '—'}</td>
                    </tr>
                  ))}
                  {stepReport.length === 0 && <tr><td colSpan="8" style={{ textAlign: 'center', padding: 32, color: 'var(--text-muted)' }}>All employees are at maximum step.</td></tr>}
                </tbody>
              </table>
            </div>
          )}
          {!stepReport && <div className="card-body" style={{ textAlign: 'center', padding: 40, color: 'var(--text-muted)' }}>Click "Generate" to load the report.</div>}
        </div>
      )}
    </>
  )
}
