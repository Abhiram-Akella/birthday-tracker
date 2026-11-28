// Loads the Apps Script file in a sandbox and tests its pure helpers.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ctx = vm.createContext({ console });
vm.runInContext(fs.readFileSync(path.join(__dirname, '../apps-script/Code.gs'), 'utf8'), ctx);
const G = (name) => ctx[name];

test('matchesDate_ handles 29 Feb', () => {
  assert.ok(G('matchesDate_')(29, 2, 2027, 2, 28));
  assert.ok(!G('matchesDate_')(29, 2, 2027, 3, 1));
  assert.ok(G('matchesDate_')(29, 2, 2028, 2, 29));
  assert.ok(!G('matchesDate_')(29, 2, 2028, 2, 28));
  assert.ok(G('matchesDate_')(28, 11, 2026, 11, 28));
  assert.ok(!G('matchesDate_')(28, 11, 2026, 12, 28));
});

test('addDays_ rolls over month and year', () => {
  assert.deepStrictEqual({ ...G('addDays_')(2026, 12, 31, 1) }, { y: 2027, m: 1, d: 1 });
  assert.deepStrictEqual({ ...G('addDays_')(2027, 2, 28, 1) }, { y: 2027, m: 3, d: 1 });
});

test('joinNames_', () => {
  const j = G('joinNames_');
  assert.strictEqual(j(['A']), 'A');
  assert.strictEqual(j(['A', 'B']), 'A and B');
  assert.strictEqual(j(['A', 'B', 'C']), 'A, B and C');
});

test('composeMessage_ uses only the names as variables', () => {
  const c = G('composeMessage_');
  assert.match(c(['Meera'], 'today', 0), /today is the birthday of Meera\./);
  assert.match(c(['A', 'B'], 'today', 0), /birthday of A and B\./);
  assert.match(c(['A'], 'advance', 1), /tomorrow is the birthday of A/);
  assert.match(c(['A'], 'advance', 3), /in 3 days is the birthday of A/);
});

test('normalizeNumber_', () => {
  const n = G('normalizeNumber_');
  assert.strictEqual(n('+91 98765-43210'), '919876543210');
  assert.strictEqual(n('123'), '');
  assert.strictEqual(n(''), '');
});

test('isTruthy_', () => {
  const t = G('isTruthy_');
  assert.ok(t('Y') && t(' yes ') && t(true) && t('TRUE'));
  assert.ok(!t('N') && !t('') && !t(undefined));
});

test('safeEqual_', () => {
  assert.ok(G('safeEqual_')('abc', 'abc'));
  assert.ok(!G('safeEqual_')('abc', 'abd'));
  assert.ok(!G('safeEqual_')('abc', 'abcd'));
});

test('validateEntry_ accepts good data and trims', () => {
  const v = G('validateEntry_');
  const out = v({ name: '  Meera ', day: '5', month: 12, year: '', relationship: ' Friend ', notes: '' }, 2026);
  assert.strictEqual(out.name, 'Meera');
  assert.strictEqual(out.day, 5);
  assert.strictEqual(out.year, '');
  assert.strictEqual(out.relationship, 'Friend');
});

test('validateEntry_ rejects bad data', () => {
  const v = G('validateEntry_');
  const bad = (d) => assert.throws(() => v(d, 2026), (e) => typeof e.userError === 'string');
  bad({ name: '', day: 1, month: 1 });
  bad({ name: 'A', day: 31, month: 4 });
  bad({ name: 'A', day: 30, month: 2 });
  bad({ name: 'A', day: 1, month: 13 });
  bad({ name: 'A', day: 1, month: 1, year: 2027 });
  bad({ name: 'A', day: 1, month: 1, year: 1800 });
  bad({ name: 'A', day: 29, month: 2, year: 2027 });
  bad({ name: 'x'.repeat(61), day: 1, month: 1 });
  bad({ name: 'A', day: 1.5, month: 1 });
});

test('validateEntry_ allows 29 Feb in a leap year', () => {
  assert.strictEqual(G('validateEntry_')({ name: 'A', day: 29, month: 2, year: 2000 }, 2026).year, 2000);
});
