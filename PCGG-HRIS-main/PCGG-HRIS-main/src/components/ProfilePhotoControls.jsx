import { useEffect, useRef, useState } from 'react'
import Cropper from 'react-easy-crop'
import { useProfilePhoto } from '../context/ProfilePhotoContext'
import UploadProgress, { afterUploadSettles } from './UploadProgress'
import { ProfilePhotoReloadError, cropProfilePhoto, loadImage, validateProfilePhotoFile } from '../modules/core-hr/profile-photo'

const MIN_ZOOM = 1
const MAX_ZOOM = 3

export default function ProfilePhotoControls() {
  const { savePhoto, loading } = useProfilePhoto()
  const input = useRef(null)
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState('')
  const [decoded, setDecoded] = useState(false)
  const [crop, setCrop] = useState({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(MIN_ZOOM)
  const [area, setArea] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState({ status: 'ready', loaded: 0, total: 0 })
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  function reset() {
    setFile(null)
    setPreview('')
    setDecoded(false)
    setCrop({ x: 0, y: 0 })
    setZoom(MIN_ZOOM)
    setArea(null)
    setSending({ status: 'ready', loaded: 0, total: 0 })
    if (input.current) input.current.value = ''
  }

  async function choose(event) {
    const selected = event.target.files[0]
    if (!selected) return
    setError('')
    setMessage('')
    const problem = validateProfilePhotoFile(selected)
    reset()
    if (problem) { setError(problem); return }
    let url = ''
    try {
      url = URL.createObjectURL(selected)
      setPreview(url)
      setFile(selected)
      await loadImage(url)
      setDecoded(true)
    } catch (err) {
      console.error('Profile photo preview failed:', err)
      if (url) reset()
      setError('This image could not be read. Choose another JPEG or PNG photo.')
    }
  }

  async function save() {
    if (!file || !decoded || !area || busy) return
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const cropped = await cropProfilePhoto(preview, area)
      setSending({ status: 'uploading', loaded: 0, total: cropped.size || 0 })
      try {
        await savePhoto(cropped, ({ loaded, total }) => setSending({ status: 'uploading', loaded, total }))
      } catch (err) {
        setSending(current => ({ ...current, status: 'error' }))
        throw err
      }
      setSending(current => ({ ...current, status: 'done' }))
      await afterUploadSettles()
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
      <p className="settings-note">JPEG or PNG, up to 2 MB. Crop to a square, then save.</p>
    </div>
    {preview && decoded && <div className="settings-photo-preview">
      <div className="settings-photo-cropper" role="group" aria-label="Crop profile photo">
        <Cropper image={preview} crop={crop} zoom={zoom} minZoom={MIN_ZOOM} maxZoom={MAX_ZOOM} aspect={1}
          cropShape="round" showGrid={false} objectFit="cover" mediaProps={{ alt: 'Selected profile photo preview' }}
          onCropChange={setCrop} onZoomChange={setZoom} onCropComplete={(_, pixels) => setArea(pixels)} />
      </div>
      <div className="settings-photo-crop-panel">
        <UploadProgress file={file} status={sending.status} loaded={sending.loaded}
          total={sending.total || undefined} />
        <p className="settings-note">Drag the photo to position it. Use the slider or scroll to zoom.</p>
        <label className="settings-photo-zoom" htmlFor="settings-photo-zoom">Zoom
          <input id="settings-photo-zoom" type="range" min={MIN_ZOOM} max={MAX_ZOOM} step={0.01} value={zoom}
            disabled={busy} onChange={event => setZoom(Number(event.target.value))} />
        </label>
        <div className="settings-photo-actions">
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => { reset(); setError(''); setMessage('') }}>Cancel photo</button>
          <button type="button" className="btn btn-primary" disabled={busy || !area} onClick={save}>{busy ? 'Saving photo...' : 'Save profile photo'}</button>
        </div>
      </div>
    </div>}
    {error && <p className="alert alert-danger" role="alert">{error}</p>}
    {message && <p className="alert alert-success" role="status">{message}</p>}
  </div>
}
