function determineStatus(timeIn, cutoffHour = 10, cutoffMinute = 0) {
  if (!timeIn) return 'Absent';
  const [hour, minute] = timeIn.split(':').map(Number);
  const inMinutes = hour * 60 + minute;
  const cutoff = cutoffHour * 60 + cutoffMinute;
  return inMinutes > cutoff ? 'Late' : 'Present';
}

module.exports = { determineStatus };
