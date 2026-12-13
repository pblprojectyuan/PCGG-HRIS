/**
 * Parse time string to minutes since midnight
 */
function timeToMinutes(timeStr) {
  if (!timeStr) return null
  const [hours, minutes] = timeStr.split(':').map(Number)
  return hours * 60 + minutes
}

/**
 * Calculate undertime and late minutes from attendance record.
 *
 * Supports two shift types:
 *
 * FIXED (default):
 *   Standard fixed schedule (e.g. 8:00 AM – 5:00 PM).
 *   - Late      = time_in > shift.time_in + 10-min grace period
 *   - Undertime = time_out < shift.time_out
 *
 * FLEXI (PCGG flexible schedule):
 *   Employees may clock in anywhere between flexi_window_start and the
 *   cutoff time (shift.time_in, e.g. 10:00 AM).
 *   - Late      = time_in > cutoff (e.g. after 10:00 AM)
 *   - Undertime = total hours worked < required_hours (default 8 hrs)
 *                 regardless of what time they clocked out
 *   No grace period is applied to FLEXI shifts — the window itself is the grace.
 *
 * @param {Object} attendanceRecord - { time_in: 'HH:MM', time_out: 'HH:MM', status }
 * @param {Object|null} shift - Shift template from DB:
 *   {
 *     shift_type:         'FIXED' | 'FLEXI',   // defaults to 'FIXED' if absent
 *     time_in:            'HH:MM',              // FIXED: official start; FLEXI: latest allowed clock-in (cutoff)
 *     time_out:           'HH:MM',              // FIXED: official end;   FLEXI: informational only
 *     break_duration:     number,               // minutes (used for FLEXI total-hours calc)
 *     flexi_window_start: 'HH:MM' | null,       // FLEXI: earliest allowed clock-in (e.g. '07:00')
 *     required_hours:     number,               // FLEXI: minimum hours per day (default 8)
 *   }
 * @returns {{ lateMinutes: number, undertimeMinutes: number }}
 */
export function analyzeAttendance(attendanceRecord, shift = null) {
  const timeIn = timeToMinutes(attendanceRecord.time_in)
  const timeOut = timeToMinutes(attendanceRecord.time_out)

  let lateMinutes = 0
  let undertimeMinutes = 0
  const shiftType = shift?.shift_type || 'FIXED'

  if (shiftType === 'FLEXI') {
    // ── FLEXI SHIFT LOGIC ──────────────────────────────────────────────────
    // shift.time_in  = the CUTOFF (latest allowed clock-in, e.g. 10:00 AM)
    // shift.required_hours = minimum hours to work (default 8)
    // shift.break_duration = break in minutes (default 60)
    //
    // Late      → clocked in AFTER the cutoff (no grace period; the window is the grace)
    // Undertime → total hours worked (time_out - time_in - break) < required_hours

    const CUTOFF         = timeToMinutes(shift.time_in) // e.g. 10:00 = 600 min
    const REQUIRED_HOURS = parseFloat(shift.required_hours ?? 8)
    const REQUIRED_MINS  = REQUIRED_HOURS * 60
    const BREAK_MINS     = parseInt(shift.break_duration ?? 60)

    // Late: clocked in strictly after the cutoff
    if (timeIn != null && CUTOFF != null && timeIn > CUTOFF) {
      lateMinutes = timeIn - CUTOFF
    }

    // Undertime: total net hours worked is less than required
    if (timeIn != null && timeOut != null) {
      const workedMinutes = attendanceRecord.is_simulated
        ? Number(attendanceRecord.simulation_minutes)
        : timeOut - timeIn - BREAK_MINS
      if (!Number.isFinite(workedMinutes) || (attendanceRecord.is_simulated && attendanceRecord.simulation_minutes == null)) {
        throw new Error('Published simulation attendance must include confirmed duration minutes.')
      }
      if (workedMinutes < REQUIRED_MINS) {
        undertimeMinutes = REQUIRED_MINS - workedMinutes
      }
    }

  } else {
    // ── FIXED SHIFT LOGIC (default) ────────────────────────────────────────
    // Falls back to standard 8:00 AM – 5:00 PM if no shift is provided.
    const OFFICIAL_IN  = shift ? timeToMinutes(shift.time_in)  : 8 * 60   // 8:00 AM
    const OFFICIAL_OUT = shift ? timeToMinutes(shift.time_out) : 17 * 60  // 5:00 PM
    const GRACE_PERIOD = 10 // 10-minute grace period

    // Late: clocked in after official start + grace period
    if (timeIn != null && OFFICIAL_IN != null && timeIn > OFFICIAL_IN + GRACE_PERIOD) {
      lateMinutes = timeIn - OFFICIAL_IN
    }

    // Undertime: clocked out before official end
    if (timeOut != null && OFFICIAL_OUT != null && timeOut < OFFICIAL_OUT) {
      undertimeMinutes = OFFICIAL_OUT - timeOut
    }
  }

  return { lateMinutes, undertimeMinutes }
}
