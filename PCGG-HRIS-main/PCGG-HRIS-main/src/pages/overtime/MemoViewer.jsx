import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { apiBlob } from '../../utils/api'
import { saveBlob } from '../../utils/download'

// Types the browser can display itself. Anything else (Word files) is download-only.
const VIEWABLE = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
}

function extensionOf(name) {
  return String(name || '').split('.').pop().toLowerCase()
}

export default function MemoViewer({ request, onClose }) {
  const name = request.memo?.original_name || 'overtime-memo'
  const type = VIEWABLE[extensionOf(name)]
  const endpoint = `/overtime/${request.id}/memo`
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const closeRef = useRef(null)

  useEffect(() => {
    closeRef.current?.focus()
    const onKey = event => { if (event.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => {
    if (!type) return
    let cancelled = false
    let objectUrl
    setUrl('')
    setError('')
    apiBlob(endpoint).then(blob => {
      if (cancelled) return
      // Force the MIME type from the extension so the preview never depends on response headers.
      objectUrl = URL.createObjectURL(new Blob([blob], { type }))
      setUrl(objectUrl)
    }).catch(err => {
      if (!cancelled) setError(`Could not load the memo: ${err.message}`)
    })
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [endpoint, type])

  const download = async () => {
    try {
      saveBlob(await apiBlob(endpoint), name)
    } catch (err) {
      setError(`Could not download the memo: ${err.message}`)
    }
  }

  const title = `Memo for ${request.overtime_id}`
  const isImage = type && type.startsWith('image/')

  // Portal + stopPropagation: this can open from inside another dialog without closing it.
  return createPortal(
    <div className="modal-overlay" onClick={event => { event.stopPropagation(); onClose() }}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={{ maxWidth: 960, width: '100%', display: 'flex', flexDirection: 'column' }}
        onClick={event => event.stopPropagation()}
      >
        <div className="modal-header">
          <div style={{ minWidth: 0 }}>
            <h3>{title}</h3>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', overflowWrap: 'anywhere' }}>{name}</div>
          </div>
          <button type="button" className="close-btn" aria-label="Close memo" onClick={onClose}>×</button>
        </div>
        <div className="modal-body" style={{ padding: 0, background: 'var(--bg-secondary)', minHeight: 200 }}>
          {!type && (
            <p style={{ padding: 24 }} role="status">
              Word documents can't be previewed in the browser. Use Download to open this memo.
            </p>
          )}
          {type && error && <p role="alert" style={{ padding: 24 }}>{error}</p>}
          {type && !error && !url && <p role="status" style={{ padding: 24 }}>Loading memo...</p>}
          {type && !error && url && (isImage
            ? <img src={url} alt={title} style={{ display: 'block', maxWidth: '100%', maxHeight: '75vh', margin: '0 auto', objectFit: 'contain' }} />
            : <iframe src={url} title={title} style={{ display: 'block', width: '100%', height: '75vh', border: 0 }} />)}
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={download}>Download</button>
          <button ref={closeRef} type="button" className="btn btn-primary" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>,
    document.body
  )
}
