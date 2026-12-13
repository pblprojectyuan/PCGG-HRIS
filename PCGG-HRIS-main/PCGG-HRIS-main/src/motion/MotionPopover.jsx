import { forwardRef, useCallback } from 'react'
import { AnimatePresence, motion, useIsPresent } from 'framer-motion'
import { DURATION, EASE_IN, EASE_OUT, POPOVER_SCALE, STAGGER, exitDuration } from './tokens'

export const popoverVariants = {
  hidden: { opacity: 0, scale: POPOVER_SCALE, transition: { duration: exitDuration(DURATION.dropdown), ease: EASE_IN } },
  visible: {
    opacity: 1,
    scale: 1,
    transition: { duration: DURATION.dropdown, ease: EASE_OUT, staggerChildren: STAGGER, delayChildren: 0.02 },
  },
}

// Rows inside a popover settle one after another.
export const popoverItemVariants = {
  hidden: { opacity: 0, y: -4, transition: { duration: 0.1 } },
  visible: { opacity: 1, y: 0, transition: { duration: DURATION.dropdown, ease: EASE_OUT } },
}

// Point the popover's transform-origin at its trigger so it grows out of the
// control on open and shrinks back into it on close.
function originFromTrigger(element, trigger) {
  if (!element || !trigger) return
  const box = element.getBoundingClientRect()
  const anchor = trigger.getBoundingClientRect()
  if (!box.width || !box.height) return
  const x = Math.min(Math.max(anchor.left + anchor.width / 2 - box.left, 0), box.width)
  const y = Math.min(Math.max(anchor.top + anchor.height / 2 - box.top, 0), box.height)
  element.style.transformOrigin = `${x}px ${y}px`
}

const MotionPopoverPanel = forwardRef(function MotionPopoverPanel({ as = 'div', triggerRef, style, ...props }, ref) {
  const Component = motion[as]
  // While animating out it is already closed: hide it from assistive tech and input.
  const isPresent = useIsPresent()
  const attach = useCallback(element => {
    originFromTrigger(element, triggerRef?.current)
    if (typeof ref === 'function') ref(element)
    else if (ref) ref.current = element
  }, [ref, triggerRef])
  return <Component ref={attach} variants={popoverVariants} initial="hidden" animate="visible" exit="hidden" style={style} {...props}
    {...(isPresent ? {} : { 'aria-hidden': 'true', inert: '', style: { ...style, pointerEvents: 'none' } })} />
})

/** Dropdown/popover shell: 0.95 → 1 in 200ms, ease-out, exits 20% faster back to its trigger. */
export const MotionPopover = forwardRef(function MotionPopover({ open, ...props }, ref) {
  return <AnimatePresence>{open && <MotionPopoverPanel key="popover" ref={ref} {...props} />}</AnimatePresence>
})
