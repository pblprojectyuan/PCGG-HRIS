const { evaluateApplication, monthsLimit, countDays, payDates, getLeaveType } = require('./leave-rules');

// 2027-03-01 is a Monday.
const base = { filingDate: '2027-02-01', holidays: new Set(), balances: { VL: 10, SL: 10 } };
const evaluate = input => evaluateApplication({ ...base, ...input });

test('working days skip weekends and holidays; calendar leave counts every day', () => {
  const { workingDates, calendarDays } = countDays('2027-03-05', '2027-03-09', new Set(['2027-03-09']));
  expect(workingDates).toEqual(['2027-03-05', '2027-03-08']);
  expect(calendarDays).toBe(5);
  const maternity = evaluate({ leaveCode: 'ML', startDate: '2027-03-01', endDate: '2027-06-13', attachedKinds: ['proof_of_pregnancy', 'clearance'] });
  expect(maternity.days).toBe(105);
  expect(maternity.errors).toEqual([]);
  expect(evaluate({ leaveCode: 'ML', startDate: '2027-03-01', endDate: '2027-06-14' }).errors)
    .toContain('Maternity Leave is limited to 105 calendar days per application.');
});

test('vacation leave needs a location and flags notice shorter than five days without blocking', () => {
  expect(evaluate({ leaveCode: 'VL', startDate: '2027-03-01', endDate: '2027-03-01' }).errors)
    .toEqual(['Where the leave will be spent is required.', 'Specify place is required.']);
  const late = evaluate({ leaveCode: 'VL', filingDate: '2027-02-26', startDate: '2027-03-01', endDate: '2027-03-01',
    details: { location: 'within_ph', location_detail: 'Baguio' } });
  expect(late.errors).toEqual([]);
  expect(late.flags.map(flag => flag.code)).toEqual(['LATE_NOTICE']);
});

test('VL/SL beyond the available credits is split into days without pay', () => {
  const result = evaluate({ leaveCode: 'VL', balances: { VL: 2.75, SL: 0 }, startDate: '2027-03-01', endDate: '2027-03-05',
    details: { location: 'abroad', location_detail: 'Japan' } });
  expect(result.days).toBe(5);
  expect([result.withPay, result.withoutPay]).toEqual([2, 3]);
  expect(payDates(getLeaveType('VL'), result.workingDates, 2))
    .toEqual({ withPayDates: ['2027-03-01', '2027-03-02'], withoutPayDates: ['2027-03-03', '2027-03-04', '2027-03-05'] });
});

test('sick leave filed in advance or longer than five days requires a medical certificate or affidavit', () => {
  const details = { sick_setting: 'out_patient', illness: 'Flu' };
  const short = evaluate({ leaveCode: 'SL', filingDate: '2027-03-04', startDate: '2027-03-01', endDate: '2027-03-03', details });
  expect(short.missingDocuments).toEqual([]);
  const advance = evaluate({ leaveCode: 'SL', startDate: '2027-03-01', endDate: '2027-03-01', details });
  expect(advance.missingDocuments.map(document => document.kind)).toEqual(['medical_certificate']);
  const long = evaluate({ leaveCode: 'SL', filingDate: '2027-03-12', startDate: '2027-03-01', endDate: '2027-03-08',
    details: { ...details, consulted_doctor: false } });
  expect(long.missingDocuments[0].label).toMatch(/Affidavit/);
});

test('special privilege leave: one week notice unless an emergency is described, three days a year', () => {
  const details = { location: 'within_ph', location_detail: 'Cebu' };
  expect(evaluate({ leaveCode: 'SPL', filingDate: '2027-02-26', startDate: '2027-03-01', endDate: '2027-03-01', details }).errors)
    .toContain('Special Privilege Leave must be filed at least one (1) week before availment unless it is an emergency.');
  const emergency = evaluate({ leaveCode: 'SPL', filingDate: '2027-02-26', startDate: '2027-03-01', endDate: '2027-03-01',
    details: { ...details, emergency: true, emergency_reason: 'Family hospitalization' } });
  expect(emergency.errors).toEqual([]);
  expect(emergency.flags[0].code).toBe('EMERGENCY_FILING');
  expect(evaluate({ leaveCode: 'SPL', usedThisYear: 2, startDate: '2027-03-01', endDate: '2027-03-02', details }).errors)
    .toContain('Special Privilege Leave is limited to 3 day(s) per year; 2 day(s) already filed or approved for 2027.');
});

test('yearly caps, per-application caps and month limits', () => {
  expect(evaluate({ leaveCode: 'FL', usedThisYear: 4, startDate: '2027-03-01', endDate: '2027-03-02' }).errors[0])
    .toMatch(/limited to 5 day\(s\) per year/);
  expect(evaluate({ leaveCode: 'PL', startDate: '2027-03-01', endDate: '2027-03-10', attachedKinds: ['proof_of_delivery', 'marriage_contract'] }).errors)
    .toContain('Paternity Leave is limited to 7 working days per application.');
  expect(monthsLimit('2027-01-31', 1)).toBe('2027-02-27');
  expect(monthsLimit('2027-03-01', 6)).toBe('2027-08-31');
  const study = evaluate({ leaveCode: 'STUDY', startDate: '2027-03-01', endDate: '2027-09-01', details: { study_purpose: 'masters' } });
  expect(study.errors).toContain('Study Leave is limited to 6 month(s).');
});

test('calamity leave must fall within thirty days of the calamity', () => {
  const details = { calamity_date: '2027-02-10', calamity_detail: 'Typhoon, Marikina' };
  expect(evaluate({ leaveCode: 'SEL', startDate: '2027-03-11', endDate: '2027-03-12', details }).errors)
    .toContain('Special Emergency Leave must be taken within thirty (30) days from the calamity.');
  expect(evaluate({ leaveCode: 'SEL', startDate: '2027-03-01', endDate: '2027-03-05', details }).errors).toEqual([]);
});

test('leave of thirty calendar days or more and terminal leave require a clearance', () => {
  const study = evaluate({ leaveCode: 'STUDY', startDate: '2027-03-01', endDate: '2027-03-30', details: { study_purpose: 'bar_board' } });
  expect(study.missingDocuments.map(document => document.kind)).toEqual(['study_contract', 'clearance']);
  const terminal = evaluate({ leaveCode: 'TERMINAL', balances: { VL: 20.5, SL: 30 } });
  expect(terminal.days).toBe(50);
  expect(terminal.missingDocuments.map(document => document.kind)).toEqual(['proof_of_separation', 'clearance']);
});

test('monetization: limited to available credits, letter request at fifty percent or more', () => {
  expect(evaluate({ leaveCode: 'MONETIZATION', details: { vl_days: 11 } }).errors)
    .toContain('Only 10 vacation leave day(s) are available to monetize.');
  expect(evaluate({ leaveCode: 'MONETIZATION', details: { vl_days: 5 } }).missingDocuments).toEqual([]);
  expect(evaluate({ leaveCode: 'MONETIZATION', details: { vl_days: 5, sl_days: 5 } }).missingDocuments.map(doc => doc.kind))
    .toEqual(['letter_request']);
  expect(evaluate({ leaveCode: 'MONETIZATION', startDate: '2027-03-01', endDate: '2027-03-01', details: { vl_days: 1 } }).errors)
    .toContain('Monetization of Leave Credits does not take inclusive dates.');
});

test('rehabilitation filed more than a week after the accident is flagged, not blocked', () => {
  const result = evaluate({ leaveCode: 'RL', filingDate: '2027-02-20', startDate: '2027-03-01', endDate: '2027-03-31',
    details: { accident_date: '2027-02-01' }, attachedKinds: ['letter_request', 'medical_certificate', 'clearance'] });
  expect(result.errors).toEqual([]);
  expect(result.flags.map(flag => flag.code)).toEqual(['LATE_REHAB_FILING']);
});

test('rejects unknown types, invalid dates and reversed ranges', () => {
  expect(evaluate({ leaveCode: 'XYZ' }).errors).toEqual(['Choose a valid type of leave.']);
  expect(evaluate({ leaveCode: 'FL', startDate: '2027-02-30', endDate: '2027-03-01' }).errors)
    .toEqual(['Inclusive dates (start and end) are required.']);
  expect(evaluate({ leaveCode: 'FL', startDate: '2027-03-02', endDate: '2027-03-01' }).errors)
    .toEqual(['The end date cannot be before the start date.']);
  expect(evaluate({ leaveCode: 'FL', startDate: '2027-03-06', endDate: '2027-03-07' }).errors)
    .toEqual(['The inclusive dates contain no working days.']);
});
