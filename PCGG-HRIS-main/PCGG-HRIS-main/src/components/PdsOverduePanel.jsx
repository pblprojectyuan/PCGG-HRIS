import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiGet } from '../utils/api'
import { usePdsCompliance } from '../context/PdsComplianceContext'
import Pagination from './Pagination'
import { formatComplianceDeadline, isPdsComplianceResponse } from '../modules/compliance-records/document-rules'
import './PdsCompliance.css'

export default function PdsOverduePanel() {
  const { version } = usePdsCompliance()
  const [page, setPage] = useState(1)
  const [retry, setRetry] = useState(0)
  const [state, setState] = useState({ status: 'loading', data: null })
  useEffect(() => {
    let cancelled = false
    setState({ status: 'loading', data: null })
    apiGet(`/documents/compliance/overdue?page=${page}`).then(data => {
      if (!data || !Array.isArray(data.rows) || !Number.isInteger(data.total) || data.total < 0 ||
        !Number.isInteger(data.page) || data.page < 1 || data.per_page !== 10 ||
        !data.rows.every(row => isPdsComplianceResponse(row) && row.status === 'overdue')) {
        throw new Error('Unexpected overdue PDS response.')
      }
      if (!cancelled) setState({ status: 'ready', data })
    }).catch(error => {
      console.error('Overdue PDS follow-up load failed:', error)
      if (!cancelled) setState({ status: 'error', data: null })
    })
    return () => { cancelled = true }
  }, [page, retry, version])

  return <section className="card pds-overdue-panel" aria-label="Overdue PDS follow-up">
    <div className="card-header"><h3>Overdue PDS supporting documents</h3>
      {state.status === 'ready' && <span className={`badge ${state.data.total ? 'badge-danger' : 'badge-success'}`}>{state.data.total} overdue</span>}
    </div>
    <div className="card-body">
      {state.status === 'loading' && <p role="status">Loading overdue employees...</p>}
      {state.status === 'error' && <div role="alert"><p>Overdue PDS follow-up could not be loaded.</p>
        <button type="button" className="btn btn-secondary" onClick={() => setRetry(value => value + 1)}>Retry overdue follow-up</button></div>}
      {state.status === 'ready' && (state.data.total === 0 ? <p>No active employees have overdue supporting documents.</p> : <>
        <p>These employees missed the 3-working-day deadline. Late uploads remain allowed.</p>
        <div className="table-wrapper"><table>
          <thead><tr><th scope="col">Employee</th><th scope="col">Deadline (Philippine time)</th><th scope="col">Missing requirements</th><th scope="col">Action</th></tr></thead>
          <tbody>{state.data.rows.map(employee => <tr key={employee.emp_id}>
            <td><strong>{employee.employee_name}</strong><br />{employee.emp_id}</td>
            <td><span className="badge badge-danger">Overdue</span><br />{formatComplianceDeadline(employee.due_at)}</td>
            <td>{employee.sections.filter(section => section.missing_entries.length).map(section =>
              <p key={section.slot}>{section.name}: {section.missing_entries.length} missing</p>)}</td>
            <td><Link className="btn btn-secondary" to={`/employees/${encodeURIComponent(employee.emp_id)}?tab=documents`}>Review documents</Link></td>
          </tr>)}</tbody>
        </table></div>
        <Pagination currentPage={state.data.page} totalItems={state.data.total} itemsPerPage={state.data.per_page} onPageChange={setPage} />
      </>)}
    </div>
  </section>
}
