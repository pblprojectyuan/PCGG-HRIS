function timeToMinutes(timeStr) {
  if (!timeStr) return null;
  const [hours, minutes] = String(timeStr).substring(0, 5).split(':').map(Number);
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return null;
  return hours * 60 + minutes;
}

function determineStatus(timeIn, shift) {
  const inMins = timeToMinutes(timeIn);
  if (inMins == null) return 'Present';
  if (shift?.shift_type === 'FLEXI') {
    return inMins > timeToMinutes(shift.time_in || '10:00') ? 'Late' : 'Present';
  }
  return inMins > timeToMinutes(shift?.time_in || '08:00') + 10 ? 'Late' : 'Present';
}

// Attendance recorded through the WFH web clock is stored as "Work From Home" (one of the
// standard attendance statuses). Late and undertime are still worked out from the times.
const WFH_STATUS = 'Work From Home';

function statusForMode(mode, timeIn, shift) {
  return mode === 'wfh' ? WFH_STATUS : determineStatus(timeIn, shift);
}

module.exports = { timeToMinutes, determineStatus, statusForMode, WFH_STATUS };
