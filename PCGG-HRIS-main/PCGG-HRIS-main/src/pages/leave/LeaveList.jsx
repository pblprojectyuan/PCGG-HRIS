import { useState, useEffect } from 'react'
import { useData } from '../../context/DataContext'
import { useAuth } from '../../context/AuthContext'
import { generateLeaveForm } from '../../utils/printTemplates'
import PageGuide from '../../components/PageGuide'
import { useModal } from '../../components/AppModals'
import Pagination from '../../components/Pagination'

const LEAVE_TYPES = [
  'Vacation Leave','Mandatory/Forced Leave','Sick Leave','Maternity Leave','Paternity Leave',
  'Special Privilege Leave','Solo Parent Leave','Study Leave','10-Day VAWC Leave',
  'Rehabilitation Privilege','Special Leave Benefits for Women','Special Emergency (Calamity) Leave',
  'Adoption Leave','Others'
]
const VL_TYPES = ['Vacation Leave','Mandatory/Forced Leave','Special Privilege Leave','Solo Parent Leave','10-Day VAWC Leave','Rehabilitation Privilege','Special Emergency (Calamity) Leave','Adoption Leave']
const SL_TYPES = ['Sick Leave','Special Leave Benefits for Women']

function LeaveDetails6B({ leaveType, details, onChange, viewing=false }) {
  const set = (k,v) => onChange({...details,[k]:v})
  if (!leaveType || leaveType === 'Others' || leaveType === 'Maternity Leave' || leaveType === 'Paternity Leave') return null
  if (['Vacation Leave','Special Privilege Leave','Mandatory/Forced Leave'].includes(leaveType)) return (
    <div className="form-group full-width" style={{background:'var(--bg-secondary)',padding:12,borderRadius:8}}>
      <label style={{fontWeight:600}}>6.B In case of Vacation/Special Privilege Leave</label>
      <div style={{display:'flex',gap:16,marginTop:8}}>
        {['Within the Philippines','Abroad'].map(opt=>(
          <label key={opt} style={{display:'flex',alignItems:'center',gap:6,cursor:'pointer'}}>
            <input type="radio" name="vac_where" value={opt} checked={details?.vacation_where===opt} onChange={()=>set('vacation_where',opt)} disabled={viewing}/>
            {opt}
          </label>
        ))}
      </div>
      {details?.vacation_where&&<input style={{marginTop:8,width:'100%'}} value={details.vacation_where_text||''} onChange={e=>set('vacation_where_text',e.target.value)} placeholder={details.vacation_where==='Abroad'?'Specify country/destination':'Specify place'} readOnly={viewing}/>}
    </div>
  )
  if (leaveType==='Sick Leave') return (
    <div className="form-group full-width" style={{background:'var(--bg-secondary)',padding:12,borderRadius:8}}>
      <label style={{fontWeight:600}}>6.B In case of Sick Leave</label>
      <div style={{display:'flex',gap:16,marginTop:8}}>
        {['In Hospital','Out Patient'].map(opt=>(
          <label key={opt} style={{display:'flex',alignItems:'center',gap:6,cursor:'pointer'}}>
            <input type="radio" name="sick_type" value={opt} checked={details?.sick_type===opt} onChange={()=>set('sick_type',opt)} disabled={viewing}/>
            {opt}
          </label>
        ))}
      </div>
      {details?.sick_type&&<input style={{marginTop:8,width:'100%'}} value={details.sick_illness||''} onChange={e=>set('sick_illness',e.target.value)} placeholder="Specify illness/disease" readOnly={viewing}/>}
    </div>
  )
  if (leaveType==='Special Leave Benefits for Women') return (
    <div className="form-group full-width" style={{background:'var(--bg-secondary)',padding:12,borderRadius:8}}>
      <label style={{fontWeight:600}}>6.B In case of Special Leave Benefits for Women</label>
      <textarea style={{marginTop:8,width:'100%'}} value={details?.women_illness||''} onChange={e=>set('women_illness',e.target.value)} placeholder="Specify illness/disease" readOnly={viewing}/>
    </div>
  )
  if (leaveType==='Study Leave') return (
    <div className="form-group full-width" style={{background:'var(--bg-secondary)',padding:12,borderRadius:8}}>
      <label style={{fontWeight:600}}>6.B In case of Study Leave</label>
      <div style={{display:'flex',gap:16,marginTop:8}}>
        {["Completion of Master's Degree",'BAR/Board Examination Review'].map(opt=>(
          <label key={opt} style={{display:'flex',alignItems:'center',gap:6,cursor:'pointer'}}>
            <input type="radio" name="study_type" value={opt} checked={details?.study_type===opt} onChange={()=>set('study_type',opt)} disabled={viewing}/>
            {opt}
          </label>
        ))}
      </div>
    </div>
  )
  if (['Solo Parent Leave','10-Day VAWC Leave','Rehabilitation Privilege','Special Emergency (Calamity) Leave','Adoption Leave'].includes(leaveType)) return (
    <div className="form-group full-width" style={{background:'var(--bg-secondary)',padding:12,borderRadius:8}}>
      <label style={{fontWeight:600}}>6.B Other purpose</label>
      <div style={{display:'flex',gap:16,marginTop:8}}>
        {['Monetization of Leave Credits','Terminal Leave'].map(opt=>(
          <label key={opt} style={{display:'flex',alignItems:'center',gap:6,cursor:'pointer'}}>
            <input type="radio" name="other_purpose" value={opt} checked={details?.other_purpose===opt} onChange={()=>set('other_purpose',opt)} disabled={viewing}/>
            {opt}
          </label>
        ))}
      </div>
    </div>
  )
  return null
}

function exportLeaveForm(l, empName) {
  const html = generateLeaveForm(l, empName)
  const w = window.open('','_blank')
  w.document.write(html)
  w.document.close()
  setTimeout(()=>w.print(),500)
}

function LeaveModal({ onClose, onSave, empId, employees }) {
  const emp = employees.find(e=>e.emp_id===empId)||{}
  const today = new Date().toISOString().split('T')[0]
  const [form, setForm] = useState({
    leave_type:'Vacation Leave', start_date:'', end_date:'', reason:'',
    leave_details:{}, commutation:'Not Requested',
  })
  const [medCertFile, setMedCertFile] = useState(null) // { name, size, dataUrl }
  const set = (k,v) => setForm(f=>({...f,[k]:v}))
  const { modal, showAlert } = useModal()

  const isMedCertType = ['Sick Leave', 'Special Leave Benefits for Women'].includes(form.leave_type)

  const handleMedCertChange = (e) => {
    const file = e.target.files[0]
    if (!file) { setMedCertFile(null); return }
    // Limit to 5MB
    if (file.size > 5 * 1024 * 1024) {
      showAlert('File is too large. Maximum size is 5MB.', 'File Too Large')
      e.target.value = ''
      return
    }
    const reader = new FileReader()
    reader.onload = (ev) => {
      setMedCertFile({ name: file.name, size: file.size, dataUrl: ev.target.result })
    }
    reader.readAsDataURL(file)
  }

  // Compute available balance accounting for pending leaves
  const vlBalance = emp.leave_balances?.vacation_leave ?? 0
  const slBalance = emp.leave_balances?.sick_leave ?? 0

  const calcDays = () => {
    if (!form.start_date||!form.end_date) return 0
    let count=0,cur=new Date(form.start_date)
    const end=new Date(form.end_date)
    while(cur<=end){const d=cur.getDay();if(d!==0&&d!==6)count++;cur.setDate(cur.getDate()+1)}
    return count
  }

  const days = calcDays()
  const isVLType = VL_TYPES.includes(form.leave_type)
  const isSLType = SL_TYPES.includes(form.leave_type)
  const relevantBalance = isVLType ? vlBalance : isSLType ? slBalance : null
  const willExceedBalance = relevantBalance !== null && days > relevantBalance

  const handleSubmit = (e) => {
    e.preventDefault()
    if(days===0){
      showAlert('Invalid date range or weekend-only selection. Please choose a valid date range that includes at least one working day.', 'Invalid Date Range')
      return
    }
    // Warn if exceeding balance — allow filing but flag as potential LWOP
    if (willExceedBalance) {
      showAlert(
        `You are requesting ${days} day(s) but only have ${relevantBalance} day(s) of ${form.leave_type} remaining. ` +
        `The excess ${days - relevantBalance} day(s) will be treated as Leave Without Pay (LWOP) unless HR approves otherwise.`,
        'Insufficient Leave Credits'
      )
      // Still allow filing — HR will decide on approval
    }
    onSave({
      emp_id:empId,
      office_department:emp.department||'', position_at_filing:emp.position||'', salary_at_filing:emp.salary||0,
      ...form,
      leave_details: {
        ...form.leave_details,
        ...(medCertFile ? { med_cert: { name: medCertFile.name, size: medCertFile.size, dataUrl: medCertFile.dataUrl } } : {})
      },
      days, status:'Pending', date_filed:today,
      approved_by:null, approved_date:null, hr_action:null,
    })
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      {modal}
      <div className="modal" style={{maxWidth:680}} onClick={e=>e.stopPropagation()}>
        <div className="modal-header"><h3>File Leave Application (CS Form No. 6)</h3><button className="close-btn" onClick={onClose}>✕</button></div>
        <form onSubmit={handleSubmit}>
          <div className="modal-body">
            <div style={{background:'var(--bg-secondary)',padding:12,borderRadius:8,marginBottom:12}}>
              <p style={{fontWeight:600,marginBottom:6,fontSize:12}}>Applicant Information (Pre-filled)</p>
              <div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:8,fontSize:12}}>
                <div><span style={{color:'var(--text-muted)'}}>Office/Dept:</span><br/><strong>{emp.department||'—'}</strong></div>
                <div><span style={{color:'var(--text-muted)'}}>Position:</span><br/><strong>{emp.position||'—'}</strong></div>
                <div><span style={{color:'var(--text-muted)'}}>Salary:</span><br/><strong>₱{(emp.salary||0).toLocaleString()}</strong></div>
              </div>
            </div>

            {/* Leave balance display */}
            <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8,marginBottom:12}}>
              <div style={{padding:'10px 14px',background:'var(--info-bg)',borderRadius:8,fontSize:12}}>
                <div style={{color:'var(--info)',fontWeight:600,textTransform:'uppercase',letterSpacing:'0.05em',marginBottom:2}}>Vacation Leave Balance</div>
                <div style={{fontSize:20,fontWeight:700,color:'var(--info)'}}>{vlBalance} <span style={{fontSize:11,fontWeight:400}}>days</span></div>
              </div>
              <div style={{padding:'10px 14px',background:'var(--success-bg)',borderRadius:8,fontSize:12}}>
                <div style={{color:'var(--success)',fontWeight:600,textTransform:'uppercase',letterSpacing:'0.05em',marginBottom:2}}>Sick Leave Balance</div>
                <div style={{fontSize:20,fontWeight:700,color:'var(--success)'}}>{slBalance} <span style={{fontSize:11,fontWeight:400}}>days</span></div>
              </div>
            </div>

            <div className="form-grid">
              <div className="form-group full-width">
                <label>6.A Type of Leave to be Availed Of</label>
                <select value={form.leave_type} onChange={e=>{
                  set('leave_type',e.target.value)
                  // Clear med cert if switching away from a type that requires it
                  if (!['Sick Leave','Special Leave Benefits for Women'].includes(e.target.value)) {
                    setMedCertFile(null)
                  }
                }}>
                  {LEAVE_TYPES.map(t=><option key={t}>{t}</option>)}
                </select>
              </div>
              <LeaveDetails6B leaveType={form.leave_type} details={form.leave_details} onChange={d=>set('leave_details',d)}/>
              {form.leave_type==='Others'&&(
                <div className="form-group full-width">
                  <label>6.A Others — Please Specify</label>
                  <input value={form.leave_details?.others_specify||''} onChange={e=>set('leave_details',{...form.leave_details,others_specify:e.target.value})} placeholder="Specify leave type"/>
                </div>
              )}
              <div className="form-group"><label>6.C Start Date</label><input type="date" value={form.start_date} min={today} onChange={e=>set('start_date',e.target.value)} required/></div>
              <div className="form-group"><label>End Date</label><input type="date" value={form.end_date} min={form.start_date||today} onChange={e=>set('end_date',e.target.value)} required/></div>
              {form.start_date&&form.end_date&&(
                <div className="form-group full-width">
                  <div className={`alert ${willExceedBalance ? 'alert-danger' : 'alert-info'}`}>
                    <strong>Working days requested: {days}</strong>
                    {willExceedBalance && (
                      <span style={{marginLeft:8}}>
                        ⚠ Exceeds balance by {days - relevantBalance} day(s) — excess will be LWOP
                      </span>
                    )}
                    <span style={{color:'var(--text-muted)',marginLeft:8,fontSize:12}}>({form.start_date} – {form.end_date})</span>
                  </div>
                </div>
              )}
              <div className="form-group full-width">
                <label>6.D Commutation</label>
                <div style={{display:'flex',gap:20,marginTop:4}}>
                  {['Not Requested','Requested'].map(opt=>(
                    <label key={opt} style={{display:'flex',alignItems:'center',gap:6,cursor:'pointer'}}>
                      <input type="radio" name="commutation" value={opt} checked={form.commutation===opt} onChange={()=>set('commutation',opt)}/>{opt}
                    </label>
                  ))}
                </div>
              </div>
              <div className="form-group full-width"><label>Reason / Purpose</label><textarea value={form.reason} onChange={e=>set('reason',e.target.value)} placeholder="Brief reason for leave..." required/></div>
              {isMedCertType && (
                <div className="form-group full-width">
                  <label>
                    Medical Certificate
                    {form.leave_type === 'Sick Leave' && <span style={{color:'var(--danger)',marginLeft:4,fontSize:11}}>*Required for absences of 5+ days</span>}
                  </label>
                  <div style={{border:'1px dashed var(--border)',borderRadius:8,padding:12,background:'var(--bg-secondary)'}}>
                    {medCertFile ? (
                      <div style={{display:'flex',alignItems:'center',gap:10}}>
                        <div style={{width:36,height:36,borderRadius:6,background:'#dbeafe',display:'flex',alignItems:'center',justifyContent:'center',flexShrink:0}}>
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1d4ed8" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                        </div>
                        <div style={{flex:1,minWidth:0}}>
                          <div style={{fontWeight:500,fontSize:13,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{medCertFile.name}</div>
                          <div style={{fontSize:11,color:'var(--text-muted)'}}>{(medCertFile.size/1024).toFixed(1)} KB</div>
                        </div>
                        <button type="button" className="btn btn-danger btn-sm" onClick={()=>setMedCertFile(null)}>Remove</button>
                      </div>
                    ) : (
                      <label style={{display:'flex',flexDirection:'column',alignItems:'center',gap:6,cursor:'pointer',padding:'8px 0'}}>
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" strokeWidth="1.5"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                        <span style={{fontSize:13,color:'var(--text-muted)'}}>Click to attach medical certificate</span>
                        <span style={{fontSize:11,color:'var(--text-muted)'}}>PDF, JPG, PNG — max 5MB</span>
                        <input type="file" accept=".pdf,.jpg,.jpeg,.png" onChange={handleMedCertChange} style={{display:'none'}}/>
                      </label>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary">Submit Application</button>
          </div>
        </form>
      </div>
    </div>
  )
}

function ProcessModal({ leave, onClose, onSave, empName, empData }) {
  const vl = empData?.leave_balances?.vacation_leave||0
  const sl = empData?.leave_balances?.sick_leave||0
  const isVL = VL_TYPES.includes(leave.leave_type)
  const isSL = SL_TYPES.includes(leave.leave_type)
  const today = new Date().toISOString().split('T')[0]
  
  // Calculate correct days with/without pay
  const availableBalance = isVL ? vl : isSL ? sl : leave.days
  const daysWithPay = Math.min(leave.days, availableBalance)
  const daysWithoutPay = Math.max(0, leave.days - availableBalance)
  
  const [hr, setHr] = useState({
    as_of_date: today,
    vl_earned: vl, vl_less: isVL?leave.days:0, vl_balance: isVL?Math.max(0,vl-leave.days):vl,
    sl_earned: sl, sl_less: isSL?leave.days:0, sl_balance: isSL?Math.max(0,sl-leave.days):sl,
    recommendation:'For approval',
    approved_days_with_pay: daysWithPay, 
    approved_days_without_pay: daysWithoutPay, 
    approved_days_others:0, 
    approved_days_others_specify:'',
    disapproval_reason:''
  })
  const set = (k,v) => setHr(h=>{
    const n={...h,[k]:v}
    if(k==='vl_less') n.vl_balance=Math.max(0,(n.vl_earned||0)-(parseFloat(v)||0))
    if(k==='sl_less') n.sl_balance=Math.max(0,(n.sl_earned||0)-(parseFloat(v)||0))
    if(k==='vl_earned') n.vl_balance=Math.max(0,(parseFloat(v)||0)-(n.vl_less||0))
    if(k==='sl_earned') n.sl_balance=Math.max(0,(parseFloat(v)||0)-(n.sl_less||0))
    return n
  })
  const handleSave = () => onSave(hr, hr.recommendation==='For approval')

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{maxWidth:680}} onClick={e=>e.stopPropagation()}>
        <div className="modal-header"><h3>Process Leave — Section 7 (HR Action)</h3><button className="close-btn" onClick={onClose}>✕</button></div>
        <div className="modal-body">
          <div style={{background:'var(--bg-secondary)',padding:12,borderRadius:8,marginBottom:16,fontSize:12}}>
            <strong>{empName}</strong> · {leave.leave_type} · {leave.days} day(s) · {leave.start_date} – {leave.end_date}
          </div>
          <p style={{fontWeight:600,marginBottom:8}}>7.A Certification of Leave Credits</p>
          <div className="form-group"><label>As of Date</label><input type="date" value={hr.as_of_date} onChange={e=>set('as_of_date',e.target.value)}/></div>
          <div className="table-wrapper" style={{marginBottom:16}}>
            <table>
              <thead><tr><th></th><th>Vacation Leave</th><th>Sick Leave</th></tr></thead>
              <tbody>
                <tr><td><strong>Total Earned</strong></td>
                  <td><input type="number" step="0.5" value={hr.vl_earned} onChange={e=>set('vl_earned',parseFloat(e.target.value)||0)} style={{width:80}}/></td>
                  <td><input type="number" step="0.5" value={hr.sl_earned} onChange={e=>set('sl_earned',parseFloat(e.target.value)||0)} style={{width:80}}/></td>
                </tr>
                <tr><td><strong>Less this application</strong></td>
                  <td><input type="number" step="0.5" value={hr.vl_less} onChange={e=>set('vl_less',parseFloat(e.target.value)||0)} style={{width:80}}/></td>
                  <td><input type="number" step="0.5" value={hr.sl_less} onChange={e=>set('sl_less',parseFloat(e.target.value)||0)} style={{width:80}}/></td>
                </tr>
                <tr style={{background:'var(--success-bg)'}}><td><strong>Balance</strong></td>
                  <td style={{fontWeight:700}}>{hr.vl_balance}</td>
                  <td style={{fontWeight:700}}>{hr.sl_balance}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p style={{fontWeight:600,marginBottom:8}}>7.B Recommendation</p>
          <div style={{display:'flex',gap:20,marginBottom:12}}>
            {['For approval','For disapproval'].map(opt=>(
              <label key={opt} style={{display:'flex',alignItems:'center',gap:6,cursor:'pointer'}}>
                <input type="radio" name="recommendation" value={opt} checked={hr.recommendation===opt} onChange={()=>set('recommendation',opt)}/>{opt}
              </label>
            ))}
          </div>
          {hr.recommendation==='For disapproval'&&(
            <div className="form-group">
              <label>Reason for Disapproval</label>
              <textarea value={hr.disapproval_reason} onChange={e=>set('disapproval_reason',e.target.value)} placeholder="State reason for disapproval..."/>
            </div>
          )}
          <p style={{fontWeight:600,marginBottom:8}}>7.C Approved For</p>
          <div className="form-grid">
            <div className="form-group"><label>Days with Pay</label><input type="number" step="0.5" value={hr.approved_days_with_pay} onChange={e=>set('approved_days_with_pay',parseFloat(e.target.value)||0)}/></div>
            <div className="form-group"><label>Days without Pay</label><input type="number" step="0.5" value={hr.approved_days_without_pay} onChange={e=>set('approved_days_without_pay',parseFloat(e.target.value)||0)}/></div>
            <div className="form-group"><label>Others (days)</label><input type="number" step="0.5" value={hr.approved_days_others} onChange={e=>set('approved_days_others',parseFloat(e.target.value)||0)}/></div>
            <div className="form-group"><label>Specify Others</label><input value={hr.approved_days_others_specify} onChange={e=>set('approved_days_others_specify',e.target.value)}/></div>
          </div>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button type="button" className={`btn ${hr.recommendation==='For approval'?'btn-success':'btn-danger'}`} onClick={handleSave}>
            {hr.recommendation==='For approval'?'Approve Leave':'Disapprove Leave'}
          </button>
        </div>
      </div>
    </div>
  )
}

function ViewLeaveModal({ leave, onClose, empName }) {
  const det = leave.leave_details||{}
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{maxWidth:680}} onClick={e=>e.stopPropagation()}>
        <div className="modal-header"><h3>Leave Application Details</h3><button className="close-btn" onClick={onClose}>✕</button></div>
        <div className="modal-body">
          <div style={{background:'var(--bg-secondary)',padding:12,borderRadius:8,marginBottom:12,fontSize:12}}>
            <div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:8}}>
              <div><span style={{color:'var(--text-muted)'}}>Employee</span><br/><strong>{empName}</strong></div>
              <div><span style={{color:'var(--text-muted)'}}>Department</span><br/><strong>{leave.office_department||'—'}</strong></div>
              <div><span style={{color:'var(--text-muted)'}}>Position</span><br/><strong>{leave.position_at_filing||'—'}</strong></div>
              <div><span style={{color:'var(--text-muted)'}}>Date Filed</span><br/><strong>{leave.date_filed}</strong></div>
              <div><span style={{color:'var(--text-muted)'}}>Salary at Filing</span><br/><strong>₱{(leave.salary_at_filing||0).toLocaleString()}</strong></div>
              <div><span style={{color:'var(--text-muted)'}}>Status</span><br/>
                <span className={`badge badge-${leave.status==='Approved'?'success':leave.status==='Pending'?'warning':'danger'}`}>{leave.status}</span>
              </div>
            </div>
          </div>
          <p style={{fontWeight:600,marginBottom:6}}>6.A Leave Type: <span style={{fontWeight:400}}>{leave.leave_type}</span></p>
          <LeaveDetails6B leaveType={leave.leave_type} details={det} onChange={()=>{}} viewing={true}/>
          <p style={{fontWeight:600,marginTop:12,marginBottom:4}}>6.C Number of Working Days: <span style={{fontWeight:400}}>{leave.days} day(s) — {leave.start_date} to {leave.end_date}</span></p>
          <p style={{fontWeight:600,marginBottom:4}}>6.D Commutation: <span style={{fontWeight:400}}>{leave.commutation||'Not Requested'}</span></p>
          <p style={{fontWeight:600,marginBottom:12}}>Reason: <span style={{fontWeight:400}}>{leave.reason}</span></p>
          {det.med_cert && (
            <div style={{marginBottom:12,padding:12,background:'var(--bg-secondary)',borderRadius:8,border:'1px solid var(--border)'}}>
              <p style={{fontWeight:600,fontSize:12,marginBottom:8,color:'var(--text-muted)',textTransform:'uppercase',letterSpacing:'0.05em'}}>Medical Certificate</p>
              <div style={{display:'flex',alignItems:'center',gap:10}}>
                <div style={{width:36,height:36,borderRadius:6,background:'#dbeafe',display:'flex',alignItems:'center',justifyContent:'center',flexShrink:0}}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#1d4ed8" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                </div>
                <div style={{flex:1,minWidth:0}}>
                  <div style={{fontWeight:500,fontSize:13,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{det.med_cert.name}</div>
                  <div style={{fontSize:11,color:'var(--text-muted)'}}>
                    {det.med_cert.saved_to_repository
                      ? <span style={{color:'var(--success)'}}>✓ Saved to Document Repository</span>
                      : `${(det.med_cert.size/1024).toFixed(1)} KB`
                    }
                  </div>
                </div>
                {det.med_cert.dataUrl && (
                  <>
                    <a href={det.med_cert.dataUrl} download={det.med_cert.name} className="btn btn-secondary btn-sm">Download</a>
                    {det.med_cert.dataUrl?.startsWith('data:image') && (
                      <a href={det.med_cert.dataUrl} target="_blank" rel="noreferrer" className="btn btn-secondary btn-sm">View</a>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
          {leave.hr_action&&(
            <>
              <hr style={{borderColor:'var(--border)',margin:'12px 0'}}/>
              <p style={{fontWeight:600,marginBottom:8}}>7. HR Action</p>
              <div style={{fontSize:12,color:'var(--text-muted)',marginBottom:8}}>As of: {leave.hr_action.as_of_date}</div>
              <div className="table-wrapper" style={{marginBottom:12}}>
                <table>
                  <thead><tr><th></th><th>VL</th><th>SL</th></tr></thead>
                  <tbody>
                    <tr><td>Earned</td><td>{leave.hr_action.vl_earned}</td><td>{leave.hr_action.sl_earned}</td></tr>
                    <tr><td>Less</td><td>{leave.hr_action.vl_less}</td><td>{leave.hr_action.sl_less}</td></tr>
                    <tr><td><strong>Balance</strong></td><td><strong>{leave.hr_action.vl_balance}</strong></td><td><strong>{leave.hr_action.sl_balance}</strong></td></tr>
                  </tbody>
                </table>
              </div>
              <p>Recommendation: <strong>{leave.hr_action.recommendation}</strong></p>
              {leave.hr_action.disapproval_reason&&<p>Reason: {leave.hr_action.disapproval_reason}</p>}
              <p>Approved: {leave.hr_action.approved_days_with_pay} day(s) with pay · {leave.hr_action.approved_days_without_pay} day(s) without pay</p>
            </>
          )}
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={()=>exportLeaveForm(leave,empName)}>Print CS Form 6</button>
          <button type="button" className="btn btn-primary" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  )
}

export default function LeaveList() {
  const { getLeaveRequests, addLeaveRequest, updateLeaveRequest, approveLeave, getEmployees } = useData()
  const { user, isSupervisor, isHR } = useAuth()
  const [showModal, setShowModal] = useState(false)
  const [processLeave, setProcessLeave] = useState(null)
  const [viewLeave, setViewLeave] = useState(null)
  const [filterStatus, setFilterStatus] = useState('')
  const [filterLeaveType, setFilterLeaveType] = useState('')
  const [filterEmployee, setFilterEmployee] = useState('')
  const [filterDateFrom, setFilterDateFrom] = useState('')
  const [filterDateTo, setFilterDateTo] = useState('')
  const [success, setSuccess] = useState('')
  const [employees, setEmployees] = useState([])
  const [allLeaves, setAllLeaves] = useState([])
  const [currentPage, setCurrentPage] = useState(1)
  const [itemsPerPage] = useState(15)

  const loadData = async () => {
    try {
      const [emp, lv] = await Promise.all([
        getEmployees(),
        getLeaveRequests(isHR()||isSupervisor()?{}:{emp_id:user.emp_id})
      ])
      setEmployees(emp)
      setAllLeaves(lv)
    } catch (err) { console.error('Load leave error:', err) }
  }

  useEffect(() => { loadData() }, [])

  // Refresh leave status for employees when HR/supervisor acts on another session
  useEffect(() => {
    if (isHR() || isSupervisor()) return undefined
    const interval = setInterval(loadData, 30000)
    return () => clearInterval(interval)
  }, [user?.emp_id])

  const getEmpName = (id) => { const e=employees.find(e=>e.emp_id===id); return e?`${e.last_name}, ${e.first_name}`:id }

  // Apply filters
  let filtered = allLeaves
  
  if (filterStatus) {
    filtered = filtered.filter(l => l.status === filterStatus)
  }
  
  if (filterLeaveType) {
    filtered = filtered.filter(l => l.leave_type === filterLeaveType)
  }
  
  if (filterEmployee) {
    const searchLower = filterEmployee.toLowerCase()
    filtered = filtered.filter(l => {
      const empName = getEmpName(l.emp_id).toLowerCase()
      return empName.includes(searchLower) || l.emp_id.toLowerCase().includes(searchLower)
    })
  }
  
  if (filterDateFrom) {
    filtered = filtered.filter(l => l.start_date >= filterDateFrom)
  }
  
  if (filterDateTo) {
    filtered = filtered.filter(l => l.end_date <= filterDateTo)
  }

  // Calculate stats
  const totalFiled = allLeaves.length
  const totalApproved = allLeaves.filter(l => l.status === 'Approved').length
  const totalPending = allLeaves.filter(l => l.status === 'Pending').length
  const totalRejected = allLeaves.filter(l => l.status === 'Rejected').length

  // Pagination
  const totalItems = filtered.length
  const startIndex = (currentPage - 1) * itemsPerPage
  const endIndex = startIndex + itemsPerPage
  const paginatedLeaves = filtered.slice(startIndex, endIndex)

  // Reset to page 1 when filters change
  useEffect(() => {
    setCurrentPage(1)
  }, [filterStatus, filterLeaveType, filterEmployee, filterDateFrom, filterDateTo])

  const handleFile = async (data) => {
    await addLeaveRequest(data)
    await loadData()
    setShowModal(false)
    setSuccess('Leave application filed!')
    setTimeout(()=>setSuccess(''),3000)
  }

  const handleProcess = async (hrAction, approved) => {
    const leave = processLeave
    await approveLeave(leave.leave_id, user.emp_id, approved, hrAction)
    await loadData()
    setProcessLeave(null)
    setSuccess(approved ? 'Leave approved!' : 'Leave disapproved.')
    setTimeout(() => setSuccess(''), 3000)
  }

  const empData = processLeave ? employees.find(e=>e.emp_id===processLeave.emp_id) : null

  return (
    <>
      <PageGuide pageId="leave-list" />
      
      <div className="page-header">
        <div className="page-header-left">
          <h2>Leave Management</h2>
          <p>{isHR()?'All leave requests ':''}(CS Form No. 6, Revised 2020)</p>
        </div>
        <button className="btn btn-primary" onClick={()=>setShowModal(true)}>+ File Leave</button>
      </div>

      {success&&<div className="alert alert-success mb-16">{success}</div>}

      {/* Stat Cards */}
      {(isHR() || isSupervisor()) && (
        <div className="stat-grid" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
          <div className="stat-card">
            <div className="stat-card-header">
              <div className="stat-card-icon" style={{ background: '#dbeafe' }}>
                <svg viewBox="0 0 24 24" fill="none" stroke="#1d4ed8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
                  <polyline points="14 2 14 8 20 8"></polyline>
                  <line x1="16" y1="13" x2="8" y2="13"></line>
                  <line x1="16" y1="17" x2="8" y2="17"></line>
                  <polyline points="10 9 9 9 8 9"></polyline>
                </svg>
              </div>
              <div className="stat-card-label">Total Filed</div>
            </div>
            <div className="stat-card-value">{totalFiled}</div>
          </div>

          <div className="stat-card">
            <div className="stat-card-header">
              <div className="stat-card-icon" style={{ background: 'var(--success-bg)' }}>
                <svg viewBox="0 0 24 24" fill="none" stroke="var(--success)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
                  <polyline points="22 4 12 14.01 9 11.01"></polyline>
                </svg>
              </div>
              <div className="stat-card-label">Approved</div>
            </div>
            <div className="stat-card-value">{totalApproved}</div>
          </div>

          <div className="stat-card">
            <div className="stat-card-header">
              <div className="stat-card-icon" style={{ background: 'var(--warning-bg)' }}>
                <svg viewBox="0 0 24 24" fill="none" stroke="var(--warning)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10"></circle>
                  <polyline points="12 6 12 12 16 14"></polyline>
                </svg>
              </div>
              <div className="stat-card-label">Pending</div>
            </div>
            <div className="stat-card-value">{totalPending}</div>
          </div>

          <div className="stat-card">
            <div className="stat-card-header">
              <div className="stat-card-icon" style={{ background: 'var(--danger-bg)' }}>
                <svg viewBox="0 0 24 24" fill="none" stroke="var(--danger)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10"></circle>
                  <line x1="15" y1="9" x2="9" y2="15"></line>
                  <line x1="9" y1="9" x2="15" y2="15"></line>
                </svg>
              </div>
              <div className="stat-card-label">Rejected</div>
            </div>
            <div className="stat-card-value">{totalRejected}</div>
          </div>
        </div>
      )}

      {!isHR()&&(
        <div className="card" style={{marginBottom:20}}>
          <div className="card-header"><h3>My Leave Balances</h3></div>
          <div className="card-body">
            <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:16}}>
              <div style={{padding:'16px',background:'var(--info-bg)',borderRadius:8}}>
                <div style={{fontSize:12,color:'var(--info)',textTransform:'uppercase',letterSpacing:'0.05em',fontWeight:600}}>Vacation Leave</div>
                <div style={{fontSize:28,fontWeight:700,color:'var(--info)'}}>{user.leave_balances?.vacation_leave??0}</div>
                <div style={{fontSize:12,color:'var(--text-muted)'}}>days remaining</div>
              </div>
              <div style={{padding:'16px',background:'var(--success-bg)',borderRadius:8}}>
                <div style={{fontSize:12,color:'var(--success)',textTransform:'uppercase',letterSpacing:'0.05em',fontWeight:600}}>Sick Leave</div>
                <div style={{fontSize:28,fontWeight:700,color:'var(--success)'}}>{user.leave_balances?.sick_leave??0}</div>
                <div style={{fontSize:12,color:'var(--text-muted)'}}>days remaining</div>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="card" style={{ marginBottom: 0, borderBottomLeftRadius: 0, borderBottomRightRadius: 0, borderBottom: 'none' }}>
        <div className="card-body" style={{paddingBottom:8}}>
          <div style={{ display: 'flex', gap: 'var(--space-sm)', alignItems: 'center' }}>
            {(isHR() || isSupervisor()) && (
              <input
                type="text"
                placeholder="Search employee..."
                value={filterEmployee}
                onChange={e => setFilterEmployee(e.target.value)}
                style={{ width: 200, flexShrink: 0 }}
                className="filter-select"
              />
            )}
            <select className="filter-select" value={filterLeaveType} onChange={e=>setFilterLeaveType(e.target.value)} style={{ width: 180, flexShrink: 0 }}>
              <option value="">All Leave Types</option>
              {LEAVE_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
            <select className="filter-select" value={filterStatus} onChange={e=>setFilterStatus(e.target.value)} style={{ width: 140, flexShrink: 0 }}>
              <option value="">All Status</option>
              <option>Pending</option>
              <option>Approved</option>
              <option>Rejected</option>
            </select>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <label style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 500 }}>From Date</label>
              <input
                type="date"
                value={filterDateFrom}
                onChange={e => setFilterDateFrom(e.target.value)}
                style={{ width: 150, flexShrink: 0 }}
                className="filter-select"
              />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <label style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 500 }}>To Date</label>
              <input
                type="date"
                value={filterDateTo}
                onChange={e => setFilterDateTo(e.target.value)}
                style={{ width: 150, flexShrink: 0 }}
                className="filter-select"
              />
            </div>
            {(filterEmployee || filterLeaveType || filterStatus || filterDateFrom || filterDateTo) && (
              <button 
                className="btn btn-secondary btn-sm" 
                onClick={() => {
                  setFilterEmployee('')
                  setFilterLeaveType('')
                  setFilterStatus('')
                  setFilterDateFrom('')
                  setFilterDateTo('')
                }}
                style={{ flexShrink: 0 }}
              >
                Clear
              </button>
            )}
            <span style={{fontSize:13,color:'var(--text-muted)',marginLeft:'auto'}}>{filtered.length} records</span>
          </div>
        </div>
      </div>
      <div className="card" style={{ borderTopLeftRadius: 0, borderTopRightRadius: 0 }}>
        <div className="table-wrapper">
          <table>
            <thead><tr>
              {(isHR()||isSupervisor())&&<th>Employee</th>}
              <th>Leave Type</th><th>Period</th><th>Days</th><th>Commutation</th><th>Filed</th><th>Status</th><th>Actions</th>
            </tr></thead>
            <tbody>
              {paginatedLeaves.map(l=>(
                <tr key={l.leave_id}>
                  {(isHR()||isSupervisor())&&(
                    <td>
                      <div style={{fontWeight:500}}>{getEmpName(l.emp_id)}</div>
                      <div style={{fontSize:12,color:'var(--text-muted)'}}>{l.emp_id}</div>
                    </td>
                  )}
                  <td style={{maxWidth:160}}>{l.leave_type}</td>
                  <td style={{fontSize:12}}>{l.start_date}<br/>{l.end_date}</td>
                  <td><strong>{l.days}</strong></td>
                  <td style={{fontSize:12}}>{l.commutation||'Not Requested'}</td>
                  <td style={{fontSize:12}}>{l.date_filed}</td>
                  <td><span className={`badge badge-${l.status==='Approved'?'success':l.status==='Pending'?'warning':'danger'}`}>{l.status}</span></td>
                  <td>
                    <div style={{display:'flex',gap:6,flexWrap:'wrap'}}>
                      <button className="btn btn-secondary btn-sm" onClick={()=>setViewLeave(l)}>View</button>
                      {(isSupervisor()||isHR())&&l.status==='Pending'&&(
                        <button className="btn btn-primary btn-sm" onClick={()=>setProcessLeave(l)}>Process</button>
                      )}
                      <button className="btn btn-secondary btn-sm" onClick={()=>exportLeaveForm(l,getEmpName(l.emp_id))}>Print</button>
                    </div>
                  </td>
                </tr>
              ))}
              {paginatedLeaves.length===0&&<tr><td colSpan="9" style={{textAlign:'center',padding:40,color:'var(--text-muted)'}}>No leave requests found.</td></tr>}
            </tbody>
          </table>
        </div>
        <Pagination
          currentPage={currentPage}
          totalItems={totalItems}
          itemsPerPage={itemsPerPage}
          onPageChange={setCurrentPage}
        />
      </div>

      {showModal&&<LeaveModal onClose={()=>setShowModal(false)} onSave={handleFile} empId={user.emp_id} employees={employees}/>}
      {processLeave&&<ProcessModal leave={processLeave} onClose={()=>setProcessLeave(null)} onSave={handleProcess} empName={getEmpName(processLeave.emp_id)} empData={empData}/>}
      {viewLeave&&<ViewLeaveModal leave={viewLeave} onClose={()=>setViewLeave(null)} empName={getEmpName(viewLeave.emp_id)}/>}
    </>
  )
}
