const test = require('node:test');
const assert = require('node:assert');
const D = require('../web/dates.js');

test('validates day and month', () => {
  assert.ok(D.isValidDayMonth(29, 2));
  assert.ok(!D.isValidDayMonth(30, 2));
  assert.ok(!D.isValidDayMonth(31, 4));
  assert.ok(!D.isValidDayMonth(0, 1));
  assert.ok(!D.isValidDayMonth(1, 13));
});

test('next occurrence later this year and next year', () => {
  const a = D.nextOccurrence(5, 12, new Date(2026, 10, 28));
  assert.deepStrictEqual([a.year, a.month, a.day, a.daysUntil], [2026, 12, 5, 7]);
  const b = D.nextOccurrence(5, 11, new Date(2026, 10, 28));
  assert.deepStrictEqual([b.year, b.daysUntil], [2027, 342]);
});

test('birthday today is 0 days away', () => {
  assert.strictEqual(D.nextOccurrence(28, 11, new Date(2026, 10, 28)).daysUntil, 0);
});

test('29 Feb falls on 28 Feb in non-leap years and 29 Feb in leap years', () => {
  const a = D.nextOccurrence(29, 2, new Date(2027, 0, 10));
  assert.deepStrictEqual([a.year, a.month, a.day, a.daysUntil], [2027, 2, 28, 49]);
  const b = D.nextOccurrence(29, 2, new Date(2028, 0, 10));
  assert.deepStrictEqual([b.year, b.month, b.day], [2028, 2, 29]);
});

test('year boundary: 1 Jan seen from 31 Dec is tomorrow', () => {
  assert.strictEqual(D.nextOccurrence(1, 1, new Date(2026, 11, 31)).daysUntil, 1);
});

test('turning age', () => {
  assert.strictEqual(D.turningAge(1995, 2026), 31);
  assert.strictEqual(D.turningAge(null, 2026), null);
});

test('dial fraction stays within [0, 1)', () => {
  assert.strictEqual(D.dialFraction(1, 1), 0);
  assert.ok(D.dialFraction(31, 12) < 1);
  assert.strictEqual(D.dialFraction(29, 2), D.dialFraction(28, 2));
});

test('labels and groups', () => {
  assert.strictEqual(D.describeDays(0), 'Today');
  assert.strictEqual(D.describeDays(1), 'Tomorrow');
  assert.strictEqual(D.describeDays(9), 'in 9 days');
  assert.strictEqual(D.weekday(2026, 11, 28), 'Sat');
});

test('groups follow calendar months, not a 30-day window', () => {
  const group = (todayDate, day, month) => {
    const occ = D.nextOccurrence(day, month, todayDate);
    return D.groupFor(occ.daysUntil, occ, todayDate);
  };
  const nov29 = new Date(2026, 10, 29);
  assert.strictEqual(group(nov29, 29, 11), 'Today');
  assert.strictEqual(group(nov29, 3, 12), 'This week');
  assert.strictEqual(group(nov29, 31, 12), 'Next month'); // 32 days away, but next calendar month
  assert.strictEqual(group(nov29, 1, 1), 'Later');
  const dec1 = new Date(2026, 11, 1);
  assert.strictEqual(group(dec1, 20, 12), 'This month');
  assert.strictEqual(group(dec1, 31, 12), 'This month'); // 30 days away, same calendar month
  assert.strictEqual(group(dec1, 15, 1), 'Next month');
  assert.strictEqual(group(dec1, 15, 2), 'Later');
  // A birthday that already passed this year lands next year
  assert.strictEqual(group(new Date(2026, 11, 20), 5, 12), 'Later');
});
