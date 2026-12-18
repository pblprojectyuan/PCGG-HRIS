const { determineStatus, statusForMode, WFH_STATUS } = require('./time-clock-policy');

const flexi = { shift_type: 'FLEXI', time_in: '10:00' };
const fixed = { shift_type: 'FIXED', time_in: '08:00' };

describe('time clock status policy', () => {
  test('regular clock-ins are Present or Late from the shift rules', () => {
    expect(statusForMode('regular', '09:59', flexi)).toBe('Present');
    expect(statusForMode('regular', '10:01', flexi)).toBe('Late');
    expect(statusForMode('regular', '08:10', fixed)).toBe('Present');
    expect(statusForMode('regular', '08:11', fixed)).toBe('Late');
    expect(statusForMode('regular', '10:30', flexi)).toBe(determineStatus('10:30', flexi));
  });

  test('WFH clock-ins are always Work From Home, whatever the time', () => {
    expect(WFH_STATUS).toBe('Work From Home');
    expect(statusForMode('wfh', '07:00', flexi)).toBe('Work From Home');
    expect(statusForMode('wfh', '13:00', fixed)).toBe('Work From Home');
  });
});
