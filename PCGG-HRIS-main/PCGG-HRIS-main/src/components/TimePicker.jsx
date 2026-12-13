import { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { MotionPopover } from '../motion/MotionPopover'

const HOURS = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'))
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'))
const PERIODS = ['AM', 'PM']

const MENU_GAP = 4
const MENU_MAX_HEIGHT = 240

function parseValue(value) {
  if (!value) return { hour: '', minute: '', period: '' }
  const [h, m] = value.split(':').map(Number)
  if (Number.isNaN(h) || Number.isNaN(m)) return { hour: '', minute: '', period: '' }
  return {
    hour: String(h % 12 || 12).padStart(2, '0'),
    minute: String(m).padStart(2, '0'),
    period: h >= 12 ? 'PM' : 'AM',
  }
}

function toValue({ hour, minute, period }) {
  if (!hour || !minute || !period) return ''
  let h = Number(hour) % 12
  if (period === 'PM') h += 12
  return `${String(h).padStart(2, '0')}:${minute}`
}

function Dropdown({ value, placeholder, options, onChange, ariaLabel }) {
  const [open, setOpen] = useState(false)
  const [menuStyle, setMenuStyle] = useState(null)
  const triggerRef = useRef(null)
  const menuRef = useRef(null)

  useEffect(() => {
    if (!open) return

    // Pinned directly under the trigger and capped to the space that is
    // actually left below it, so the list never flips up or runs off-screen.
    const place = () => {
      const rect = triggerRef.current?.getBoundingClientRect()
      if (!rect) return
      const spaceBelow = window.innerHeight - rect.bottom - MENU_GAP - 8
      const next = {
        top: rect.bottom + MENU_GAP,
        left: rect.left,
        width: rect.width,
        maxHeight: Math.max(96, Math.min(MENU_MAX_HEIGHT, spaceBelow)),
      }
      // Only swap in a new object when the position actually moved, otherwise
      // every scroll tick re-renders the menu for nothing.
      setMenuStyle(prev =>
        prev && Object.keys(next).every(k => prev[k] === next[k]) ? prev : next
      )
    }
    place()

    // Scrolling the option list must not reposition (or re-render) the menu.
    const onScroll = (e) => {
      if (menuRef.current?.contains(e.target)) return
      place()
    }

    const onPointerDown = (e) => {
      if (!triggerRef.current?.contains(e.target) && !menuRef.current?.contains(e.target)) {
        setOpen(false)
      }
    }
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [open])

  // A boolean (rather than the style object) so this only fires once the menu
  // is first mounted — not on every reposition while the user scrolls it.
  const positioned = menuStyle !== null

  useEffect(() => {
    if (!open || !positioned) return
    const menu = menuRef.current
    const selected = menu?.querySelector('[aria-selected="true"]')
    if (!selected) return
    // scrollTop directly instead of scrollIntoView, which would also scroll
    // the modal sitting behind the menu.
    menu.scrollTop = selected.offsetTop - menu.clientHeight / 2 + selected.offsetHeight / 2
  }, [open, positioned])

  const select = (option) => {
    onChange(option)
    setOpen(false)
    triggerRef.current?.focus()
  }

  return (
    <div style={{ flex: 1, minWidth: 0 }}>
      <button
        ref={triggerRef}
        type="button"
        className={`tp-trigger${value ? '' : ' is-empty'}${open ? ' is-open' : ''}`}
        onClick={() => setOpen(o => !o)}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        {value || placeholder}
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>
      {createPortal(
        <MotionPopover open={Boolean(open && menuStyle)} as="ul" ref={menuRef} triggerRef={triggerRef}
          className="tp-menu" style={menuStyle || undefined} role="listbox" aria-label={ariaLabel}>
          {options.map(option => (
            <li
              key={option}
              className="tp-option"
              role="option"
              aria-selected={option === value}
              onClick={() => select(option)}
            >
              {option}
            </li>
          ))}
        </MotionPopover>,
        document.body
      )}
    </div>
  )
}

export default function TimePicker({ value, onChange, duration = false, maxDurationHours = 99 }) {
  // Kept locally so a partially-filled time (e.g. only the hour picked) stays
  // on screen — the parent only receives a value once all three are chosen.
  const parse = input => {
    if (!duration) return parseValue(input)
    if (!input) return { hour: '', minute: '', period: '' }
    const [hour, minute] = input.split(':')
    return { hour, minute, period: '' }
  }
  const serialize = current => duration
    ? current.hour && current.minute ? `${current.hour}:${current.minute}` : ''
    : toValue(current)
  const [parts, setParts] = useState(() => parse(value))

  useEffect(() => {
    // Re-sync when the parent changes the value externally (e.g. form reset).
    if (value !== serialize(parts)) setParts(parse(value))
  }, [value])

  const update = (field, fieldValue) => {
    const next = { ...parts, [field]: fieldValue }
    // Picking an hour on its own means "on the hour" — default the minutes to
    // 00 so the user only has to touch the minute field for other values.
    if (field === 'hour' && !parts.minute) next.minute = '00'
    if (duration && Number(next.hour) === maxDurationHours && next.hour) next.minute = '00'
    setParts(next)
    onChange(serialize(next))
  }

  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
      <Dropdown
        value={parts.hour}
        placeholder="HH"
        options={duration
          ? Array.from({ length: maxDurationHours + 1 }, (_, i) => String(i).padStart(2, '0'))
          : HOURS}
        onChange={v => update('hour', v)}
        ariaLabel={duration ? 'Planned hours' : 'Hour'}
      />
      <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>:</span>
      <Dropdown
        value={parts.minute}
        placeholder="MM"
        options={duration && parts.hour && Number(parts.hour) === maxDurationHours ? ['00'] : MINUTES}
        onChange={v => update('minute', v)}
        ariaLabel={duration ? 'Planned minutes' : 'Minute'}
      />
      {!duration && <Dropdown
        value={parts.period}
        placeholder="AM/PM"
        options={PERIODS}
        onChange={v => update('period', v)}
        ariaLabel="AM or PM"
      />}
    </div>
  )
}
