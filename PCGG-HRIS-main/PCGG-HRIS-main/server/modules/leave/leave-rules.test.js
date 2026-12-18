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
  const filingDate = '2027-02-15';
  expect(evaluate({ leaveCode: 'SEL', filingDate, startDate: '2027-03-11', endDate: '2027-03-12', details }).errors)
    .toContain('Special Emergency Leave must be taken within thirty (30) days from the calamity.');
  expect(evaluate({ leaveCode: 'SEL', filingDate, startDate: '2027-03-01', endDate: '2027-03-05', details }).errors).toEqual([]);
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

describe('date sanity', () => {
  const vl = { leaveCode: 'VL', details: { location: 'within_ph', location_detail: 'Baguio' } };

  test.each([
    [{ startDate: '2027-03-05', endDate: '2027-03-01' }, 'The end date cannot be before the start date.'],
    [{ startDate: '2027-02-30', endDate: '2027-03-01' }, 'Inclusive dates (start and end) are required.'],
    [{ startDate: '2027-03-01' }, 'Inclusive dates (start and end) are required.'],
    [{ startDate: '2027-03-01', endDate: 'not-a-date' }, 'Inclusive dates (start and end) are required.'],
    [{ startDate: '2027-03-06', endDate: '2027-03-07' }, 'The inclusive dates contain no working days.'],
    [{ startDate: '2027-03-01', endDate: '2028-05-01' }, 'Inclusive dates cannot span more than 400 days.'],
  ])('rejects %j', (dates, message) => {
    expect(evaluate({ ...vl, ...dates }).errors).toContain(message);
  });

  test('a leave made only of holidays has no working days', () => {
    expect(evaluate({ ...vl, startDate: '2027-03-01', endDate: '2027-03-01', holidays: new Set(['2027-03-01']) }).errors)
      .toContain('The inclusive dates contain no working days.');
  });

  test('a start date more than a year away in either direction is treated as a wrong year', () => {
    expect(evaluate({ ...vl, startDate: '2025-12-01', endDate: '2025-12-02' }).errors)
      .toContain('The start date is more than a year in the past. Check the year.');
    expect(evaluate({ ...vl, startDate: '2028-03-01', endDate: '2028-03-02' }).errors)
      .toContain('The start date is more than a year from today. Check the year.');
    expect(evaluate({ ...vl, startDate: '2026-02-02', endDate: '2026-02-03' }).errors).toEqual([]);
    expect(evaluate({ ...vl, startDate: '2028-02-01', endDate: '2028-02-01' }).errors).toEqual([]);
  });
});

describe('per-type input rules', () => {
  test('rehabilitation cannot start before the accident, and the accident cannot be in the future', () => {
    const details = accident => ({ accident_date: accident });
    expect(evaluate({ leaveCode: 'RL', filingDate: '2027-03-03', startDate: '2027-03-01', endDate: '2027-03-31', details: details('2027-03-02') }).errors)
      .toContain('Rehabilitation Privilege cannot start before the date of the accident.');
    expect(evaluate({ leaveCode: 'RL', startDate: '2027-03-01', endDate: '2027-03-31', details: details('2027-02-20') }).errors)
      .toContain('The accident date cannot be in the future.');
    expect(evaluate({ leaveCode: 'RL', filingDate: '2027-03-03', startDate: '2027-03-01', endDate: '2027-03-31', details: details('2027-03-01'),
      attachedKinds: ['letter_request', 'medical_certificate'] }).errors).toEqual([]);
  });

  test('the calamity cannot be in the future', () => {
    expect(evaluate({ leaveCode: 'SEL', startDate: '2027-03-01', endDate: '2027-03-02',
      details: { calamity_date: '2027-02-10', calamity_detail: 'Flood' } }).errors).toContain('The calamity date cannot be in the future.');
  });

  test('required choice, text and date fields are checked for every type that has them', () => {
    expect(evaluate({ leaveCode: 'SL', startDate: '2027-02-01', endDate: '2027-02-01', details: { sick_setting: 'hospice', illness: ' ' } }).errors)
      .toEqual(['Nature of confinement is required.', 'Specify illness is required.']);
    expect(evaluate({ leaveCode: 'STUDY', startDate: '2027-03-01', endDate: '2027-03-31', details: {} }).errors)
      .toContain('Purpose of study leave is required.');
    expect(evaluate({ leaveCode: 'SLBW', startDate: '2027-03-08', endDate: '2027-03-09', details: {}, sex: 'female' }).errors)
      .toContain('Specify illness / gynecological surgery is required.');
    expect(evaluate({ leaveCode: 'OTHERS', startDate: '2027-03-01', endDate: '2027-03-01', details: {} }).errors)
      .toContain('Specify the leave is required.');
    expect(evaluate({ leaveCode: 'RL', filingDate: '2027-03-03', startDate: '2027-03-01', endDate: '2027-03-31', details: { accident_date: '31/02/2027' } }).errors)
      .toContain('Date of the accident must be a valid date.');
  });

  test('text is limited to 500 characters and rejects control characters', () => {
    const vl = details => evaluate({ leaveCode: 'VL', startDate: '2027-03-01', endDate: '2027-03-01', details: { location: 'within_ph', ...details } }).errors;
    expect(vl({ location_detail: 'x'.repeat(501) })).toContain('Specify place must be 500 characters or fewer.');
    expect(vl({ location_detail: 'Baguio\u0000' })).toContain('Specify place contains characters that are not allowed.');
    expect(vl({ location_detail: 'Baguio\ncity' })).toContain('Specify place contains characters that are not allowed.');
    expect(vl({ location_detail: 'x'.repeat(500) })).toEqual([]);
  });

  test('unknown or missing types and unknown detail keys', () => {
    expect(evaluate({ leaveCode: 'XYZ' }).errors).toEqual(['Choose a valid type of leave.']);
    expect(evaluate({}).errors).toEqual(['Choose a valid type of leave.']);
    const result = evaluate({ leaveCode: 'VL', startDate: '2027-03-01', endDate: '2027-03-01',
      details: { location: 'within_ph', location_detail: 'Baguio', is_admin: true, '<script>': 'x' } });
    expect(result.errors).toEqual([]);
    expect(Object.keys(result.details)).toEqual(['location', 'location_detail']);
  });

  test('inclusive dates are refused for monetization and terminal leave', () => {
    expect(evaluate({ leaveCode: 'MONETIZATION', startDate: '2027-03-01', endDate: '2027-03-02', details: { vl_days: 1, sl_days: 0 } }).errors)
      .toContain('Monetization of Leave Credits does not take inclusive dates.');
    expect(evaluate({ leaveCode: 'TERMINAL', startDate: '2027-03-01' }).errors)
      .toContain('Terminal Leave does not take inclusive dates.');
  });
});

describe('credit rules', () => {
  const vl = (balances, extra = {}) => evaluate({ leaveCode: 'VL', balances, startDate: '2027-03-01', endDate: '2027-03-05',
    details: { location: 'within_ph', location_detail: 'Baguio' }, ...extra });

  test('credits are used in whole days; the rest is without pay', () => {
    expect(vl({ VL: 5, SL: 0 })).toMatchObject({ days: 5, withPay: 5, withoutPay: 0 });
    expect(vl({ VL: 4.75, SL: 0 })).toMatchObject({ withPay: 4, withoutPay: 1 });
    expect(vl({ VL: 0.5, SL: 0 })).toMatchObject({ withPay: 0, withoutPay: 5 });
    expect(vl({ VL: 0, SL: 0 })).toMatchObject({ withPay: 0, withoutPay: 5 });
  });

  test('sick leave draws on SL credits, not VL', () => {
    const result = evaluate({ leaveCode: 'SL', balances: { VL: 20, SL: 1 }, filingDate: '2027-03-03', startDate: '2027-03-01', endDate: '2027-03-02',
      details: { sick_setting: 'out_patient', illness: 'Flu' } });
    expect(result).toMatchObject({ days: 2, withPay: 1, withoutPay: 1 });
  });

  test('forced leave is charged to VL and counts against its five-day year', () => {
    const forced = (used, days = 3) => evaluate({ leaveCode: 'FL', balances: { VL: 10, SL: 0 }, usedThisYear: used,
      startDate: '2027-03-01', endDate: days === 3 ? '2027-03-03' : '2027-03-05' });
    expect(forced(0)).toMatchObject({ errors: [], withPay: 3 });
    expect(forced(3).errors).toEqual(['Mandatory/Forced Leave is limited to 5 day(s) per year; 3 day(s) already filed or approved for 2027.']);
  });

  test('leave that is not charged to credits is entirely with pay', () => {
    const solo = evaluate({ leaveCode: 'SOLO', balances: { VL: 0, SL: 0 }, startDate: '2027-03-08', endDate: '2027-03-10', attachedKinds: ['solo_parent_id'] });
    expect(solo).toMatchObject({ days: 3, withPay: 3, withoutPay: 0 });
  });

  test.each([
    ['SPL', 3, 'Special Privilege Leave is limited to 3 day(s) per year'],
    ['SOLO', 7, 'Solo Parent Leave is limited to 7 day(s) per year'],
    ['VAWC', 10, '10-Day VAWC Leave is limited to 10 day(s) per year'],
    ['SEL', 5, 'Special Emergency (Calamity) Leave is limited to 5 day(s) per year'],
  ])('%s refuses days beyond its yearly limit of %i', (code, cap, message) => {
    const details = { SPL: { location: 'within_ph', location_detail: 'Baguio' }, SEL: { calamity_date: '2027-01-20', calamity_detail: 'Flood' } }[code] || {};
    const result = evaluate({ leaveCode: code, filingDate: '2027-02-15', usedThisYear: cap, startDate: '2027-03-01', endDate: '2027-03-01', details });
    expect(result.errors.some(error => error.startsWith(message))).toBe(true);
  });

  describe('monetization', () => {
    const monetize = (vlDays, slDays, balances = { VL: 10, SL: 10 }) => evaluate({ leaveCode: 'MONETIZATION', balances, details: { vl_days: vlDays, sl_days: slDays } });

    test('needs whole days, at least one, and no more than the credits', () => {
      expect(monetize(0, 0).errors).toEqual(['Enter the vacation and/or sick leave days to monetize.']);
      expect(monetize(1.5, 0).errors).toEqual(['Days to monetize must be whole numbers of zero or more.']);
      expect(monetize(-1, 2).errors).toEqual(['Days to monetize must be whole numbers of zero or more.']);
      expect(monetize('abc', 2).errors).toEqual(['Days to monetize must be whole numbers of zero or more.']);
      expect(monetize(11, 0).errors).toEqual(['Only 10 vacation leave day(s) are available to monetize.']);
      expect(monetize(2, 11).errors).toEqual(['Only 10 sick leave day(s) are available to monetize.']);
      expect(monetize(3, 2).errors).toEqual([]);
    });

    test('monetizing half or more of all credits requires the letter request', () => {
      expect(monetize(5, 5).missingDocuments.map(document => document.kind)).toEqual(['letter_request']);
      expect(monetize(5, 4).missingDocuments).toEqual([]);
    });
  });

  test('terminal leave needs credits to convert', () => {
    expect(evaluate({ leaveCode: 'TERMINAL', balances: { VL: 0.9, SL: 0.4 } }).errors)
      .toEqual(['There are no leave credits to convert to terminal leave pay.']);
    expect(evaluate({ leaveCode: 'TERMINAL', balances: { VL: 3.5, SL: 2 } })).toMatchObject({ errors: [], days: 5 });
  });
});

describe('eligibility by sex', () => {
  const maternity = sex => evaluate({ leaveCode: 'ML', sex, startDate: '2027-03-01', endDate: '2027-06-13' });

  test('maternity and special leave for women are for female employees; paternity for male', () => {
    expect(maternity('Male').errors).toContain('Maternity Leave is available to female employees only.');
    expect(maternity('Female').errors).toEqual([]);
    expect(evaluate({ leaveCode: 'PL', sex: 'Female', startDate: '2027-03-01', endDate: '2027-03-05' }).errors)
      .toContain('Paternity Leave is available to male employees only.');
    expect(evaluate({ leaveCode: 'PL', sex: 'male', startDate: '2027-03-01', endDate: '2027-03-05' }).errors).toEqual([]);
    expect(evaluate({ leaveCode: 'SLBW', sex: 'Male', startDate: '2027-03-08', endDate: '2027-03-09', details: { illness: 'Surgery' } }).errors)
      .toContain('Special Leave Benefits for Women is available to female employees only.');
  });

  test('an unknown sex is flagged for HR, not guessed or blocked', () => {
    for (const sex of [undefined, null, '', 'Prefer not to say']) {
      const result = maternity(sex);
      expect(result.errors).toEqual([]);
      expect(result.flags.map(flag => flag.code)).toContain('ELIGIBILITY_UNVERIFIED');
    }
  });

  test('other leave types are open to everyone', () => {
    const result = evaluate({ leaveCode: 'VL', sex: 'Male', startDate: '2027-03-01', endDate: '2027-03-01', details: { location: 'within_ph', location_detail: 'Baguio' } });
    expect(result.flags.map(flag => flag.code)).not.toContain('ELIGIBILITY_UNVERIFIED');
  });
});

describe('required supporting documents for every type', () => {
  // [leave code, extra input, document kinds that must be attached]
  const cases = [
    ['VL', { details: { location: 'within_ph', location_detail: 'Baguio' } }, []],
    ['FL', {}, []],
    ['SL', { filingDate: '2027-03-03', details: { sick_setting: 'out_patient', illness: 'Flu' } }, []],
    ['ML', {}, ['proof_of_pregnancy']],
    ['PL', {}, ['proof_of_delivery', 'marriage_contract']],
    ['SPL', { details: { location: 'within_ph', location_detail: 'Baguio' } }, []],
    ['SOLO', {}, ['solo_parent_id']],
    ['STUDY', { endDate: '2027-04-15', details: { study_purpose: 'masters' } }, ['study_contract', 'clearance']],
    ['VAWC', {}, ['vawc_proof']],
    ['RL', { filingDate: '2027-03-03', details: { accident_date: '2027-03-01' } }, ['letter_request', 'medical_certificate']],
    ['SLBW', { details: { illness: 'Surgery' } }, ['medical_certificate']],
    ['SEL', { filingDate: '2027-03-01', details: { calamity_date: '2027-02-20', calamity_detail: 'Flood' } }, []],
    ['AL', {}, ['pre_adoptive_placement']],
    ['OTHERS', { details: { others_specify: 'Jury duty' } }, []],
  ];

  test.each(cases)('%s requires exactly the documents the form lists', (code, extra, required) => {
    const input = { leaveCode: code, startDate: '2027-03-01', endDate: '2027-03-02', sex: 'Female', ...extra };
    const withoutDocs = evaluate(input);
    expect(withoutDocs.missingDocuments.map(document => document.kind)).toEqual(required);
    const withDocs = evaluate({ ...input, attachedKinds: required });
    expect(withDocs.missingDocuments).toEqual([]);
  });

  test('sick leave needs a medical certificate (or affidavit) when filed in advance or over five days', () => {
    const sick = extra => evaluate({ leaveCode: 'SL', details: { sick_setting: 'in_hospital', illness: 'Dengue', ...extra.details }, ...extra.input });
    expect(sick({ input: { startDate: '2027-03-01', endDate: '2027-03-02' } }).missingDocuments.map(document => document.kind)).toEqual(['medical_certificate']);
    expect(sick({ input: { filingDate: '2027-03-10', startDate: '2027-03-01', endDate: '2027-03-05' }, details: {} }).missingDocuments).toEqual([]);
    expect(sick({ input: { filingDate: '2027-03-10', startDate: '2027-03-01', endDate: '2027-03-09' }, details: {} }).missingDocuments.map(document => document.kind)).toEqual(['medical_certificate']);
    const noDoctor = evaluate({ leaveCode: 'SL', startDate: '2027-03-01', endDate: '2027-03-02', details: { sick_setting: 'out_patient', illness: 'Flu', consulted_doctor: false } });
    expect(noDoctor.documents[0].label).toContain('Affidavit');
  });

  test('thirty calendar days or more also needs a clearance', () => {
    const study = evaluate({ leaveCode: 'STUDY', startDate: '2027-03-01', endDate: '2027-03-30', details: { study_purpose: 'masters' } });
    expect(study.missingDocuments.map(document => document.kind)).toContain('clearance');
  });
});
