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
import { AnimatePresence, motion, useDragControls, useIsPresent } from 'framer-motion'
import {
  DURATION, EASE_IN, EASE_IN_OUT, EASE_OUT, POPOVER_SCALE, RUBBER_BAND, exitDuration, offsetFromCenter, recentPointerOrigin,
} from '../motion/tokens'
import { SuccessPulse } from '../motion/primitives'

const DISMISS_DISTANCE = 140

// The dialog is centred, so its starting offset can be derived from the
// viewport without measuring: it grows out of the button that opened it.
function triggerOffset() {
  const viewport = { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight }
  return offsetFromCenter(viewport, recentPointerOrigin())
}

// ── Shared overlay / modal shell ──────────────────────────────────────────
function ModalShell({ maxWidth = 420, onClose, children }) {
  const [from] = useState(triggerOffset)
  const dragControls = useDragControls()
  const isPresent = useIsPresent()
  return (
    <motion.div
      className="modal-overlay"
      data-motion-managed=""
      aria-hidden={isPresent ? undefined : 'true'}
      inert={isPresent ? undefined : ''}
      style={isPresent ? undefined : { pointerEvents: 'none' }}
      onClick={onClose}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: { duration: DURATION.dropdown * 0.75, ease: EASE_OUT } }}
      exit={{ opacity: 0, transition: { duration: exitDuration(DURATION.enter), ease: EASE_IN } }}
    >
      <motion.div
        className="modal"
        data-draggable=""
        style={{ maxWidth }}
        onClick={e => e.stopPropagation()}
        // x and y follow different curves, so the dialog travels along an arc.
        initial={{ opacity: 0, scale: POPOVER_SCALE, x: from.x, y: from.y }}
        animate={{
          opacity: 1, scale: 1, x: 0, y: 0,
          transition: { duration: DURATION.enter, ease: EASE_OUT, y: { duration: DURATION.enter, ease: EASE_IN_OUT } },
        }}
        exit={{
          opacity: 0, scale: POPOVER_SCALE, x: from.x, y: from.y,
          transition: { duration: exitDuration(DURATION.enter), ease: EASE_IN },
        }}
        drag="y"
        dragListener={false}
        dragControls={dragControls}
        dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={RUBBER_BAND}
        dragSnapToOrigin
        dragTransition={{ bounceStiffness: 500, bounceDamping: 50 }}
        onPointerDown={event => {
          if (event.target.closest('.modal-header') && !event.target.closest('button, a, input, select, textarea')) {
            dragControls.start(event)
          }
        }}
        onDragEnd={(_, info) => { if (info.offset.y > DISMISS_DISTANCE) onClose?.() }}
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
        <h3 style={{ color: 'var(--success)' }}><SuccessPulse>✓</SuccessPulse> {title}</h3>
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
      modal = <ErrorModal key="app-modal" title={state.title} message={state.message} onClose={close} />
    } else if (state.type === 'alert') {
      modal = <AlertModal key="app-modal" title={state.title} message={state.message} onClose={close} />
    } else if (state.type === 'success') {
      modal = <SuccessModal key="app-modal" title={state.title} message={state.message} onClose={close} />
    } else if (state.type === 'confirm') {
      modal = (
        <ConfirmModal key="app-modal"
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

  return { modal: <AnimatePresence>{modal}</AnimatePresence>, showError, showAlert, showSuccess, showConfirm, closeModal: close }
}
