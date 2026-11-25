const REGULAR = 'Regular Holiday';
const SPECIAL = 'Special Non-Working Holiday';

// Western (Gregorian) Easter Sunday via the anonymous Gregorian algorithm.
function easterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

function isoDate(date) {
  return date.toISOString().slice(0, 10);
}

function fixed(month, day) {
  return (year) => new Date(Date.UTC(year, month - 1, day));
}

function relativeToEaster(offsetDays) {
  return (year) => {
    const date = easterSunday(year);
    date.setUTCDate(date.getUTCDate() + offsetDays);
    return date;
  };
}

function lastMondayOfAugust(year) {
  const date = new Date(Date.UTC(year, 7, 31));
  while (date.getUTCDay() !== 1) date.setUTCDate(date.getUTCDate() - 1);
  return date;
}

/*
 * Holidays whose date follows a fixed rule (statute or the long-standing annual
 * proclamation pattern). Holidays that depend on a lunar calendar or a yearly
 * proclamation (Eid'l Fitr, Eid'l Adha, Chinese New Year, one-off declarations)
 * cannot be computed and are added manually by HR.
 */
const RULES = [
  { key: 'new-years-day', name: "New Year's Day", type: REGULAR, date: fixed(1, 1) },
  { key: 'maundy-thursday', name: 'Maundy Thursday', type: REGULAR, date: relativeToEaster(-3) },
  { key: 'good-friday', name: 'Good Friday', type: REGULAR, date: relativeToEaster(-2) },
  { key: 'araw-ng-kagitingan', name: 'Araw ng Kagitingan', type: REGULAR, date: fixed(4, 9) },
  { key: 'labor-day', name: 'Labor Day', type: REGULAR, date: fixed(5, 1) },
  { key: 'independence-day', name: 'Independence Day', type: REGULAR, date: fixed(6, 12) },
  { key: 'national-heroes-day', name: 'National Heroes Day', type: REGULAR, date: lastMondayOfAugust },
  { key: 'bonifacio-day', name: 'Bonifacio Day', type: REGULAR, date: fixed(11, 30) },
  { key: 'christmas-day', name: 'Christmas Day', type: REGULAR, date: fixed(12, 25) },
  { key: 'rizal-day', name: 'Rizal Day', type: REGULAR, date: fixed(12, 30) },
  { key: 'black-saturday', name: 'Black Saturday', type: SPECIAL, date: relativeToEaster(-1) },
  { key: 'ninoy-aquino-day', name: 'Ninoy Aquino Day', type: SPECIAL, date: fixed(8, 21) },
  { key: 'all-saints-day', name: "All Saints' Day", type: SPECIAL, date: fixed(11, 1) },
  { key: 'immaculate-conception', name: 'Feast of the Immaculate Conception', type: SPECIAL, date: fixed(12, 8) },
  { key: 'christmas-eve', name: 'Christmas Eve', type: SPECIAL, date: fixed(12, 24) },
  { key: 'new-years-eve', name: "New Year's Eve", type: SPECIAL, date: fixed(12, 31) },
];

function philippineHolidays(year) {
  return RULES.map(rule => ({
    key: rule.key,
    name: rule.name,
    type: rule.type,
    date: isoDate(rule.date(year)),
  })).sort((a, b) => a.date.localeCompare(b.date));
}

module.exports = { philippineHolidays, easterSunday, RULES };
