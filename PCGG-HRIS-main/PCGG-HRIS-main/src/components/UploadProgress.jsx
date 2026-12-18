import { useCallback, useRef, useState } from 'react'
import { apiUpload } from '../utils/api'
import './UploadProgress.css'

// "0.1 MB / 0.2 MB" style sizes. Below 0.1 MB, KB reads better than "0.0 MB".
export function formatBytes(bytes = 0) {
  if (bytes >= 1024 * 1024 * 0.1) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`
  return `${bytes} B`
}

function kindOf(file) {
  const name = (file?.name || '').toLowerCase()
  if (/\.(png|jpe?g|gif|webp)$/.test(name)) return 'IMG'
  if (name.endsWith('.pdf')) return 'PDF'
  if (name.endsWith('.csv')) return 'CSV'
  if (/\.xlsx?$/.test(name)) return 'XLS'
  if (/\.docx?$/.test(name)) return 'DOC'
  return 'FILE'
}

// Let the bar finish filling (and the tick draw) before a dialog closes or the
// page moves on. Instant when the user prefers reduced motion.
export function afterUploadSettles(ms = 750) {
  const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
  // No pause under the test runner: it is purely visual.
  if (reduce || import.meta.env?.MODE === 'test') return Promise.resolve()
  return new Promise(resolve => setTimeout(resolve, ms))
}

/**
 * Upload status for one or more files. Drives <UploadProgress />.
 *   status: 'idle' | 'ready' | 'uploading' | 'done' | 'error'
 *   upload(endpoint, body, { method }) sends via apiUpload and tracks bytes sent;
 *   it resolves/rejects like the request, so callers keep their own messages.
 */
export function useUploadProgress() {
  const [state, setState] = useState({ status: 'idle', loaded: 0, total: 0 })
  const latest = useRef(0)

  const attach = useCallback(file => {
    latest.current += 1
    setState(file ? { status: 'ready', loaded: 0, total: file.size || 0 } : { status: 'idle', loaded: 0, total: 0 })
  }, [])

  const upload = useCallback(async (endpoint, body, options = {}) => {
    const run = ++latest.current
    setState(current => ({ status: 'uploading', loaded: 0, total: current.total }))
    try {
      const result = await apiUpload(endpoint, body, {
        ...options,
        onProgress: ({ loaded, total }) => {
          if (run === latest.current) setState({ status: 'uploading', loaded, total })
        },
      })
      if (run === latest.current) setState(current => ({ status: 'done', loaded: current.total || current.loaded, total: current.total || current.loaded }))
      return result
    } catch (error) {
      if (run === latest.current) setState(current => ({ ...current, status: 'error' }))
      throw error
    }
  }, [])

  return { ...state, attach, upload, reset: () => attach(null) }
}

/**
 * The attached-file card: slides in when a file is chosen, then shows bytes sent
 * ("0.1 MB / 0.2 MB") and a bar that eases toward the real progress (600 ms
 * ease-out, see --upload-speed / --upload-ease in UploadProgress.css).
 * `files` lets a multi-file picker (e.g. PDS workbooks) show one combined card.
 */
export default function UploadProgress({ file, files, status = 'ready', loaded = 0, total, onRemove, label }) {
  const list = files || (file ? [file] : [])
  if (!list.length) return null
  const size = total || list.reduce((sum, item) => sum + (item.size || 0), 0)
  const sent = status === 'done' ? size : Math.min(loaded, size)
  const ratio = status === 'done' ? 1 : size ? sent / size : 0
  const percent = Math.round(ratio * 100)
  const name = label || (list.length === 1 ? list[0].name : `${list.length} files`)
  const kind = list.length === 1 ? kindOf(list[0]) : 'FILES'

  let meta
  if (status === 'uploading') meta = `${formatBytes(sent)} / ${formatBytes(size)} · ${percent}%`
  else if (status === 'done') meta = `${formatBytes(size)} / ${formatBytes(size)} · Uploaded`
  else if (status === 'error') meta = `${formatBytes(sent)} / ${formatBytes(size)} · Upload failed`
  else meta = `${formatBytes(0)} / ${formatBytes(size)} · Ready to upload`

  return (
    <div className={`upload-card upload-card--${status}`} data-kind={kind}>
      <span className="upload-card__icon" aria-hidden="true">{kind}</span>
      <div className="upload-card__body">
        <div className="upload-card__row">
          <span className="upload-card__name" title={name}>{name}</span>
          {status === 'done' && (
            <svg className="upload-card__check" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          )}
          {onRemove && status !== 'uploading' && (
            <button type="button" className="upload-card__remove" onClick={onRemove} aria-label={`Remove ${name}`}>×</button>
          )}
        </div>
        <div className="upload-card__track" role="progressbar" aria-label={`Upload progress for ${name}`}
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <span className="upload-card__fill" style={{ transform: `scaleX(${ratio})` }} />
        </div>
        <span className="upload-card__meta">{meta}</span>
        {/* Announce only the start and the end, not every percent. */}
        <span className="doc-sr-only" role="status">
          {status === 'uploading' ? `Uploading ${name}` : status === 'done' ? `${name} uploaded` : status === 'error' ? `${name} was not uploaded` : ''}
        </span>
      </div>
    </div>
  )
}
