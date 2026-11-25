/**
 * WFH web time clock helpers (Asia/Manila).
 */
const pool = require('../db');

const MANILA_TZ = 'Asia/Manila';
const WFH_SOURCE = 'Web WFH (Friday)';

function getManilaParts(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const dateStr = d.toLocaleDateString('en-CA', { timeZone: MANILA_TZ });
  const timeStr = d.toLocaleTimeString('en-GB', {
    timeZone: MANILA_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const dayName = new Intl.DateTimeFormat('en-US', { timeZone: MANILA_TZ, weekday: 'short' }).format(d);
  const dayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    date: dateStr,
    time: timeStr,
    dayOfWeek: dayMap[dayName] ?? 0,
  };
}

function getManilaDateString(date = new Date()) {
  return getManilaParts(date).date;
}

function getManilaTimeString(date = new Date()) {
  return getManilaParts(date).time;
}

function isFridayManila(date = new Date()) {
  return getManilaParts(date).dayOfWeek === 5;
}

function timeToMinutes(timeStr) {
  if (!timeStr) return null;
  const [hours, minutes] = String(timeStr).substring(0, 5).split(':').map(Number);
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return null;
  return hours * 60 + minutes;
}

function determineStatus(timeIn, shift) {
  const inMins = timeToMinutes(timeIn);
  if (inMins == null) return 'Present';

  const isFlexi = shift?.shift_type === 'FLEXI';

  if (isFlexi) {
    const cutoffStr = shift?.time_in || '10:00';
    const cutoff = timeToMinutes(cutoffStr);
    return inMins > cutoff ? 'Late' : 'Present';
  }

  const officialStr = shift?.time_in || '08:00';
  const official = timeToMinutes(officialStr);
  const GRACE = 10;
  return inMins > official + GRACE ? 'Late' : 'Present';
}

async function getCurrentShift(empId) {
  const result = await pool.query(
    `SELECT
       es.*,
       st.shift_name,
       st.shift_code,
       st.time_in,
       st.time_out,
       st.break_duration,
       st.shift_type,
       st.flexi_window_start,
       st.required_hours
     FROM employee_shifts es
     JOIN shift_templates st ON st.id = es.shift_id
     WHERE es.emp_id = $1
       AND es.archived_at IS NULL
       AND st.archived_at IS NULL
       AND es.effective_date <= CURRENT_DATE
       AND (es.end_date IS NULL OR es.end_date >= CURRENT_DATE)
     ORDER BY es.effective_date DESC
     LIMIT 1`,
    [empId]
  );
  return result.rows[0] || null;
}

async function hasApprovedLeaveOnDate(empId, date) {
  const result = await pool.query(
    `SELECT 1 FROM leave_requests
     WHERE emp_id = $1
       AND status = 'Approved'
       AND start_date <= $2::date
       AND end_date >= $2::date
     LIMIT 1`,
    [empId, date]
  );
  return result.rowCount > 0;
}

async function getTodayAttendance(empId, date) {
  const result = await pool.query(
    `SELECT * FROM attendance
     WHERE emp_id = $1 AND date = $2::date AND archived_at IS NULL
     ORDER BY created_at DESC
     LIMIT 1`,
    [empId, date]
  );
  return result.rows[0] || null;
}

function isBiometricConflict(record) {
  if (!record) return false;
  const src = String(record.source || '');
  if (!/zkteco|crosschex|anviz/i.test(src)) return false;
  return Boolean(record.time_in || record.time_out);
}

function buildWfhStatus(empId, record, options = {}) {
  const { date, time, isFriday, dailyDebug = false } = options;
  const availableDay = isFriday || dailyDebug;
  let blockedReason = null;

  if (!availableDay) {
    blockedReason = 'WFH time clock is only available on Fridays.';
  } else if (options.onLeave) {
    blockedReason = 'You are on approved leave for this date.';
  } else if (isBiometricConflict(record)) {
    blockedReason = 'Attendance for today was already recorded from biometrics.';
  }

  const hasTimeIn = Boolean(record?.time_in);
  const hasTimeOut = Boolean(record?.time_out);
  const allowed = availableDay && !options.onLeave && !isBiometricConflict(record);

  return {
    isFriday,
    dailyDebug,
    date,
    manilaTime: time,
    blockedReason,
    record: record || null,
    canClockIn: allowed && !hasTimeIn,
    canClockOut: allowed && hasTimeIn && !hasTimeOut,
  };
}

async function getWfhTodayStatus(empId, now = new Date()) {
  const { date, time } = getManilaParts(now);
  const isFriday = isFridayManila(now);
  const [record, onLeave] = await Promise.all([
    getTodayAttendance(empId, date),
    hasApprovedLeaveOnDate(empId, date),
  ]);
  const dailyDebug = process.env.WFH_DEBUG_DAILY !== 'false';
  return buildWfhStatus(empId, record, { date, time, isFriday, onLeave, dailyDebug });
}

async function assertCanClockIn(empId, now = new Date()) {
  const status = await getWfhTodayStatus(empId, now);
  if (!status.isFriday && !status.dailyDebug) {
    const err = new Error('WFH time clock is only available on Fridays.');
    err.status = 403;
    throw err;
  }
  if (status.blockedReason === 'You are on approved leave for this date.') {
    const err = new Error(status.blockedReason);
    err.status = 403;
    throw err;
  }
  if (status.blockedReason?.includes('biometrics')) {
    const err = new Error(status.blockedReason);
    err.status = 403;
    throw err;
  }
  if (!status.canClockIn) {
    const err = new Error('You have already timed in for today.');
    err.status = 400;
    throw err;
  }
  return status;
}

async function assertCanClockOut(empId, now = new Date()) {
  const status = await getWfhTodayStatus(empId, now);
  if (!status.isFriday && !status.dailyDebug) {
    const err = new Error('WFH time clock is only available on Fridays.');
    err.status = 403;
    throw err;
  }
  if (status.blockedReason === 'You are on approved leave for this date.') {
    const err = new Error(status.blockedReason);
    err.status = 403;
    throw err;
  }
  if (status.blockedReason?.includes('biometrics')) {
    const err = new Error(status.blockedReason);
    err.status = 403;
    throw err;
  }
  if (!status.record?.time_in) {
    const err = new Error('You must time in before timing out.');
    err.status = 400;
    throw err;
  }
  if (!status.canClockOut) {
    const err = new Error('You have already timed out for today.');
    err.status = 400;
    throw err;
  }
  const inMins = timeToMinutes(status.record.time_in);
  const outMins = timeToMinutes(getManilaTimeString(now));
  if (inMins != null && outMins != null && outMins <= inMins) {
    const err = new Error('Time out must be after time in.');
    err.status = 400;
    throw err;
  }
  return status;
}

module.exports = {
  MANILA_TZ,
  WFH_SOURCE,
  getManilaParts,
  getManilaDateString,
  getManilaTimeString,
  isFridayManila,
  timeToMinutes,
  determineStatus,
  getCurrentShift,
  hasApprovedLeaveOnDate,
  getTodayAttendance,
  isBiometricConflict,
  buildWfhStatus,
  getWfhTodayStatus,
  assertCanClockIn,
  assertCanClockOut,
};
