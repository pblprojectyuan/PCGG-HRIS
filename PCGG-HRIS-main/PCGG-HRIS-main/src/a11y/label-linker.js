/**
 * Links form labels to their fields where the markup forgot to (audit F-01).
 *
 * Many older forms render `<div class="form-group"><label>Name</label><input/></div>`
 * with no htmlFor/id pair, so clicking the label does nothing and screen readers
 * announce an unnamed field. For each such label this gives the group's single
 * field an id (if it has none) and points the label at it.
 *
 * Deliberately conservative: it only acts when the label has no htmlFor, does
 * not wrap its own control, and its .form-group holds exactly one unlabeled
 * field. Anything ambiguous is left alone. Source fixes (htmlFor + id) remain the
 * real fix; `npm run lint` (jsx-a11y) lists them.
 */
const FIELD = 'input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), select, textarea'

let counter = 0

function labelledBySomething(field) {
  if (field.getAttribute('aria-label') || field.getAttribute('aria-labelledby')) return true
  if (field.closest('label')) return true
  if (field.id && [...field.ownerDocument.querySelectorAll('label[for]')].some(label => label.htmlFor === field.id)) return true
  return false
}

export function linkLabels(root) {
  if (!root?.querySelectorAll) return 0
  let linked = 0
  const groups = root.matches?.('.form-group') ? [root] : []
  groups.push(...root.querySelectorAll('.form-group'))
  for (const group of groups) {
    const labels = [...group.querySelectorAll(':scope > label')].filter(label => !label.htmlFor && !label.querySelector(FIELD))
    if (labels.length !== 1) continue
    const fields = [...group.querySelectorAll(FIELD)].filter(field => !labelledBySomething(field))
    if (fields.length !== 1) continue
    const [label] = labels
    const [field] = fields
    if (!field.id) field.id = `auto-field-${++counter}`
    label.htmlFor = field.id
    linked += 1
  }
  return linked
}

let installed = false

export function installLabelLinker(doc = document) {
  if (installed || !doc?.body || typeof MutationObserver === 'undefined') return
  installed = true
  linkLabels(doc.body)
  // Batched per frame: forms render many nodes at once.
  let pending = false
  new MutationObserver(() => {
    if (pending) return
    pending = true
    requestAnimationFrame(() => { pending = false; linkLabels(doc.body) })
  }).observe(doc.body, { childList: true, subtree: true })
}
