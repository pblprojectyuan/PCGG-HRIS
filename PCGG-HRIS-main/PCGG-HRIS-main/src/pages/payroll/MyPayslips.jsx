import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiGet, formatDate } from '../../utils/api'
import useReconnectVersion from '../../hooks/useReconnectVersion'

export default function MyPayslips() {
  const reconnectVersion = useReconnectVersion()
  const [records, setRecords] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    apiGet('/payroll/mine')
      .then(data => { if (active) { setRecords(data); setError('') } })
      .catch(err => { if (active) setError(`Unable to load your payslips: ${err.message}`) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [reconnectVersion])

  return <>
    <div className="page-header">
      <div className="page-header-left"><h2>My Payslips</h2><p>Your released payslips, including archived records.</p></div>
    </div>
    {error && <p role="alert">{error}</p>}
    <div className="card"><div className="table-wrapper">
      <table>
        <thead><tr><th>Period</th><th>Net Pay</th><th>Record</th><th>Actions</th></tr></thead>
        <tbody>
          {records.map(record => <tr key={record.payroll_id}>
            <td>{formatDate(record.period_start)} – {formatDate(record.period_end)}</td>
            <td>₱{Number(record.adjusted_net_pay ?? record.net_pay).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
            <td>{record.is_archived ? 'Archived' : 'Current'}</td>
            <td><Link className="btn btn-secondary btn-sm" to={`/my-payslips/${encodeURIComponent(record.payroll_id)}`}>View payslip</Link></td>
          </tr>)}
          {!records.length && <tr><td colSpan="4">{loading ? 'Loading payslips...' : error ? 'Payslips could not be loaded.' : 'No released payslips found.'}</td></tr>}
        </tbody>
      </table>
    </div></div>
  </>
}
