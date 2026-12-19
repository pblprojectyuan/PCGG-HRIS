import { forwardRef, Suspense } from 'react'
import { useLocation, useOutlet } from 'react-router-dom'
import { AnimatePresence, motion, useIsPresent } from 'framer-motion'
import { DURATION, EASE_IN, EASE_OUT, exitDuration } from '../motion/tokens'

export const PAGE_ENTER_MS = DURATION.enter * 1000
export const PAGE_EXIT_MS = exitDuration(DURATION.enter) * 1000

const pageMotion = {
  initial: { opacity: 0, y: 6 },
  animate: { opacity: 1, y: 0, transition: { duration: DURATION.enter, ease: EASE_OUT } },
  exit: { opacity: 0, transition: { duration: exitDuration(DURATION.enter), ease: EASE_IN } },
}

// Skeleton in the page's own shape (title, tiles, panel), shown only if the
// page chunk takes longer than ~150 ms (styles: motion/motion-controls.css).
const loading = (
  <div className="page-loading page-skeleton" role="status" aria-live="polite">
    <span className="doc-sr-only">Loading…</span>
    <div className="skeleton page-skeleton__title" />
    <div className="skeleton page-skeleton__subtitle" />
    <div className="page-skeleton__row">
      <div className="skeleton page-skeleton__tile" /><div className="skeleton page-skeleton__tile" /><div className="skeleton page-skeleton__tile" />
    </div>
    <div className="skeleton page-skeleton__panel" />
  </div>
)

// popLayout measures the outgoing page, so the frame must forward its ref.
const PageFrame = forwardRef(function PageFrame({ children }, ref) {
  const isPresent = useIsPresent()
  return (
    <motion.div ref={ref} className="page-transition" data-phase={isPresent ? 'in' : 'out'}
      aria-hidden={isPresent ? undefined : 'true'} inert={isPresent ? undefined : ''} {...pageMotion}>
      <Suspense fallback={loading}>{children}</Suspense>
    </motion.div>
  )
})

/**
 * Route outlet whose old and new pages overlap: the outgoing page keeps its own
 * rendered route while fading out (20% faster) as the incoming page fades in.
 */
export function AnimatedOutlet() {
  const location = useLocation()
  const outlet = useOutlet()
  return (
    <div className="page-transition-stack">
      <AnimatePresence mode="popLayout" initial={false}>
        <PageFrame key={location.pathname}>{outlet}</PageFrame>
      </AnimatePresence>
    </div>
  )
}
