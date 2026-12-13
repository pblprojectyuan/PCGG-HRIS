import { AnimatePresence, motion } from 'framer-motion'
import { DURATION, EASE_IN, EASE_IN_OUT, EASE_OUT, KNOB_STRETCH, exitDuration } from './tokens'

const KNOB_TRAVEL = 16

/**
 * Accessible switch built on a native checkbox. The knob stretches 12% along
 * its direction of travel while it moves, and while it is held it simply holds
 * the stretched pose instead of tweening.
 */
export function MotionSwitch({ checked, onChange, disabled, children, className = '' }) {
  return (
    <label className={`motion-switch ${checked ? 'is-on' : ''} ${disabled ? 'is-disabled' : ''} ${className}`.trim()}>
      <input type="checkbox" className="motion-switch-input" checked={checked} disabled={disabled}
        onChange={event => onChange(event.target.checked)} />
      <motion.span className="motion-switch-track" aria-hidden="true" initial={false}
        animate={{ backgroundColor: checked ? 'var(--primary)' : 'var(--border)' }}
        transition={{ duration: DURATION.move, ease: EASE_IN_OUT }}>
        <motion.span className="motion-switch-knob" initial={false}
          style={{ originX: checked ? 1 : 0 }}
          animate={{ x: checked ? KNOB_TRAVEL : 0, scaleX: [1, KNOB_STRETCH, 1] }}
          whileTap={disabled ? undefined : { scaleX: KNOB_STRETCH, transition: { duration: 0 } }}
          transition={{ duration: DURATION.move, ease: EASE_IN_OUT, scaleX: { duration: DURATION.move, times: [0, 0.5, 1] } }} />
      </motion.span>
      {children}
    </label>
  )
}

/** Swaps one icon for another with an overlapping opacity + blur crossfade. */
export function CrossfadeIcon({ iconKey, children, className = 'motion-crossfade-icon' }) {
  return (
    <span className={className}>
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span key={iconKey} className="motion-crossfade-icon-layer"
          initial={{ opacity: 0, filter: 'blur(4px)', scale: 0.8 }}
          animate={{ opacity: 1, filter: 'blur(0px)', scale: 1, transition: { duration: DURATION.dropdown, ease: EASE_OUT } }}
          exit={{ opacity: 0, filter: 'blur(4px)', scale: 0.8, transition: { duration: exitDuration(DURATION.dropdown), ease: EASE_IN } }}>
          {children}
        </motion.span>
      </AnimatePresence>
    </span>
  )
}

/** One-shot pulse that confirms a successful action. */
export function SuccessPulse({ children, className = '' }) {
  return (
    <motion.span className={`motion-success-pulse ${className}`.trim()}
      initial={{ scale: 0.6, opacity: 0 }}
      animate={{ scale: [0.6, 1.15, 1], opacity: 1, boxShadow: ['0 0 0 0 rgba(22,163,74,0.45)', '0 0 0 8px rgba(22,163,74,0)', '0 0 0 0 rgba(22,163,74,0)'] }}
      transition={{ duration: DURATION.pulse, ease: EASE_OUT, times: [0, 0.6, 1] }}>
      {children}
    </motion.span>
  )
}
