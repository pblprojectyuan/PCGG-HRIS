import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { THEMES, useTheme } from '../../context/ThemeContext'
import { api, apiGet } from '../../utils/api'
import { PROFILE_CONTACT_KEYS, prepareProfileContactUpdate, profileContactErrors, profileContactValues } from '../../modules/core-hr/profile-contact'
import { updateFormattedPDSInput, pdsInputMaxLength } from '../../utils/pdsValidation'
import PageGuide from '../../components/PageGuide'
import ProfileAvatar from '../../components/ProfileAvatar'
import ProfilePhotoControls from '../../components/ProfilePhotoControls'
import useReconnectVersion from '../../hooks/useReconnectVersion'
import './Settings.css'

const CONTACT_FIELDS = [
  { key: 'email', label: 'PDS contact email', type: 'email', autoComplete: 'email', inputMode: 'email', hint: 'Use the format name@domain.com.' },
  { key: 'mobile_no', label: 'Mobile number', type: 'tel', autoComplete: 'tel', inputMode: 'tel', hint: 'Digits only. Philippine: 09171234567. Other countries: + and country code, e.g. +14155552671.' },
  { key: 'telephone_no', label: 'Telephone / landline', type: 'tel', autoComplete: 'off', inputMode: 'tel', hint: 'Digits only. Philippine: area code first, e.g. 0344337788. Other countries: + and country code.' },
]

export default function Settings() {
  const reconnectVersion = useReconnectVersion()
  const { user } = useAuth()
  const { theme } = useTheme()
  const employeeId = user?.emp_id
  const endpoint = employeeId ? `/employees/${encodeURIComponent(employeeId)}` : null
  const [profile, setProfile] = useState(null)
  const [draft, setDraft] = useState(() => profileContactValues(null))
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const [needsReload, setNeedsReload] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [touched, setTouched] = useState({})
  const [retry, setRetry] = useState(0)
  const draftRef = useRef(draft)
  const profileRef = useRef(profile)
  const savingRef = useRef(saving)
  const loadSequence = useRef(0)
  draftRef.current = draft
  profileRef.current = profile
  savingRef.current = saving

  useEffect(() => {
    let cancelled = false
    const sequence = ++loadSequence.current
    setLoadError('')
    async function load() {
      try {
        if (!endpoint) throw new Error('No linked employee record.')
        const employee = await apiGet(endpoint)
        if (employee?.emp_id !== employeeId) throw new Error('Employee profile response did not match the signed-in user.')
        if (!cancelled && sequence === loadSequence.current && !savingRef.current) {
          const original = profileContactValues(profileRef.current)
          const hasDraft = PROFILE_CONTACT_KEYS.some(key => draftRef.current[key] !== original[key])
          setProfile(employee)
          if (!hasDraft) {
            setDraft(profileContactValues(employee))
            setSubmitted(false)
            setTouched({})
            setSaveError('')
          }
          setNeedsReload(false)
        }
      } catch (err) {
        if (!cancelled && sequence === loadSequence.current && !savingRef.current) {
          console.error('Settings profile load failed:', err)
          setLoadError(endpoint ? 'Your profile could not be loaded. Try again, or contact HR if the problem continues.'
            : 'Your account is not linked to an employee record. Contact HR to set up your profile.')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    load()
    return () => { cancelled = true }
  }, [endpoint, employeeId, retry, reconnectVersion])

  const errors = profileContactErrors(draft)
  const original = profileContactValues(profile)
  const changed = PROFILE_CONTACT_KEYS.some(key => draft[key] !== original[key])
  const showError = key => (submitted || touched[key]) && !!errors[key]

  async function saveContact(event) {
    event.preventDefault()
    if (saving || needsReload) return
    setSubmitted(true)
    setMessage('')
    setSaveError('')
    if (Object.values(errors).some(Boolean)) return
    loadSequence.current += 1
    setSaving(true)
    let committed = false
    try {
      const payload = prepareProfileContactUpdate(draft)
      await api(`${endpoint}/contact`, { method: 'PATCH', body: payload })
      committed = true
      setDraft(payload)
      const updated = await apiGet(endpoint)
      if (updated?.emp_id !== employeeId) throw new Error('Employee profile response did not match the signed-in user.')
      setProfile(updated)
      setDraft(profileContactValues(updated))
      setSubmitted(false)
      setTouched({})
      setMessage('Your contact details have been saved.')
    } catch (err) {
      console.error('Settings contact update failed:', err)
      if (committed) {
        setNeedsReload(true)
        setSaveError('Your contact details were saved, but the updated profile could not be loaded. Select Reload profile to check the saved details before editing again.')
      } else {
        setSaveError(err instanceof RangeError || (err instanceof Error && !(err instanceof TypeError) && err.message && !/internal server error|^API error/i.test(err.message))
          ? err.message
          : 'Your contact details could not be saved. Your changes are still here; please try again.')
      }
    } finally {
      setSaving(false)
    }
  }

  function cancelChanges() {
    setDraft(original)
    setSubmitted(false)
    setTouched({})
    setSaveError('')
    setMessage('')
  }

  return <div className="settings-page">
    <PageGuide pageId="settings" />
    <div className="page-header">
      <div className="page-header-left">
        <h2>Settings</h2>
        <p>Manage your personal profile, account security, and workspace appearance.</p>
      </div>
    </div>
    <div className="settings-grid">
      <section className="card settings-profile-card" aria-labelledby="settings-profile-heading">
        <div className="card-header"><h3 id="settings-profile-heading">Profile management</h3>
          <Link to="/my-profile?tab=pds" className="btn btn-secondary">Open full PDS</Link>
        </div>
        <div className="card-body">
          {loading && <p role="status">Loading your profile...</p>}
          {loadError && <div className="alert alert-danger" role="alert">{loadError}
            {endpoint && <button type="button" className="btn btn-secondary" onClick={() => setRetry(value => value + 1)}>Retry profile</button>}
          </div>}
          {!loading && profile && <>
            <div className="settings-identity">
              <ProfileAvatar className="settings-avatar" />
              <div><h4>{profile.first_name} {profile.last_name}</h4><p>{user.role}</p></div>
            </div>
            <ProfilePhotoControls />
            <dl className="settings-profile-details">
              <div><dt>Employee ID</dt><dd>{profile.emp_id}</dd></div>
              <div><dt>Department</dt><dd>{profile.department || 'Not assigned'}</dd></div>
              <div><dt>Position</dt><dd>{profile.position_title || profile.position || 'Not assigned'}</dd></div>
              <div><dt>Registered account email</dt><dd>{user.email || 'Not registered'}</dd></div>
            </dl>
            <p className="settings-note">Your name, role, and employment details are maintained by HR. Contact details below update your PDS, not your registered account email.</p>
            {message && <div className="alert alert-success" role="status">{message}</div>}
            {saveError && <div className="alert alert-danger" role="alert">{saveError}
              {needsReload && <button type="button" className="btn btn-secondary" onClick={() => setRetry(value => value + 1)}>Reload profile</button>}
            </div>}
            <form onSubmit={saveContact} noValidate>
              <fieldset disabled={saving || needsReload} className="settings-contact-fields">
                <legend>Contact details</legend>
                <div className="settings-contact-grid">
                {CONTACT_FIELDS.map(field => <div className={`form-group ${field.key === 'email' ? 'full-width' : ''}`} key={field.key}>
                  <label htmlFor={`settings-${field.key}`}>{field.label}</label>
                  <input id={`settings-${field.key}`} name={field.key} type={field.type} autoComplete={field.autoComplete} inputMode={field.inputMode}
                    value={draft[field.key]} aria-invalid={showError(field.key)}
                    aria-describedby={showError(field.key) ? `settings-${field.key}-error` : field.hint ? `settings-${field.key}-hint` : undefined}
                    maxLength={pdsInputMaxLength(field.key)}
                    onBlur={() => setTouched(current => ({ ...current, [field.key]: true }))}
                    onChange={event => { updateFormattedPDSInput(field.key, event, draft[field.key], value => setDraft(current => ({ ...current, [field.key]: value }))); setMessage(''); setSaveError('') }} />
                  {field.hint && <small id={`settings-${field.key}-hint`} className="settings-note">{field.hint}</small>}
                  {showError(field.key) && <p id={`settings-${field.key}-error`} className="settings-field-error" role="alert">{errors[field.key]}</p>}
                </div>)}
                </div>
                <div className="settings-form-actions">
                  <button type="button" className="btn btn-secondary" disabled={!changed} onClick={cancelChanges}>Cancel changes</button>
                  <button type="submit" className="btn btn-primary" disabled={!changed}>{saving ? 'Saving...' : 'Save contact details'}</button>
                </div>
              </fieldset>
            </form>
          </>}
        </div>
      </section>
      <aside className="settings-shortcuts" aria-label="Other personal settings">
        <section className="card">
          <div className="card-header"><h3>Account security</h3></div>
          <div className="card-body">
            <p>Review your registered email verification and manage your password.</p>
            <Link to="/account/security" className="btn btn-secondary">Manage account security</Link>
            <p className="settings-note">Password management remains available in <Link to="/my-profile">My Profile</Link>.</p>
          </div>
        </section>
        <section className="card">
          <div className="card-header"><h3>Appearance</h3></div>
          <div className="card-body">
            <p>Choose Classic, Soft Navy, Deep Navy, or Dark for this browser.</p>
            <p className="settings-note">Current theme: <strong>{THEMES.find(option => option.id === theme).name}</strong></p>
            <Link to="/settings/appearance" className="btn btn-secondary">Change appearance</Link>
          </div>
        </section>
      </aside>
    </div>
  </div>
}
