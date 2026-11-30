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

test('composePush_ for one person includes relationship and age', () => {
  const c = G('composePush_');
  const one = c([{ name: 'Meera', relationship: 'College friend', year: 1991 }], 2026);
  assert.strictEqual(one.title, "🎂 Meera's birthday today");
  assert.strictEqual(one.body, "College friend · turns 35. Don't forget to wish them!");
  assert.strictEqual(c([{ name: 'Dev', relationship: '', year: null }], 2026).body, "Don't forget to wish them!");
});

test('composePush_ for several people lists the names', () => {
  const m = G('composePush_')([{ name: 'A' }, { name: 'B\n' }, { name: 'C' }], 2026);
  assert.strictEqual(m.title, '🎂 3 birthdays today');
  assert.strictEqual(m.body, "A, B and C. Don't forget to wish them!");
});

test('validSubscription_ accepts real shapes and rejects junk', () => {
  const v = G('validSubscription_');
  const good = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc:def', keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) } };
  assert.ok(v(good));
  assert.strictEqual(v({ ...good, endpoint: 'http://x.test/' }), null);
  assert.strictEqual(v({ ...good, keys: { p256dh: 'short', auth: 'a'.repeat(22) } }), null);
  assert.strictEqual(v({ ...good, keys: { p256dh: 'B'.repeat(87), auth: '<script>'.repeat(3) } }), null);
  assert.strictEqual(v(null), null);
});

test('WhatsApp stays off unless WA_PROVIDER is meta', () => {
  const props = {};
  ctx.PropertiesService = { getScriptProperties: () => ({ getProperty: (k) => props[k] || null }) };
  assert.strictEqual(G('whatsappEnabled_')(), false);
  props.WA_PROVIDER = 'callmebot';
  assert.strictEqual(G('whatsappEnabled_')(), false);
  props.WA_PROVIDER = 'Meta';
  assert.strictEqual(G('whatsappEnabled_')(), true);
});
