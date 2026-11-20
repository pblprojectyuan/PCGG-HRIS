import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { attendanceMonthDays, attendanceRangeMonths, philippineToday, shiftAttendanceDate } from '../modules/core-hr/attendance-analytics'
import './AttendanceDateRange.css'

export const formatAttendanceDate = (date, { day = '2-digit', includeYear = true } = {}) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
  month: 'short', day, ...(includeYear ? { year: 'numeric' } : {}), timeZone: 'UTC',
})
const monthTitle = month => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-US', {
  month: 'short', year: 'numeric', timeZone: 'UTC',
})

export default function AttendanceDateRange({ from, to, onChange }) {
  const trigger = useRef(null)
  const dialog = useRef(null)
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState({ from, to })
  const [month, setMonth] = useState(from.slice(0, 7))
  const [pickingEnd, setPickingEnd] = useState(false)
  const [preset, setPreset] = useState('Custom')
  const [error, setError] = useState('')
  const today = philippineToday()
  const days = attendanceMonthDays(month)
  const calendarDays = Array.from({ length: 42 }, (_, index) => {
    const date = shiftAttendanceDate(`${month}-01`, index - days[0].weekday)
    return { date, day: Number(date.slice(8)), outside: date.slice(0, 7) !== month }
  })
  const previousMonth = shiftAttendanceDate(`${month}-01`, -1).slice(0, 7)
  const nextMonth = shiftAttendanceDate(days.at(-1).date, 1).slice(0, 7)
  const currentYear = today.slice(0, 4)
  const recentMonths = Array.from({ length: 12 }, (_, index) => {
    const date = new Date(`${today.slice(0, 7)}-01T00:00:00Z`)
    date.setUTCMonth(date.getUTCMonth() - index)
    return date.toISOString().slice(0, 7)
  })

  useEffect(() => {
    if (!open) return
    const modal = dialog.current
    modal.showModal()
    function position() {
      const box = trigger.current.getBoundingClientRect()
      const width = Math.min(540, window.innerWidth - 24)
      modal.style.left = `${Math.max(12, Math.min(box.right - width, window.innerWidth - width - 12))}px`
      modal.style.top = `${Math.max(12, Math.min(box.bottom + 8, window.innerHeight - modal.offsetHeight - 12))}px`
    }
    position()
    window.addEventListener('resize', position)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      modal.close()
      window.removeEventListener('resize', position)
      document.body.style.overflow = previousOverflow
      trigger.current?.focus()
    }
  }, [open])

  function choosePreset(label, range) {
    setPreset(label)
    setDraft(range)
    setMonth(range.to.slice(0, 7))
    setPickingEnd(false)
    setError('')
  }

  function chooseDate(date) {
    setPreset('Custom')
    setError('')
    setMonth(date.slice(0, 7))
    if (!pickingEnd) {
      setDraft({ from: date, to: date })
      setPickingEnd(true)
    } else {
      setDraft(previous => ({ from: date < previous.from ? date : previous.from, to: date < previous.from ? previous.from : date }))
      setPickingEnd(false)
    }
  }

  function apply() {
    try { attendanceRangeMonths(draft.from, draft.to) }
    catch (err) {
      if (!(err instanceof RangeError)) throw err
      setError(err.message)
      return
    }
    onChange(draft)
    setOpen(false)
  }

  return <>
    <button ref={trigger} type="button" className="attendance-range-trigger" aria-haspopup="dialog"
      aria-expanded={open} aria-label={`Attendance date range: ${formatAttendanceDate(from)} to ${formatAttendanceDate(to)}`}
      onClick={() => {
        setDraft({ from, to }); setMonth(from.slice(0, 7)); setPickingEnd(false); setPreset('Custom'); setError(''); setOpen(true)
      }}>
      <span>{formatAttendanceDate(from)}</span><span className="attendance-range-arrow" aria-hidden="true">→</span>
      <span>{formatAttendanceDate(to)}</span>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 11h18M8 15h2m4 0h2m-8 3h2" />
      </svg>
    </button>
    {open && createPortal(<dialog ref={dialog} className="attendance-range-dialog" aria-label="Choose attendance date range"
      onCancel={event => { event.preventDefault(); setOpen(false) }}
      onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false) } }}
      onClick={event => { if (event.target === event.currentTarget) setOpen(false) }}>
      <div className="attendance-range-layout">
        <nav className="attendance-range-presets" aria-label="Date range presets">
          <button type="button" className={preset === 'Custom' ? 'is-active' : ''} onClick={() => { setPreset('Custom'); setPickingEnd(false) }}>Custom</button>
          {[7, 30, 90, 365].map(count => <button key={count} type="button"
            className={preset === `Last ${count} days` ? 'is-active' : ''}
            onClick={() => choosePreset(`Last ${count} days`, { from: shiftAttendanceDate(today, 1 - count), to: today })}>Last {count} days</button>)}
          <button type="button" className={preset === currentYear ? 'is-active' : ''}
            onClick={() => choosePreset(currentYear, { from: `${currentYear}-01-01`, to: `${currentYear}-12-31` })}>{currentYear}</button>
          {recentMonths.map(item => <button key={item} type="button" className={preset === item ? 'is-active' : ''}
            onClick={() => choosePreset(item, { from: `${item}-01`, to: attendanceMonthDays(item).at(-1).date })}>
            {new Date(`${item}-01T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', ...(item.slice(0, 4) !== currentYear ? { year: 'numeric' } : {}), timeZone: 'UTC' })}
          </button>)}
        </nav>
        <div className="attendance-range-calendar">
          <div className="attendance-range-navigation">
            <button type="button" aria-label="Previous year" onClick={() => setMonth(`${String(Number(month.slice(0, 4)) - 1).padStart(4, '0')}${month.slice(4)}`)}>«</button>
            <button type="button" aria-label="Previous month" onClick={() => setMonth(previousMonth)}>‹</button>
            <strong aria-live="polite">{monthTitle(month)}</strong>
            <button type="button" aria-label="Next month" onClick={() => setMonth(nextMonth)}>›</button>
            <button type="button" aria-label="Next year" onClick={() => setMonth(`${String(Number(month.slice(0, 4)) + 1).padStart(4, '0')}${month.slice(4)}`)}>»</button>
          </div>
          <p className="attendance-range-instruction" aria-live="polite">{pickingEnd ? 'Choose end date' : 'Choose start date'}</p>
          <div className="attendance-range-days" role="group" aria-label={monthTitle(month)}>
            {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map(day => <span className="attendance-range-weekday" key={day}>{day}</span>)}
            {calendarDays.map(day => <button key={day.date} type="button" aria-label={formatAttendanceDate(day.date)}
              aria-pressed={day.date >= draft.from && day.date <= draft.to}
              aria-current={day.date === today ? 'date' : undefined}
              className={`${day.outside ? 'is-adjacent-month' : ''} ${day.date === draft.from || day.date === draft.to ? 'is-endpoint' : ''} ${day.date > draft.from && day.date < draft.to ? 'is-in-range' : ''}`}
              onClick={() => chooseDate(day.date)}>{day.day}</button>)}
          </div>
          <div className="attendance-range-halves">
            <button type="button" onClick={() => choosePreset('1–15', { from: `${month}-01`, to: `${month}-15` })}>1–15</button>
            <button type="button" onClick={() => choosePreset('16–end', { from: `${month}-16`, to: days.at(-1).date })}>16–end</button>
          </div>
        </div>
      </div>
      <footer className="attendance-range-footer">
        <div><span>{formatAttendanceDate(draft.from)} → {formatAttendanceDate(draft.to)}</span>
          <small>Philippine time · UTC+08:00</small></div>
        <button type="button" className="attendance-range-done" onClick={apply}>Done</button>
      </footer>
      {error && <p className="attendance-range-error" role="alert">{error}</p>}
    </dialog>, document.body)}
  </>
}
