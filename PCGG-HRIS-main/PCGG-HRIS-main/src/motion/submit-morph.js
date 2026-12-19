/**
 * Page-wide submit morph: gives every existing form and action button the same
 * spinner as <SubmitButton> without editing each page.
 *
 * When a form is submitted, or a `.btn` is clicked, the button is watched briefly.
 * It morphs into a spinner (data-submitting, styled in index.css) only when it
 * shows the usual "request running" pattern:
 *   - it becomes disabled AND its label changes (e.g. "Save" -> "Saving..."), or
 *   - it is marked aria-busy="true".
 * It turns back as soon as it is enabled again, its label returns, or it leaves
 * the page. A button that merely becomes disabled (e.g. "Mark all read" with
 * nothing left) never spins, so no spinner can get stuck.
 *
 * Opt out per button with data-submit-morph="off" (<SubmitButton> does this).
 */
const START_WINDOW_MS = 800       // the button must look busy within this time
const SAFETY_STOP_MS = 120000     // never spin longer than this

const watched = new WeakSet()

function labelOf(button) {
  return (button.textContent || '').replace(/\s+/g, ' ').trim()
}

function watch(button) {
  if (!button || watched.has(button)) return
  if (button.dataset.submitMorph === 'off' || button.hasAttribute('data-submitting')) return
  if (button.disabled) return
  watched.add(button)

  const originalLabel = labelOf(button)
  const width = button.getBoundingClientRect().width
  let started = false
  let addedBusy = false
  let safety = null
  let startWindow = null

  // Busy = the page marked it aria-busy, or it is disabled with a changed label.
  const pageBusy = () => button.getAttribute('aria-busy') === 'true' && !addedBusy
  const busy = () => pageBusy() || (button.disabled && labelOf(button) !== originalLabel)

  const start = () => {
    started = true
    // Lock the width taken before the label changed, so nothing shifts.
    if (width) button.style.width = `${Math.round(width)}px`
    button.setAttribute('data-submitting', '')
    if (button.getAttribute('aria-busy') !== 'true') { button.setAttribute('aria-busy', 'true'); addedBusy = true }
    safety = setTimeout(stop, SAFETY_STOP_MS)
  }
  const stop = () => {
    observer.disconnect()
    clearTimeout(safety)
    clearTimeout(startWindow)
    watched.delete(button)
    if (!started) return
    button.removeAttribute('data-submitting')
    button.style.removeProperty('width')
    if (addedBusy) button.removeAttribute('aria-busy')
  }

  const observer = new MutationObserver(() => {
    if (!button.isConnected) return stop()
    if (!started) { if (busy()) start() }
    else if (!busy()) stop()
  })
  observer.observe(button, { attributes: true, attributeFilter: ['disabled', 'aria-busy'], childList: true, subtree: true, characterData: true })
  startWindow = setTimeout(() => { if (!started) stop() }, START_WINDOW_MS)
}

let installed = false

export function installSubmitMorph(doc = document) {
  if (installed || !doc) return
  installed = true
  // Capture phase: runs before React's handlers, so the width is measured
  // before the label changes.
  doc.addEventListener('submit', event => {
    const form = event.target
    watch(event.submitter || form.querySelector?.('button[type="submit"], button:not([type])'))
  }, true)
  doc.addEventListener('click', event => {
    const button = event.target.closest?.('button.btn')
    if (button && button.type !== 'submit') watch(button)
  }, true)
}
