/**
 * AppModals — Shared modal primitives used across the entire application.
 *
 * Usage:
 *   import { useModal, AlertModal, ConfirmModal, InfoModal } from '../components/AppModals'
 *
 *   const { modal, showAlert, showConfirm, showInfo, closeModal } = useModal()
 *   ...
 *   <modal.Component {...modal.props} />
 *
 * Or use the components directly with local state.
 */
import { useState } from 'react'
import { motion } from 'framer-motion'

// ── Shared overlay / modal shell ──────────────────────────────────────────
function ModalShell({ maxWidth = 420, onClose, children }) {
  return (
    <motion.div
      className="modal-overlay"
      onClick={onClose}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.15 }}
    >
      <motion.div
        className="modal"
        style={{ maxWidth }}
        onClick={e => e.stopPropagation()}
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.2, ease: 'easeOut' }}
      >
        {children}
      </motion.div>
    </motion.div>
  )
}

// ── Alert Modal (OK only) ─────────────────────────────────────────────────
export function AlertModal({ title = 'Notice', message, onClose }) {
  if (!message) return null
  return (
    <ModalShell onClose={onClose}>
      <div className="modal-header">
        <h3>{title}</h3>
        <button className="close-btn" onClick={onClose}>×</button>
      </div>
      <div className="modal-body">
        <p style={{ margin: 0, fontSize: 14, whiteSpace: 'pre-wrap' }}>{message}</p>
      </div>
      <div className="modal-footer">
        <button className="btn btn-primary" onClick={onClose}>OK</button>
      </div>
    </ModalShell>
  )
}

// ── Error Modal (red header) ──────────────────────────────────────────────
export function ErrorModal({ title = 'Error', message, onClose }) {
  if (!message) return null
  return (
    <ModalShell onClose={onClose}>
      <div className="modal-header" style={{ borderBottom: '2px solid var(--danger)' }}>
        <h3 style={{ color: 'var(--danger)' }}>⚠ {title}</h3>
        <button className="close-btn" onClick={onClose}>×</button>
      </div>
      <div className="modal-body">
        <p style={{ margin: 0, fontSize: 14, whiteSpace: 'pre-wrap' }}>{message}</p>
      </div>
      <div className="modal-footer">
        <button className="btn btn-primary" onClick={onClose}>OK</button>
      </div>
    </ModalShell>
  )
}

// ── Confirm Modal (Cancel + Confirm) ─────────────────────────────────────
export function ConfirmModal({
  title = 'Confirm',
  message,
  confirmLabel = 'Confirm',
  confirmClass = 'btn-danger',
  onConfirm,
  onCancel,
}) {
  if (!message) return null
  return (
    <ModalShell onClose={onCancel}>
      <div className="modal-header">
        <h3>{title}</h3>
        <button className="close-btn" onClick={onCancel}>×</button>
      </div>
      <div className="modal-body">
        <p style={{ margin: 0, fontSize: 14, whiteSpace: 'pre-wrap' }}>{message}</p>
      </div>
      <div className="modal-footer">
        <button className="btn btn-secondary" onClick={onCancel}>Cancel</button>
        <button className={`btn ${confirmClass}`} onClick={onConfirm}>
          {confirmLabel}
        </button>
      </div>
    </ModalShell>
  )
}

// ── Success Modal (green header) ──────────────────────────────────────────
export function SuccessModal({ title = 'Success', message, onClose }) {
  if (!message) return null
  return (
    <ModalShell onClose={onClose}>
      <div className="modal-header" style={{ borderBottom: '2px solid var(--success)' }}>
        <h3 style={{ color: 'var(--success)' }}>✓ {title}</h3>
        <button className="close-btn" onClick={onClose}>×</button>
      </div>
      <div className="modal-body">
        <p style={{ margin: 0, fontSize: 14, whiteSpace: 'pre-wrap' }}>{message}</p>
      </div>
      <div className="modal-footer">
        <button className="btn btn-primary" onClick={onClose}>OK</button>
      </div>
    </ModalShell>
  )
}

// ── useModal hook — manages a single modal slot ───────────────────────────
/**
 * Returns helpers to imperatively show modals.
 *
 * const { modal, showError, showAlert, showConfirm, showSuccess } = useModal()
 * ...render: {modal}
 */
export function useModal() {
  const [state, setState] = useState(null)

  const close = () => setState(null)

  const showError = (message, title) =>
    setState({ type: 'error', message, title })

  const showAlert = (message, title) =>
    setState({ type: 'alert', message, title })

  const showSuccess = (message, title) =>
    setState({ type: 'success', message, title })

  const showConfirm = ({ title, message, confirmLabel, confirmClass, onConfirm }) =>
    setState({ type: 'confirm', title, message, confirmLabel, confirmClass, onConfirm })

  let modal = null
  if (state) {
    if (state.type === 'error') {
      modal = <ErrorModal title={state.title} message={state.message} onClose={close} />
    } else if (state.type === 'alert') {
      modal = <AlertModal title={state.title} message={state.message} onClose={close} />
    } else if (state.type === 'success') {
      modal = <SuccessModal title={state.title} message={state.message} onClose={close} />
    } else if (state.type === 'confirm') {
      modal = (
        <ConfirmModal
          title={state.title}
          message={state.message}
          confirmLabel={state.confirmLabel}
          confirmClass={state.confirmClass}
          onConfirm={() => { close(); state.onConfirm() }}
          onCancel={close}
        />
      )
    }
  }

  return { modal, showError, showAlert, showSuccess, showConfirm, closeModal: close }
}
