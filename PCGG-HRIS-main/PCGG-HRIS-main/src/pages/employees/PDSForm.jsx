/**
 * Personal Data Sheet (CS Form No. 212, Revised 2026)
 *
 * Renders the complete PDS — sections I through VIII plus items 34-42 —
 * against the employee's `pds` JSONB column. The same markup serves both
 * read and edit modes so HR sees one consistent form.
 *
 * Field mutability (PDS source-of-truth): items 1-5 (surname, first/middle
 * name, name extension, date of birth, place of birth, sex) are the
 * official CS Form No. 212 identity record. The API rejects changes to
 * these from anyone editing their own profile (see
 * server/middleware/access.js `PRIVILEGED_PDS_FIELDS`) — only HR can
 * correct them. `isHR` here mirrors that at the UI layer so the fields
 * render read-only for a non-HR editor even while the rest of the form is
 * editable.
 */
import { useState, useEffect, useId } from 'react'
import { NAME_EXTENSIONS, NAME_EXTENSION_LABELS, CITIZENSHIP_TYPES, fieldError, updateFormattedPDSInput, pdsInputMaxLength, maxPossibleHours } from '../../utils/pdsValidation'
import { apiGet } from '../../utils/api'
import PDSProofPanel from '../documents/PDSProofPanel'

export const EMPTY_PDS = {
  // I. Personal Information
  middle_name:'',name_extension:'',name_extension_other:'',date_of_birth:'',place_of_birth:'',sex:'',
  civil_status:'',civil_status_other:'',height_cm:'',weight_kg:'',blood_type:'',
  umid_id:'',pagibig_id:'',philhealth_no:'',philsys_no:'',sss_no:'',gsis_no:'',tin_no:'',agency_employee_no:'',
  citizenship:'Filipino',dual_citizenship_type:'',dual_citizenship_country:'',
  residential_address:{house_no:'',street:'',subdivision:'',barangay:'',city_municipality:'',province:'',zip_code:''},
  permanent_address:{house_no:'',street:'',subdivision:'',barangay:'',city_municipality:'',province:'',zip_code:''},
  telephone_no:'',mobile_no:'',
  // II. Family Background
  spouse:{surname:'',first_name:'',name_extension:'',name_extension_other:'',middle_name:'',occupation:'',employer:'',business_address:'',telephone_no:''},
  children:[],
  father:{surname:'',first_name:'',name_extension:'',name_extension_other:'',middle_name:''},
  mother:{surname:'',first_name:'',name_extension:'',name_extension_other:'',middle_name:''},
  // III. Educational Background
  education:[
    {level:'Elementary',school:'',course:'',from_year:'',to_year:'',units_earned:'',year_graduated:'',scholarship:''},
    {level:'Secondary',school:'',course:'',from_year:'',to_year:'',units_earned:'',year_graduated:'',scholarship:''},
    {level:'Vocational/Trade Course',school:'',course:'',from_year:'',to_year:'',units_earned:'',year_graduated:'',scholarship:''},
    {level:'College',school:'',course:'',from_year:'',to_year:'',units_earned:'',year_graduated:'',scholarship:''},
    {level:'Graduate Studies',school:'',course:'',from_year:'',to_year:'',units_earned:'',year_graduated:'',scholarship:''},
  ],
  // IV - VIII
  eligibility:[],
  work_experience:[],
  learning_development:[],
  voluntary_work:[],
  skills:[],
  non_academic_distinctions:[],
  memberships:[],
  // 34 - 40
  questions:{},
  // 41 - 42
  references:[],
  government_id:{ id_type:'', id_number:'', date_place_issuance:'', date_accomplished:'' },
}

// Blank row templates for each repeating section
const ROW_TEMPLATES = {
  eligibility:          { eligibility_name:'', rating:'', exam_date:'', exam_place:'', license_number:'', license_validity:'' },
  work_experience:      { from_date:'', to_date:'', position_title:'', department_agency:'', monthly_salary:'', salary_grade:'', status_of_appointment:'', govt_service:'No' },
  learning_development: { title:'', from_date:'', to_date:'', num_hours:'', ld_type:'', conducted_by:'' },
  voluntary_work:       { organization:'', from_date:'', to_date:'', num_hours:'', position_nature:'' },
  references:           { name:'', address:'', contact:'' },
}

// Items 34-40. `key` is stored under pds.questions; `detailLabel` null = no follow-up field.
const QUESTIONS = [
  { key:'q34a', number:'34a', text:'Are you related by consanguinity or affinity to the appointing or recommending authority, or to the chief of bureau or office, or to the person who has immediate supervision over you — within the third degree?', detailLabel:'If YES, give details' },
  { key:'q34b', number:'34b', text:'…within the fourth degree (for Local Government Unit – Career Employees)?', detailLabel:'If YES, give details' },
  { key:'q35a', number:'35a', text:'Have you ever been found guilty of any administrative offense?', detailLabel:'If YES, give details' },
  { key:'q35b', number:'35b', text:'Have you been criminally charged before any court?', detailLabel:'If YES, give details (date filed / status of case/s)' },
  { key:'q36',  number:'36',  text:'Have you ever been convicted of any crime or violation of any law, decree, ordinance or regulation by any court or tribunal?', detailLabel:'If YES, give details' },
  { key:'q37',  number:'37',  text:'Have you ever been separated from the service in any of the following modes: resignation, retirement, dropped from the rolls, dismissal, termination, end of term, finished contract or phased out (abolition) in the public or private sector?', detailLabel:'If YES, give details' },
  { key:'q38a', number:'38a', text:'Have you ever been a candidate in a national or local election held within the last year (except Barangay election)?', detailLabel:'If YES, give details' },
  { key:'q38b', number:'38b', text:'Have you resigned from the government service during the three (3)-month period before the last election to promote/actively campaign for a national or local candidate?', detailLabel:'If YES, give details' },
  { key:'q39',  number:'39',  text:'Have you acquired the status of an immigrant or permanent resident of another country?', detailLabel:'If YES, give details (country)' },
  { key:'q40a', number:'40a', text:'Are you a member of any indigenous group? (RA 8371)', detailLabel:'If YES, please specify' },
  { key:'q40b', number:'40b', text:'Are you a person with disability? (RA 7277, as amended)', detailLabel:'If YES, please specify ID No.' },
  { key:'q40c', number:'40c', text:'Are you a solo parent? (RA 11861)', detailLabel:'If YES, please specify ID No.' },
]

function SectionHeading({ children, note }) {
  return (
    <div style={{ gridColumn:'span 2' }}>
      <hr style={{ margin:'12px 0', borderColor:'var(--border)' }} />
      <p style={{ fontWeight:600, fontSize:13, margin:'0 0 8px' }}>
        {children}
        {note && <span style={{ fontWeight:400, color:'var(--text-muted)', marginLeft:8 }}>{note}</span>}
      </p>
    </div>
  )
}

function SectionCard({ title, subtitle, children }) {
  return (
    <div className="card" style={{ marginBottom:20 }}>
      <div className="card-header">
        <h3>{title}</h3>
        {subtitle && <span style={{ fontSize:11, color:'var(--text-muted)' }}>{subtitle}</span>}
      </div>
      <div className="card-body">{children}</div>
    </div>
  )
}

export function AddressBlock({ label, addr, editing, onChange, disabled = false }) {
  const id = useId()
  const fields = [['house_no','House/Block/Lot No.'],['street','Street'],['subdivision','Subdivision/Village'],
    ['barangay','Barangay'],['city_municipality','City/Municipality'],['province','Province'],['zip_code','ZIP Code']]
  if (!editing) return (
    <div className="info-item" style={{ gridColumn:'span 2' }}>
      {label && <label>{label}</label>}
      <p>{addr ? [[addr.house_no, addr.street].filter(Boolean).join(' '), addr.subdivision, addr.barangay, addr.city_municipality, [addr.province, addr.zip_code].filter(Boolean).join(' ')].filter(Boolean).join(', ') || '—' : '—'}</p>
    </div>
  )
  return (
    <div style={{ gridColumn:'span 2' }}>
      {label && <label style={{ fontWeight:600, display:'block', marginBottom:8 }}>{label}</label>}
      <div className="form-grid" style={{ gridTemplateColumns:'repeat(3,1fr)' }}>
        {fields.map(([k,lbl]) => (
          <div className="form-group" key={k}>
            <label htmlFor={`${id}-${k}`}>{lbl}</label>
            <input id={`${id}-${k}`} value={addr?.[k] || ''} disabled={disabled} onChange={e => onChange(k, e.target.value)} />
          </div>
        ))}
      </div>
    </div>
  )
}

/**
 * Name Extension dropdown + conditional "Other" text field, shared by the
 * Spouse, Father, and Mother family-background entries (Item 22, 24, 25).
 */
function NameExtensionField({ person, editing, onChange, label = 'Extension' }) {
  return (
    <>
      <div className="form-group">
        <label>{label}</label>
        {editing
          ? <select value={person?.name_extension || ''} onChange={e => onChange('name_extension', e.target.value)}>
              {NAME_EXTENSIONS.map(x => <option key={x} value={x}>{NAME_EXTENSION_LABELS[x] || x}</option>)}
            </select>
          : <p>{person?.name_extension === 'Other' ? (person?.name_extension_other || 'Other') : (person?.name_extension || 'N/A')}</p>}
      </div>
      {person?.name_extension === 'Other' && (
        <div className="form-group">
          <label>Please Specify Extension</label>
          {editing
            ? <input value={person?.name_extension_other || ''} onChange={e => onChange('name_extension_other', e.target.value)} />
            : <p>{person?.name_extension_other || '—'}</p>}
        </div>
      )}
    </>
  )
}

/**
 * Table-driven editor for the repeating PDS sections (eligibility, work
 * experience, L&D, voluntary work, references).
 */
function RepeatingTable({ rows, columns, editing, emptyText, onAdd, onChange, onRemove }) {
  const list = rows || []
  // Per-cell inline error text ("invalid hours") shown under the input in
  // red, keyed as `${rowIndex}:${columnKey}`. Set on blur when a column's
  // validateOnBlur check fails; cleared as soon as the user re-types.
  const [invalidCells, setInvalidCells] = useState({})
  const handleChange = (i, key, value) => {
    setInvalidCells(s => {
      const cellKey = `${i}:${key}`
      if (!(cellKey in s)) return s
      const next = { ...s }
      delete next[cellKey]
      return next
    })
    onChange(i, key, value)
  }
  return (
    <>
      {editing && (
        <button type="button" className="btn btn-secondary btn-sm" style={{ marginBottom:10 }} onClick={onAdd}>
          + Add Row
        </button>
      )}
      {list.length === 0 ? (
        <p style={{ color:'var(--text-muted)', fontSize:13, margin:0 }}>{emptyText}</p>
      ) : (
        <div className="table-wrapper">
          <table className="repeating-table">
            <thead>
              <tr>
                {columns.map(c => <th key={c.key} style={{ minWidth:c.width || 120 }}>{c.label}</th>)}
                {editing && <th style={{ width:44 }} />}
              </tr>
            </thead>
            <tbody>
              {list.map((row, i) => (
                <tr key={i}>
                  {columns.map(c => (
                    <td key={c.key}>
                      {editing ? (
                        c.type === 'select' ? (
                          <select style={{ width:'100%' }} value={row[c.key] || ''} onChange={e => onChange(i, c.key, e.target.value)}>
                            {row[c.key] && !c.options.includes(row[c.key]) && (
                              <option value={row[c.key]} disabled>{row[c.key]} (previously saved)</option>
                            )}
                            {c.options.map(o => <option key={o} value={o}>{o}</option>)}
                          </select>
                        ) : (
                          <>
                            <input
                              // Number fields (No. of Hours) use .field-fixed-number:
                              // no stepper arrows and non-resizable, but sized to
                              // the same 100% cell width as the other inputs.
                              className={c.type === 'number' ? 'field-fixed-number' : undefined}
                              style={{ width:'100%' }}
                              type={c.type || 'text'}
                              value={row[c.key] || ''}
                              placeholder={c.placeholder || ''}
                              onChange={e => handleChange(i, c.key, e.target.value)}
                              // Date pickers: prevent selecting dates outside the
                              // allowed range natively (min = employee DOB, max =
                              // today where applicable) in addition to blur checks.
                              min={c.min || undefined}
                              max={c.max || undefined}
                              // Prevent the mouse scroll wheel from silently changing
                              // a focused number input's value (a common browser quirk).
                              onWheel={c.type === 'number' ? (e => e.currentTarget.blur()) : undefined}
                              onBlur={c.validateOnBlur ? (() => {
                                const msg = c.validateOnBlur(row)
                                if (msg) {
                                  handleChange(i, c.key, '')
                                  setInvalidCells(s => ({ ...s, [`${i}:${c.key}`]: msg }))
                                }
                              }) : undefined}
                            />
                            {invalidCells[`${i}:${c.key}`] && (
                              <small style={{ display:'block', color:'var(--danger, #dc3545)', fontSize:11 }}>{invalidCells[`${i}:${c.key}`]}</small>
                            )}
                          </>
                        )
                      ) : (
                        <span style={{ fontSize:13 }}>{row[c.key] || '—'}</span>
                      )}
                    </td>
                  ))}
                  {editing && (
                    <td>
                      <button type="button" className="btn btn-danger btn-sm" onClick={() => onRemove(i)}>✕</button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

/** Simple editor for the free-form string lists in section VIII.
 *  `suggestions` = distinct values already stored in the database for this
 *  field. Shown via datalist autocomplete; on blur the typed value is
 *  canonicalized to the existing DB value (case-insensitive match) so the
 *  stored attribute is reused instead of creating a near-duplicate. */
function StringList({ items, editing, placeholder, emptyText, onAdd, onChange, onRemove, suggestions }) {
  const list = items || []
  const listId = useId()
  const canonicalize = (i, raw) => {
    const trimmed = raw.trim()
    const match = (suggestions || []).find(s => s.toLowerCase() === trimmed.toLowerCase())
    onChange(i, match || trimmed)
  }
  return (
    <>
      {editing && (
        <button type="button" className="btn btn-secondary btn-sm" style={{ marginBottom:10 }} onClick={onAdd}>
          + Add
        </button>
      )}
      {editing && (
        <datalist id={listId}>
          {(suggestions || []).map((s, j) => <option key={j} value={s} />)}
        </datalist>
      )}
      {list.length === 0 && !editing && (
        <p style={{ color:'var(--text-muted)', fontSize:13, margin:0 }}>{emptyText}</p>
      )}
      {list.map((value, i) => (
        <div key={i} style={{ display:'flex', gap:8, marginBottom:6, alignItems:'center' }}>
          {editing ? (
            <>
              <input style={{ flex:1 }} value={value} placeholder={placeholder} list={listId}
                     onChange={e => onChange(i, e.target.value)}
                     onBlur={e => canonicalize(i, e.target.value)} />
              <button type="button" className="btn btn-danger btn-sm" onClick={() => onRemove(i)}>✕</button>
            </>
          ) : (
            <span style={{ fontSize:13 }}>• {value}</span>
          )}
        </div>
      ))}
    </>
  )
}

export default function PDSForm({ emp, form, setForm, editing, isHR = true, documentSummary, canUploadProof, onDocumentsChanged, importMode = false }) {
  const pds = form.pds || EMPTY_PDS
  const [sameAddress, setSameAddress] = useState(false)
  useEffect(() => { if (!editing) setSameAddress(false) }, [editing])
  // Items 1-5 are the official PDS identity record — lockable to HR only
  // (see the field-mutability note above the EMPTY_PDS export).
  const identityEditable = editing && isHR

  // ── Setters ───────────────────────────────────────────────────────────────
  const base = f => f.pds || EMPTY_PDS
  const setPDS    = (k, v) => setForm(f => ({ ...f, pds:{ ...base(f), [k]:v } }))
  const setNested = (group, k, v) => setForm(f => {
    const updated = { ...(f.pds?.[group] || {}), [k]:v }
    return { ...f, pds:{ ...base(f), [group]:updated,
      ...(group === 'residential_address' && sameAddress ? { permanent_address:{ ...updated } } : {}) } }
  })
  const changeSameAddress = checked => {
    setSameAddress(checked)
    if (checked) setForm(f => ({ ...f, pds:{ ...base(f), permanent_address:{ ...(f.pds?.residential_address || {}) } } }))
  }
  const setEdu    = (i, k, v) => setForm(f => {
    const ed = [...(f.pds?.education || EMPTY_PDS.education)]
    ed[i] = { ...ed[i], [k]:v }
    return { ...f, pds:{ ...base(f), education:ed } }
  })

  // Generic helpers for the repeating array sections
  const addRow    = key => setForm(f => ({
    ...f,
    pds: {
      ...base(f),
      [key]: [
        ...(f.pds?.[key] || []),
        {
          ...ROW_TEMPLATES[key],
          ...(key === 'eligibility' ? { eligibility_id: crypto.randomUUID() } : {}),
        },
      ],
    },
  }))
  const setRow    = (key, i, k, v) => setForm(f => {
    const rows = [...(f.pds?.[key] || [])]
    rows[i] = { ...rows[i], [k]:v }
    return { ...f, pds:{ ...base(f), [key]:rows } }
  })
  const removeRow = (key, i) => setForm(f => {
    const rows = [...(f.pds?.[key] || [])]
    rows.splice(i, 1)
    return { ...f, pds:{ ...base(f), [key]:rows } }
  })

  const addItem    = key => setForm(f => ({ ...f, pds:{ ...base(f), [key]:[...(f.pds?.[key] || []), ''] } }))
  const setItem    = (key, i, v) => setForm(f => {
    const items = [...(f.pds?.[key] || [])]
    items[i] = v
    return { ...f, pds:{ ...base(f), [key]:items } }
  })
  const removeItem = (key, i) => setForm(f => {
    const items = [...(f.pds?.[key] || [])]
    items.splice(i, 1)
    return { ...f, pds:{ ...base(f), [key]:items } }
  })

  const setQuestion = (key, field, v) => setForm(f => ({
    ...f,
    pds:{ ...base(f), questions:{ ...(f.pds?.questions || {}), [key]:{ ...(f.pds?.questions?.[key] || {}), [field]:v } } }
  }))

  // Per-child inline error flags for date-of-birth blur validation.
  const [childDobErrors, setChildDobErrors] = useState({})

  // Distinct §VIII values already stored in the database (skills,
  // distinctions, memberships). Feeds datalist autocomplete so typing an
  // existing entry reuses its canonical value instead of creating a
  // duplicate ("Java Walkers" vs "java walkers").
  const [pdsSuggestions, setPdsSuggestions] = useState({})
  useEffect(() => {
    if (importMode) return
    apiGet('/employees/pds-suggestions')
      .then(data => setPdsSuggestions(data || {}))
      // Autocomplete hints only: typing still works without them.
      .catch(err => console.error('PDS suggestions failed to load:', err))
  }, [importMode])

  // ── Date blur validators (RepeatingTable `validateOnBlur` hooks) ─────
  // Every date field must be on/after the employee's date of birth, and a
  // "To" date cannot be before its "From" or exceed the present day.
  const dobTime = pds.date_of_birth ? new Date(pds.date_of_birth).getTime() : null
  const todayStr = new Date().toISOString().slice(0, 10)
  const isBeforeDob = v => {
    if (!v || dobTime === null) return false
    const t = new Date(v).getTime()
    return !isNaN(t) && t < dobTime
  }
  const validateFromDate = row => isBeforeDob(row.from_date) ? 'invalid date' : null
  const validateToDate = row => {
    if (!row.to_date) return null
    if (isBeforeDob(row.to_date)) return 'invalid date'
    if (row.to_date > todayStr) return 'invalid date'
    if (row.from_date && row.to_date < row.from_date) return 'invalid date'
    return null
  }
  const validateExamDate = row => isBeforeDob(row.exam_date) ? 'invalid date' : null
  const validateLicenseValidity = row => {
    if (!row.license_validity) return null
    if (isBeforeDob(row.license_validity)) return 'invalid date'
    if (row.exam_date && row.license_validity < row.exam_date) return 'invalid date'
    return null
  }

  // Children use a different shape to the generic string/row helpers
  const addChild    = () => setForm(f => ({ ...f, pds:{ ...base(f), children:[...(f.pds?.children || []), { name:'', date_of_birth:'' }] } }))
  const setChild    = (i, k, v) => setForm(f => {
    const ch = [...(f.pds?.children || [])]
    ch[i] = { ...ch[i], [k]:v }
    return { ...f, pds:{ ...base(f), children:ch } }
  })
  const removeChild = i => setForm(f => {
    const ch = [...(f.pds?.children || [])]
    ch.splice(i, 1)
    return { ...f, pds:{ ...base(f), children:ch } }
  })

  const field = (label, key, type = 'text', extra = {}) => (
    <div className="form-group">
      <label>{label}</label>
      {editing
        ? <input type={type} value={pds[key] || ''} onChange={e => setPDS(key, e.target.value)} {...extra} />
        : <p>{pds[key] || '—'}</p>}
    </div>
  )

  // Validated field — same as `field`, but shows an inline format error
  // for the PH government ID / phone / height regexes (Rules 2.2, 2.3, 2.5).
  const validatedField = (label, key, extra = {}) => {
    const err = fieldError(key, pds[key])
    return (
      <div className="form-group">
        <label>{label}</label>
        {editing
          ? <>
              <input value={pds[key] || ''} onChange={e => updateFormattedPDSInput(key, e, pds[key], value => setPDS(key, value))}
                maxLength={pdsInputMaxLength(key)} inputMode={key === 'mobile_no' || key === 'telephone_no' ? 'tel' : pdsInputMaxLength(key) ? 'numeric' : undefined} {...extra} />
              {err && <small style={{ color:'var(--danger, #dc3545)' }}>{err}</small>}
            </>
          : <p>{pds[key] || '—'}</p>}
      </div>
    )
  }

  return (
    <>
      {/* ===== I. PERSONAL INFORMATION ===== */}
      <SectionCard title="I. Personal Information" subtitle="CS Form 212 §I">
        <div className="form-grid">
          <div className="form-group"><label>1. Surname{!isHR && editing && <span style={{ fontWeight:400, color:'var(--text-muted)' }}> (HR only)</span>}</label>
            {identityEditable ? <input value={form.last_name || ''} onChange={e => setForm(f => ({ ...f, last_name:e.target.value }))} /> : <p>{emp.last_name}</p>}
          </div>
          <div className="form-group"><label>2. First Name{!isHR && editing && <span style={{ fontWeight:400, color:'var(--text-muted)' }}> (HR only)</span>}</label>
            {identityEditable ? <input value={form.first_name || ''} onChange={e => setForm(f => ({ ...f, first_name:e.target.value }))} /> : <p>{emp.first_name}</p>}
          </div>
          <div className="form-group"><label>Middle Name{!isHR && editing && <span style={{ fontWeight:400, color:'var(--text-muted)' }}> (HR only)</span>}</label>
            {identityEditable ? <input value={pds.middle_name || ''} onChange={e => setPDS('middle_name', e.target.value)} /> : <p>{pds.middle_name || '—'}</p>}
          </div>
          <div className="form-group"><label>Name Extension{!isHR && editing && <span style={{ fontWeight:400, color:'var(--text-muted)' }}> (HR only)</span>}</label>
            {identityEditable
              ? <select value={pds.name_extension || ''} onChange={e => setPDS('name_extension', e.target.value)}>
                  {NAME_EXTENSIONS.map(x => <option key={x} value={x}>{NAME_EXTENSION_LABELS[x] || x}</option>)}
                </select>
              : <p>{pds.name_extension === 'Other' ? (pds.name_extension_other || 'Other') : (pds.name_extension || 'N/A')}</p>}
          </div>
          {pds.name_extension === 'Other' && (
            <div className="form-group"><label>Please Specify Extension</label>
              {identityEditable
                ? <input value={pds.name_extension_other || ''} onChange={e => setPDS('name_extension_other', e.target.value)} />
                : <p>{pds.name_extension_other || '—'}</p>}
            </div>
          )}
          <div className="form-group"><label>3. Date of Birth{!isHR && editing && <span style={{ fontWeight:400, color:'var(--text-muted)' }}> (HR only)</span>}</label>
            {identityEditable ? <input type="date" value={pds.date_of_birth || ''} onChange={e => setPDS('date_of_birth', e.target.value)} /> : <p>{pds.date_of_birth || '—'}</p>}
          </div>
          <div className="form-group"><label>4. Place of Birth{!isHR && editing && <span style={{ fontWeight:400, color:'var(--text-muted)' }}> (HR only)</span>}</label>
            {identityEditable ? <input value={pds.place_of_birth || ''} onChange={e => setPDS('place_of_birth', e.target.value)} /> : <p>{pds.place_of_birth || '—'}</p>}
          </div>
          <div className="form-group"><label>5. Sex at Birth{!isHR && editing && <span style={{ fontWeight:400, color:'var(--text-muted)' }}> (HR only)</span>}</label>
            {identityEditable
              ? <select value={pds.sex || ''} onChange={e => setPDS('sex', e.target.value)}><option value="">Select...</option><option>Male</option><option>Female</option></select>
              : <p>{pds.sex || '—'}</p>}
          </div>
          <div className="form-group"><label>6. Civil Status</label>
            {editing
              ? <select value={pds.civil_status || ''} onChange={e => setPDS('civil_status', e.target.value)}>
                  <option value="">Select...</option><option>Single</option><option>Married</option><option>Widowed</option><option>Separated</option><option>Other/s</option>
                </select>
              : <p>{pds.civil_status || '—'}{pds.civil_status === 'Other/s' && pds.civil_status_other ? ' – ' + pds.civil_status_other : ''}</p>}
          </div>
          {pds.civil_status === 'Other/s' && field('Please Specify', 'civil_status_other')}
          {validatedField('7. Height (cm)', 'height_cm', { type:'number', min:50, max:250 })}
          {field('8. Weight (kg)', 'weight_kg', 'number')}
          <div className="form-group"><label>9. Blood Type</label>
            {editing
              ? <select value={pds.blood_type || ''} onChange={e => setPDS('blood_type', e.target.value)}>
                  <option value="">Select...</option>{['A+','A-','B+','B-','AB+','AB-','O+','O-'].map(x => <option key={x}>{x}</option>)}
                </select>
              : <p>{pds.blood_type || '—'}</p>}
          </div>

          <SectionHeading>Government IDs</SectionHeading>
          {validatedField('10. UMID ID No.', 'umid_id', { placeholder:'0000-0000000-0' })}
          {validatedField('11. PAG-IBIG (MID) No.', 'pagibig_id', { placeholder:'1234-5678-9012' })}
          {validatedField('12. PhilHealth No.', 'philhealth_no', { placeholder:'12-345678901-2' })}
          {validatedField('PhilSys Card Number (PCN)', 'philsys_no', { placeholder:'1234-5678-9012-3456' })}
          {validatedField('13. SSS No.', 'sss_no', { placeholder:'12-3456789-0' })}
          {validatedField('GSIS BP No.', 'gsis_no', { placeholder:'10 digits' })}
          {validatedField('14. TIN No.', 'tin_no', { placeholder:'123-456-789' })}
          {validatedField('15. Agency Employee No.', 'agency_employee_no', { maxLength: 20 })}

          <SectionHeading>16. Citizenship</SectionHeading>
          <div className="form-group"><label>Type</label>
            {editing
              ? <select value={pds.citizenship || ''} onChange={e => setPDS('citizenship', e.target.value)}>
                  {CITIZENSHIP_TYPES.map(x => <option key={x} value={x}>{x}</option>)}
                </select>
              : <p>{pds.citizenship || '—'}</p>}
          </div>
          {pds.citizenship === 'Dual Citizenship' && (
            <div className="form-group"><label>By</label>
              {editing
                ? <select value={pds.dual_citizenship_type || ''} onChange={e => setPDS('dual_citizenship_type', e.target.value)}>
                    <option value="">Select...</option><option>by birth</option><option>by naturalization</option>
                  </select>
                : <p>{pds.dual_citizenship_type || '—'}</p>}
            </div>
          )}
          {(pds.citizenship === 'Dual Citizenship' || pds.citizenship === 'Other') && field('Country', 'dual_citizenship_country')}

          <SectionHeading>17. Residential Address</SectionHeading>
          <AddressBlock addr={pds.residential_address} editing={editing} onChange={(k,v) => setNested('residential_address', k, v)} />
          <SectionHeading>18. Permanent Address</SectionHeading>
          {editing && <label style={{ gridColumn:'span 2' }}>
            <input type="checkbox" checked={sameAddress} onChange={e => changeSameAddress(e.target.checked)} /> Same as residential address
          </label>}
          <AddressBlock addr={pds.permanent_address} editing={editing} disabled={sameAddress} onChange={(k,v) => setNested('permanent_address', k, v)} />
          <SectionHeading>Contact</SectionHeading>
          {validatedField('19. Telephone No.', 'telephone_no', { type:'tel', placeholder:'0344337788 or +14155552671' })}
          {validatedField('20. Mobile No.', 'mobile_no', { type:'tel', placeholder:'09171234567 or +14155552671' })}
          <div className="form-group"><label>21. E-mail Address</label>
            {identityEditable
              ? <input type="email" value={form.email || ''} onChange={e => setForm(f => ({ ...f, email:e.target.value }))} />
              : <p>{emp.email || '—'}</p>}
          </div>
        </div>
      </SectionCard>

      {/* ===== II. FAMILY BACKGROUND ===== */}
      <SectionCard title="II. Family Background" subtitle="CS Form 212 §II">
        <p style={{ fontWeight:600, marginBottom:8 }}>22. Spouse</p>
        <div className="form-grid">
          {[['surname','Surname'],['first_name','First Name'],['middle_name','Middle Name'],
            ['occupation','Occupation'],['employer','Employer/Business Name'],['business_address','Business Address'],['telephone_no','Telephone No.']
          ].map(([k,lbl]) => (
            <div className="form-group" key={k}>
              <label>{lbl}</label>
              {editing ? <input value={pds.spouse?.[k] || ''} onChange={e => setNested('spouse', k, e.target.value)} /> : <p>{pds.spouse?.[k] || '—'}</p>}
            </div>
          ))}
          <NameExtensionField person={pds.spouse} editing={editing} onChange={(k,v) => setNested('spouse', k, v)} />
        </div>

        <hr style={{ margin:'16px 0', borderColor:'var(--border)' }} />
        <p style={{ fontWeight:600, marginBottom:8 }}>23. Children</p>
        {editing && <button type="button" className="btn btn-secondary btn-sm" style={{ marginBottom:10 }} onClick={addChild}>+ Add Child</button>}
        {(pds.children || []).length === 0 && !editing && <p style={{ color:'var(--text-muted)', fontSize:13 }}>No children recorded.</p>}
        {(pds.children || []).map((c,i) => {
          // Rule 2.6 — a child's date of birth must be after the employee's.
          const childDobInvalid = childDobErrors[i]
          return (
            <div key={i}>
              <div className="responsive-grid" style={{ display:'grid', gridTemplateColumns:'1fr 180px auto', gap:10, marginBottom:childDobInvalid ? 2 : 8, alignItems:'start' }}>
                {editing ? <>
                  <input placeholder="Full Name" value={c.name || ''} onChange={e => setChild(i,'name',e.target.value)} />
                  <input type="date" value={c.date_of_birth || ''}
                    min={pds.date_of_birth || undefined}
                    max={todayStr}
                    onChange={e => {
                      setChild(i,'date_of_birth',e.target.value)
                      setChildDobErrors(s => { const n = { ...s }; delete n[i]; return n })
                    }}
                    onBlur={() => {
                      if (pds.date_of_birth && c.date_of_birth && c.date_of_birth <= pds.date_of_birth) {
                        setChild(i, 'date_of_birth', '')
                        setChildDobErrors(s => ({ ...s, [i]: true }))
                      }
                    }} />
                  <button type="button" className="btn btn-danger btn-sm" onClick={() => removeChild(i)}>✕</button>
                </> : <>
                  <span>{c.name}</span><span style={{ fontSize:12, color:'var(--text-muted)' }}>{c.date_of_birth}</span><span />
                </>}
              </div>
              {childDobInvalid && (
                <small style={{ color:'var(--danger, #dc3545)', display:'block', marginBottom:8 }}>
                  Child's date of birth must be after the employee's date of birth ({pds.date_of_birth}).
                </small>
              )}
            </div>
          )
        })}

        <hr style={{ margin:'16px 0', borderColor:'var(--border)' }} />
        <p style={{ fontWeight:600, marginBottom:8 }}>24. Father's Details</p>
        <div className="form-grid">
          {[['surname','Surname'],['first_name','First Name'],['middle_name','Middle Name']].map(([k,lbl]) => (
            <div className="form-group" key={k}>
              <label>{lbl}</label>
              {editing ? <input value={pds.father?.[k] || ''} onChange={e => setNested('father', k, e.target.value)} /> : <p>{pds.father?.[k] || '—'}</p>}
            </div>
          ))}
          <NameExtensionField person={pds.father} editing={editing} onChange={(k,v) => setNested('father', k, v)} />
        </div>

        <hr style={{ margin:'16px 0', borderColor:'var(--border)' }} />
        <p style={{ fontWeight:600, marginBottom:8 }}>25. Mother's Maiden Name</p>
        <div className="form-grid">
          {[['surname','Surname'],['first_name','First Name'],['middle_name','Middle Name']].map(([k,lbl]) => (
            <div className="form-group" key={k}>
              <label>{lbl}</label>
              {editing ? <input value={pds.mother?.[k] || ''} onChange={e => setNested('mother', k, e.target.value)} /> : <p>{pds.mother?.[k] || '—'}</p>}
            </div>
          ))}
          <NameExtensionField person={pds.mother} editing={editing} onChange={(k,v) => setNested('mother', k, v)} />
        </div>
      </SectionCard>

      {/* ===== III. EDUCATIONAL BACKGROUND ===== */}
      <SectionCard
        title="III. Educational Background"
        subtitle="CS Form 212 §III — item 26"
      >
        <p style={{ fontSize:12, color:'var(--text-muted)', margin:'-4px 0 12px' }}>
          "Vocational/Trade Course" also covers Senior High School (K-12 Grades 11-12) for graduates under the
          current curriculum. Under the pre-K-12 curriculum, students went directly from 4th Year High School to
          College/Tertiary — leave this row blank in that case.
        </p>
        <div className="table-wrapper">
          <table className="repeating-table">
            <thead><tr>
              <th style={{ minWidth:130 }}>Level</th><th style={{ minWidth:180 }}>Name of School</th><th style={{ minWidth:200 }}>Basic Education/Degree/Course</th>
              <th>From</th><th>To</th><th style={{ minWidth:100 }}>Units Earned</th><th>Yr Grad.</th><th style={{ minWidth:160 }}>Scholarship/Honors</th>
            </tr></thead>
            <tbody>
              {(pds.education || EMPTY_PDS.education).map((row,i) => {
                // Rules 2.7 / 2.8 — From/To range and graduation-vs-DOB chronology.
                const from = /^\d{4}$/.test(row.from_year || '') ? parseInt(row.from_year, 10) : null
                const to = /^\d{4}$/.test(row.to_year || '') ? parseInt(row.to_year, 10) : null
                const grad = /^\d{4}$/.test(row.year_graduated || '') ? parseInt(row.year_graduated, 10) : null
                const dobYear = pds.date_of_birth ? new Date(pds.date_of_birth).getFullYear() : null
                const rangeInvalid = from && to && to < from
                const gradInvalid = dobYear && grad && grad < dobYear
                const unitsError = fieldError('units_earned', row.units_earned)
                return (
                  <tr key={i}>
                    <td><strong>{row.level}</strong></td>
                    {editing ? <>
                      <td><input style={{ width:'100%' }} value={row.school || ''} onChange={e => setEdu(i,'school',e.target.value)} /></td>
                      <td><input style={{ width:'100%' }} value={row.course || ''} onChange={e => setEdu(i,'course',e.target.value)} /></td>
                      <td><input style={{ width:76, textAlign:'center', borderColor: rangeInvalid ? 'var(--danger, #dc3545)' : undefined }} value={row.from_year || ''} inputMode="numeric" maxLength={4} onChange={e => setEdu(i,'from_year',e.target.value.replace(/\D/g,''))} /></td>
                      <td><input style={{ width:76, textAlign:'center', borderColor: rangeInvalid ? 'var(--danger, #dc3545)' : undefined }} value={row.to_year || ''} inputMode="numeric" maxLength={4} onChange={e => setEdu(i,'to_year',e.target.value.replace(/\D/g,''))} /></td>
                      <td>
                        <input style={{ width:80, borderColor: unitsError ? 'var(--danger, #dc3545)' : undefined }} value={row.units_earned || ''} inputMode="decimal" onChange={e => setEdu(i,'units_earned',e.target.value.replace(/[^\d.]/g,''))} />
                        {unitsError && <small style={{ display:'block', color:'var(--danger, #dc3545)', fontSize:11 }}>{unitsError}</small>}
                      </td>
                      <td><input style={{ width:76, textAlign:'center', borderColor: gradInvalid ? 'var(--danger, #dc3545)' : undefined }} value={row.year_graduated || ''} inputMode="numeric" maxLength={4} onChange={e => setEdu(i,'year_graduated',e.target.value.replace(/\D/g,''))} /></td>
                      <td><input style={{ width:'100%' }} value={row.scholarship || ''} onChange={e => setEdu(i,'scholarship',e.target.value)} /></td>
                    </> : <>
                      <td>{row.school || '—'}</td><td>{row.course || '—'}</td>
                      <td>{row.from_year || '—'}</td><td>{row.to_year || '—'}</td>
                      <td>{row.units_earned || '—'}</td><td>{row.year_graduated || '—'}</td>
                      <td>{row.scholarship || '—'}</td>
                    </>}
                  </tr>
                )
              })}
              {(pds.education || EMPTY_PDS.education).some(row => {
                const from = /^\d{4}$/.test(row.from_year || '') ? parseInt(row.from_year, 10) : null
                const to = /^\d{4}$/.test(row.to_year || '') ? parseInt(row.to_year, 10) : null
                const grad = /^\d{4}$/.test(row.year_graduated || '') ? parseInt(row.year_graduated, 10) : null
                const dobYear = pds.date_of_birth ? new Date(pds.date_of_birth).getFullYear() : null
                return (from && to && to < from) || (dobYear && grad && grad < dobYear)
              }) && (
                <tr><td colSpan={8}>
                  <small style={{ color:'var(--danger, #dc3545)' }}>
                    Check the highlighted year fields — "To" cannot precede "From", and the graduation year cannot precede the employee's birth year.
                  </small>
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
        {!importMode && <PDSProofPanel employee={emp} slot={5} summary={documentSummary} editing={editing} canUpload={canUploadProof} onChanged={onDocumentsChanged} />}
      </SectionCard>

      {/* ===== IV. CIVIL SERVICE ELIGIBILITY ===== */}
      <SectionCard title="IV. Civil Service Eligibility" subtitle="CS Form 212 §IV — item 27">
        <RepeatingTable
          rows={pds.eligibility}
          editing={editing}
          emptyText="No eligibility records."
          onAdd={() => addRow('eligibility')}
          onChange={(i,k,v) => setRow('eligibility',i,k,v)}
          onRemove={i => removeRow('eligibility',i)}
          columns={[
            { key:'eligibility_name', label:'Career Service / RA 1080 (Board/Bar) / CES / CSEE / Barangay Eligibility / Driver\u2019s License', width:240 },
            { key:'rating',           label:'Rating', width:80 },
            { key:'exam_date',        label:'Date of Examination / Conferment', type:'date', width:150, min:pds.date_of_birth || undefined, validateOnBlur: validateExamDate },
            { key:'exam_place',       label:'Place of Examination / Conferment', width:180 },
            { key:'license_number',   label:'License Number', width:130 },
            { key:'license_validity', label:'Date of Validity', type:'date', width:140, min:pds.date_of_birth || undefined, validateOnBlur: validateLicenseValidity },
          ]}
        />
        {!importMode && <PDSProofPanel employee={emp} slot={1} summary={documentSummary} editing={editing} canUpload={canUploadProof} onChanged={onDocumentsChanged} />}
      </SectionCard>

      {/* ===== V. WORK EXPERIENCE ===== */}
      <SectionCard title="V. Work Experience" subtitle="CS Form 212 §V — item 28 (include private employment, start from most recent)">
        <RepeatingTable
          rows={pds.work_experience}
          editing={editing}
          emptyText="No work experience recorded."
          onAdd={() => addRow('work_experience')}
          onChange={(i,k,v) => setRow('work_experience',i,k,v)}
          onRemove={i => removeRow('work_experience',i)}
          columns={[
            { key:'from_date',             label:'From', type:'date', width:140, min:pds.date_of_birth || undefined, max:todayStr, validateOnBlur: validateFromDate },
            { key:'to_date',               label:'To', type:'date', width:140, min:pds.date_of_birth || undefined, max:todayStr, validateOnBlur: validateToDate },
            { key:'position_title',        label:'Position Title', width:200 },
            { key:'department_agency',     label:'Department / Agency / Office / Company', width:230 },
            { key:'monthly_salary',        label:'Monthly Salary', type:'number', width:120 },
            { key:'salary_grade',          label:'Salary/Job/Pay Grade & Step', width:140 },
            { key:'status_of_appointment', label:'Status of Appointment', width:150 },
            { key:'govt_service',          label:'Gov\u2019t Service', type:'select', options:['No','Yes'], width:100 },
          ]}
        />
        {!importMode && <PDSProofPanel employee={emp} slot={2} summary={documentSummary} editing={editing} canUpload={canUploadProof} onChanged={onDocumentsChanged} />}
      </SectionCard>

      {/* ===== VI. LEARNING AND DEVELOPMENT ===== */}
      <SectionCard title="VI. Learning and Development (L&D) Interventions / Training Programs" subtitle="CS Form 212 §VI — item 29">
        <RepeatingTable
          rows={pds.learning_development}
          editing={editing}
          emptyText="No learning and development records."
          onAdd={() => addRow('learning_development')}
          onChange={(i,k,v) => setRow('learning_development',i,k,v)}
          onRemove={i => removeRow('learning_development',i)}
          columns={[
            { key:'title',        label:'Title of L&D Intervention / Training Program', width:260 },
            { key:'from_date',    label:'From', type:'date', width:140, min:pds.date_of_birth || undefined, max:todayStr, validateOnBlur: validateFromDate },
            { key:'to_date',      label:'To', type:'date', width:140, min:pds.date_of_birth || undefined, max:todayStr, validateOnBlur: validateToDate },
            { key:'num_hours',    label:'No. of Hours', type:'number', width:100,
              validateOnBlur: row => {
                if (!row.num_hours) return null
                const hours = Number(row.num_hours)
                const max = maxPossibleHours(row.from_date, row.to_date)
                return (isNaN(hours) || hours <= 0 || (max !== null && hours > max)) ? 'invalid hours' : null
              } },
            { key:'ld_type',      label:'Type of L&D', type:'select', options:['','Managerial','Supervisory','Technical','Foundation'], width:130 },
            { key:'conducted_by', label:'Conducted / Sponsored By', width:200 },
          ]}
        />
        {!importMode && <PDSProofPanel employee={emp} slot={3} summary={documentSummary} editing={editing} canUpload={canUploadProof} onChanged={onDocumentsChanged} />}
      </SectionCard>

      {/* ===== VII. VOLUNTARY WORK ===== */}
      <SectionCard title="VII. Voluntary Work or Involvement in Civic / Non-Government Organizations" subtitle="CS Form 212 §VII — item 30">
        <RepeatingTable
          rows={pds.voluntary_work}
          editing={editing}
          emptyText="No voluntary work recorded."
          onAdd={() => addRow('voluntary_work')}
          onChange={(i,k,v) => setRow('voluntary_work',i,k,v)}
          onRemove={i => removeRow('voluntary_work',i)}
          columns={[
            { key:'organization',    label:'Name & Address of Organization', width:280 },
            { key:'from_date',       label:'From', type:'date', width:140, min:pds.date_of_birth || undefined, max:todayStr, validateOnBlur: validateFromDate },
            { key:'to_date',         label:'To', type:'date', width:140, min:pds.date_of_birth || undefined, max:todayStr, validateOnBlur: validateToDate },
            { key:'num_hours',       label:'No. of Hours', type:'number', width:100,
              validateOnBlur: row => {
                if (!row.num_hours) return null
                const hours = Number(row.num_hours)
                const max = maxPossibleHours(row.from_date, row.to_date)
                return (isNaN(hours) || hours <= 0 || (max !== null && hours > max)) ? 'invalid hours' : null
              } },
            { key:'position_nature', label:'Position / Nature of Work', width:200 },
          ]}
        />
        {!importMode && <PDSProofPanel employee={emp} slot={4} summary={documentSummary} editing={editing} canUpload={canUploadProof} onChanged={onDocumentsChanged} />}
      </SectionCard>

      {/* ===== VIII. OTHER INFORMATION ===== */}
      <SectionCard title="VIII. Other Information" subtitle="CS Form 212 §VIII — items 31-33">
        <p style={{ fontWeight:600, marginBottom:8 }}>31. Special Skills and Hobbies</p>
        <StringList
          items={pds.skills} editing={editing}
          placeholder="e.g., Public speaking, Photography"
          emptyText="No skills or hobbies recorded."
          suggestions={pdsSuggestions.skills}
          onAdd={() => addItem('skills')}
          onChange={(i,v) => setItem('skills',i,v)}
          onRemove={i => removeItem('skills',i)}
        />

        <hr style={{ margin:'16px 0', borderColor:'var(--border)' }} />
        <p style={{ fontWeight:600, marginBottom:8 }}>32. Non-Academic Distinctions / Recognition</p>
        <StringList
          items={pds.non_academic_distinctions} editing={editing}
          placeholder="e.g., Outstanding Employee 2024"
          emptyText="No distinctions recorded."
          suggestions={pdsSuggestions.non_academic_distinctions}
          onAdd={() => addItem('non_academic_distinctions')}
          onChange={(i,v) => setItem('non_academic_distinctions',i,v)}
          onRemove={i => removeItem('non_academic_distinctions',i)}
        />

        <hr style={{ margin:'16px 0', borderColor:'var(--border)' }} />
        <p style={{ fontWeight:600, marginBottom:8 }}>33. Membership in Association/Organization</p>
        <StringList
          items={pds.memberships} editing={editing}
          placeholder="e.g., Integrated Bar of the Philippines"
          emptyText="No memberships recorded."
          suggestions={pdsSuggestions.memberships}
          onAdd={() => addItem('memberships')}
          onChange={(i,v) => setItem('memberships',i,v)}
          onRemove={i => removeItem('memberships',i)}
        />
      </SectionCard>

      {/* ===== ITEMS 34-40 ===== */}
      <SectionCard title="Questions 34 – 40" subtitle="CS Form 212 page 4">
        {QUESTIONS.map(q => {
          const answer = pds.questions?.[q.key] || {}
          return (
            <div key={q.key} style={{ marginBottom:16, paddingBottom:16, borderBottom:'1px solid var(--border)' }}>
              <div style={{ display:'flex', gap:12, alignItems:'flex-start' }}>
                <strong style={{ minWidth:38, fontSize:13 }}>{q.number}.</strong>
                <div style={{ flex:1 }}>
                  <p style={{ margin:'0 0 8px', fontSize:13 }}>{q.text}</p>
                  {editing ? (
                    <div style={{ display:'flex', flexWrap:'wrap', gap:16, marginBottom:8 }}>
                      {['Yes','No'].map(opt => (
                        <label key={opt} style={{ display:'inline-flex', alignItems:'center', gap:6, cursor:'pointer', fontSize:13, whiteSpace:'nowrap' }}>
                          <input
                            type="radio"
                            name={q.key}
                            style={{ width:'auto', flex:'none', padding:0, margin:0 }}
                            checked={answer.answer === opt}
                            onChange={() => setQuestion(q.key, 'answer', opt)}
                          />
                          {opt}
                        </label>
                      ))}
                    </div>
                  ) : (
                    <p style={{ margin:'0 0 6px' }}>
                      <span className={`badge badge-${answer.answer === 'Yes' ? 'warning' : answer.answer === 'No' ? 'success' : 'default'}`}>
                        {answer.answer || 'Not answered'}
                      </span>
                    </p>
                  )}
                  {(editing ? answer.answer === 'Yes' : answer.answer === 'Yes' && answer.details) && (
                    <div className="form-group" style={{ margin:0 }}>
                      <label style={{ fontSize:12 }}>{q.detailLabel}</label>
                      {editing
                        ? <textarea rows="2" value={answer.details || ''} onChange={e => setQuestion(q.key, 'details', e.target.value)} />
                        : <p style={{ fontSize:13 }}>{answer.details}</p>}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )
        })}
      </SectionCard>

      {/* ===== 41. REFERENCES ===== */}
      <SectionCard title="41. References" subtitle="Persons not related by consanguinity or affinity to the applicant/appointee">
        <RepeatingTable
          rows={pds.references}
          editing={editing}
          emptyText="No references recorded."
          onAdd={() => addRow('references')}
          onChange={(i,k,v) => setRow('references',i,k,v)}
          onRemove={i => removeRow('references',i)}
          columns={[
            { key:'name',    label:'Name', width:220 },
            { key:'address', label:'Office / Residential Address', width:280 },
            { key:'contact', label:'Contact No. and/or Email', width:200 },
          ]}
        />
      </SectionCard>

      {/* ===== 42. GOVERNMENT ISSUED ID ===== */}
      <SectionCard title="42. Government Issued ID" subtitle="Required for the oath — e.g. Passport, GSIS, SSS, PRC, Driver's License">
        <div className="form-grid">
          {[['id_type','Government Issued ID'],['id_number','ID / License / Passport No.'],
            ['date_place_issuance','Place of Issuance']].map(([k,lbl]) => (
            <div className="form-group" key={k}>
              <label>{lbl}</label>
              {editing
                ? <input value={pds.government_id?.[k] || ''} onChange={e => setNested('government_id', k, e.target.value)} />
                : <p>{pds.government_id?.[k] || '—'}</p>}
            </div>
          ))}
          <div className="form-group">
            <label>Date Accomplished</label>
            {editing
              ? <input type="date" value={pds.government_id?.date_accomplished || ''} onChange={e => setNested('government_id', 'date_accomplished', e.target.value)} />
              : <p>{pds.government_id?.date_accomplished || '—'}</p>}
          </div>
        </div>
        {!importMode && <PDSProofPanel employee={emp} slot={6} summary={documentSummary} editing={editing} canUpload={canUploadProof} onChanged={onDocumentsChanged} />}
      </SectionCard>
    </>
  )
}
