import { useEffect, useId, useRef, useState } from 'react'
import './ActionMenu.css'

/**
 * Compact "More actions" menu for rows and cards, so secondary actions do not
 * crowd the layout.
 *
 *   <ActionMenu label="More actions for Finance" items={[
 *     { label: 'Edit', onSelect: () => ... },
 *     { label: 'Archive', onSelect: () => ..., danger: true },
 *   ]} />
 *
 * Keyboard: Enter/Space/ArrowDown opens and focuses the first item; arrows move;
 * Escape closes and returns focus to the button; Tab closes.
 */
export default function ActionMenu({ label, items, align = 'right' }) {
  const id = useId()
  const root = useRef(null)
  const button = useRef(null)
  const [open, setOpen] = useState(false)
  const visible = items.filter(Boolean)

  const focusItem = index => {
    const nodes = root.current?.querySelectorAll('[role="menuitem"]') || []
    if (nodes.length) nodes[(index + nodes.length) % nodes.length].focus()
  }

  useEffect(() => {
    if (!open) return undefined
    const onPointer = event => { if (!root.current?.contains(event.target)) setOpen(false) }
    document.addEventListener('mousedown', onPointer)
    requestAnimationFrame(() => focusItem(0))
    return () => document.removeEventListener('mousedown', onPointer)
  }, [open])

  const onMenuKey = event => {
    const nodes = [...root.current.querySelectorAll('[role="menuitem"]')]
    const index = nodes.indexOf(document.activeElement)
    if (event.key === 'ArrowDown') { event.preventDefault(); focusItem(index + 1) }
    if (event.key === 'ArrowUp') { event.preventDefault(); focusItem(index - 1) }
    if (event.key === 'Home') { event.preventDefault(); focusItem(0) }
    if (event.key === 'End') { event.preventDefault(); focusItem(nodes.length - 1) }
    if (event.key === 'Escape') { event.preventDefault(); setOpen(false); button.current?.focus() }
    if (event.key === 'Tab') setOpen(false)
  }

  if (!visible.length) return null
  return (
    <div className="action-menu" ref={root}>
      <button ref={button} type="button" className="btn btn-secondary btn-sm action-menu__trigger"
        aria-haspopup="menu" aria-expanded={open} aria-controls={open ? `${id}-menu` : undefined} aria-label={label}
        onClick={() => setOpen(value => !value)}
        onKeyDown={event => { if (event.key === 'ArrowDown') { event.preventDefault(); setOpen(true) } }}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>
      </button>
      {open && (
        <ul id={`${id}-menu`} role="menu" aria-label={label} className={`action-menu__list action-menu__list--${align}`} onKeyDown={onMenuKey}>
          {visible.map(item => (
            <li key={item.label} role="none">
              <button type="button" role="menuitem" tabIndex={-1} disabled={item.disabled}
                className={`action-menu__item${item.danger ? ' action-menu__item--danger' : ''}`}
                onClick={() => { setOpen(false); item.onSelect() }}>
                {item.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
