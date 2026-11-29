/* Date helpers shared by the page and the tests. No dependencies. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BDates = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'];
  var WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  function isLeap(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }

  function daysInMonth(m, y) {
    return [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
  }

  function isValidDayMonth(d, m) {
    return Number.isInteger(d) && Number.isInteger(m) && m >= 1 && m <= 12 &&
      d >= 1 && d <= daysInMonth(m, 2000); // 2000 is a leap year, so 29 Feb is allowed
  }

  // 29 Feb birthdays are celebrated on 28 Feb in non-leap years.
  function effectiveDay(d, m, y) { return (m === 2 && d === 29 && !isLeap(y)) ? 28 : d; }

  function utcDays(y, m, d) { return Math.round(Date.UTC(y, m - 1, d) / 86400000); }

  // today: a Date whose local y/m/d are used. Returns the next time the birthday lands.
  function nextOccurrence(day, month, today) {
    var y = today.getFullYear();
    var t = utcDays(y, today.getMonth() + 1, today.getDate());
    var c = utcDays(y, month, effectiveDay(day, month, y));
    if (c < t) { y += 1; c = utcDays(y, month, effectiveDay(day, month, y)); }
    return { year: y, month: month, day: effectiveDay(day, month, y), daysUntil: c - t };
  }

  function turningAge(birthYear, occurrenceYear) {
    return birthYear ? occurrenceYear - birthYear : null;
  }

  // Position on the year dial, 0 at 1 Jan and just under 1 at 31 Dec.
  function dialFraction(day, month) {
    var d = effectiveDay(day, month, 2001);
    return (utcDays(2001, month, d) - utcDays(2001, 1, 1)) / 365;
  }

  function describeDays(n) {
    if (n === 0) return 'Today';
    if (n === 1) return 'Tomorrow';
    return 'in ' + n + ' days';
  }

  function weekday(y, m, d) { return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]; }

  // Today and "This week" count days. After that, groups follow calendar months:
  // the rest of this month, then next month, then everything later.
  function groupFor(n, occ, today) {
    if (n === 0) return 'Today';
    if (n <= 7) return 'This week';
    var ahead = (occ.year - today.getFullYear()) * 12 + (occ.month - (today.getMonth() + 1));
    if (ahead <= 0) return 'This month';
    if (ahead === 1) return 'Next month';
    return 'Later';
  }

  return {
    MONTHS: MONTHS, isLeap: isLeap, daysInMonth: daysInMonth, isValidDayMonth: isValidDayMonth,
    effectiveDay: effectiveDay, nextOccurrence: nextOccurrence, turningAge: turningAge,
    dialFraction: dialFraction, describeDays: describeDays, weekday: weekday, groupFor: groupFor
  };
});
