import { useNavigate } from 'react-router-dom'

// Returns to the previous in-app page; pages opened directly by URL fall back to their parent module.
export default function BackButton({ fallback, label = 'Back' }) {
  const navigate = useNavigate()
  const goBack = () => {
    if (window.history.state?.idx > 0) navigate(-1)
    else navigate(fallback, { replace: true })
  }
  return (
    <button type="button" className="btn btn-secondary back-button no-print" onClick={goBack}>
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
        <path d="M15 18l-6-6 6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {label}
    </button>
  )
}
