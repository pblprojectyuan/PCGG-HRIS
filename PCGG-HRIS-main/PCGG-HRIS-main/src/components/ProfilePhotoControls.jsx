import { useEffect, useRef, useState } from 'react'
import { useProfilePhoto } from '../context/ProfilePhotoContext'
import { ProfilePhotoReloadError, validateProfilePhotoFile } from '../modules/core-hr/profile-photo'

export default function ProfilePhotoControls() {
  const { savePhoto, loading } = useProfilePhoto()
  const input = useRef(null)
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState('')
  const [decoded, setDecoded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  function reset() {
    setFile(null)
    setPreview('')
    setDecoded(false)
    if (input.current) input.current.value = ''
  }

  function choose(event) {
    const selected = event.target.files[0]
    if (!selected) return
    setError('')
    setMessage('')
    const problem = validateProfilePhotoFile(selected)
    reset()
    if (problem) { setError(problem); return }
    try {
      setPreview(URL.createObjectURL(selected))
      setFile(selected)
    } catch (err) {
      console.error('Profile photo preview failed:', err)
      setError('This photo could not be previewed. Choose the file again.')
    }
  }

  async function save() {
    if (!file || !decoded || busy) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await savePhoto(file)
      reset()
      setMessage('Your profile photo has been saved.')
    } catch (err) {
      console.error('Profile photo save failed:', err)
      if (err instanceof ProfilePhotoReloadError) { reset(); return }
      setError(`Your photo could not be saved. ${err.message || 'Please try again.'}`)
    } finally { setBusy(false) }
  }

  return <div className="settings-photo-controls">
    <input ref={input} type="file" accept=".jpg,.jpeg,.png" aria-label="Choose profile photo"
      hidden disabled={busy || loading} onChange={choose} />
    <div className="settings-photo-actions">
      <button type="button" className="btn btn-secondary" disabled={busy || loading} onClick={() => input.current.click()}>Change profile photo</button>
      <p className="settings-note">JPEG or PNG, up to 2 MB. Preview first, then save.</p>
    </div>
    {preview && <div className="settings-photo-preview">
      <img src={preview} alt="Selected profile photo preview" onLoad={() => setDecoded(true)}
        onError={() => { setDecoded(false); setError('This image could not be read. Choose another JPEG or PNG photo.') }} />
      <div><p className="settings-photo-filename">{file.name}</p>
        <div className="settings-photo-actions">
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => { reset(); setError(''); setMessage('') }}>Cancel photo</button>
          <button type="button" className="btn btn-primary" disabled={busy || !decoded} onClick={save}>{busy ? 'Saving photo...' : 'Save profile photo'}</button>
        </div>
      </div>
    </div>}
    {error && <p className="alert alert-danger" role="alert">{error}</p>}
    {message && <p className="alert alert-success" role="status">{message}</p>}
  </div>
}
