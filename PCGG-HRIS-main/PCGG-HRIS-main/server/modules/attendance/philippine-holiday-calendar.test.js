const { philippineHolidays, easterSunday } = require('./philippine-holiday-calendar');

const byKey = (year) => Object.fromEntries(philippineHolidays(year).map(h => [h.key, h]));

describe('Philippine holiday calendar rules', () => {
  test.each([
    [2024, '2024-03-31'],
    [2025, '2025-04-20'],
    [2026, '2026-04-05'],
    [2027, '2027-03-28'],
    [2028, '2028-04-16'],
  ])('computes Easter Sunday for %i', (year, expected) => {
    expect(easterSunday(year).toISOString().slice(0, 10)).toBe(expected);
  });

  test('derives Holy Week holidays from Easter', () => {
    const h2026 = byKey(2026);
    expect(h2026['maundy-thursday'].date).toBe('2026-04-02');
    expect(h2026['good-friday'].date).toBe('2026-04-03');
    expect(h2026['black-saturday'].date).toBe('2026-04-04');

    const h2027 = byKey(2027);
    expect(h2027['maundy-thursday'].date).toBe('2027-03-25');
    expect(h2027['good-friday'].date).toBe('2027-03-26');
    expect(h2027['black-saturday'].date).toBe('2027-03-27');
  });

  test('places National Heroes Day on the last Monday of August', () => {
    expect(byKey(2025)['national-heroes-day'].date).toBe('2025-08-25');
    expect(byKey(2026)['national-heroes-day'].date).toBe('2026-08-31');
    expect(byKey(2027)['national-heroes-day'].date).toBe('2027-08-30');
  });

  test('keeps fixed-date holidays on their dates every year', () => {
    for (const year of [2026, 2027, 2028]) {
      const h = byKey(year);
      expect(h['new-years-day'].date).toBe(`${year}-01-01`);
      expect(h['araw-ng-kagitingan'].date).toBe(`${year}-04-09`);
      expect(h['labor-day'].date).toBe(`${year}-05-01`);
      expect(h['independence-day'].date).toBe(`${year}-06-12`);
      expect(h['bonifacio-day'].date).toBe(`${year}-11-30`);
      expect(h['christmas-day'].date).toBe(`${year}-12-25`);
      expect(h['rizal-day'].date).toBe(`${year}-12-30`);
    }
  });

  test('classifies holidays and returns them sorted by date within the requested year', () => {
    const list = philippineHolidays(2027);
    expect(list.every(h => h.date.startsWith('2027-'))).toBe(true);
    expect([...list].sort((a, b) => a.date.localeCompare(b.date))).toEqual(list);
    expect(byKey(2027)['christmas-day'].type).toBe('Regular Holiday');
    expect(byKey(2027)['christmas-eve'].type).toBe('Special Non-Working Holiday');
    expect(new Set(list.map(h => h.key)).size).toBe(list.length);
  });
});
