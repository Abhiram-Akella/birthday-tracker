/**
 * Birthday Tracker backend (Google Apps Script, bound to your Google Sheet).
 *
 * 1. A small JSON API used by the web page (list, add, update, delete), locked by a passphrase.
 * 2. A daily job that sends you a WhatsApp message when it is a friend's birthday.
 *
 * Message text is hardcoded below. The only variable is the friend's name from the sheet.
 */

/* ------------------------------ settings ------------------------------ */

var SHEET_BIRTHDAYS = 'Birthdays';
var SHEET_RECIPIENTS = 'Recipients';
var BIRTHDAY_HEADERS = ['ID', 'Name', 'Day', 'Month', 'Year', 'Relationship', 'Notes', 'LastReminderSent', 'LastAdvanceSent'];
var RECIPIENT_HEADERS = ['Label', 'Number', 'Active', 'CallMeBotApiKey'];

var REMINDER_HOUR = 8;      // 24h clock, in the script time zone (Asia/Kolkata, see appsscript.json)
var RETRY_HOUR = 12;        // a second run that only sends if the first one failed
var ADVANCE_DAYS = 0;       // 0 = only on the day. Set to 1 for an extra "tomorrow" heads-up.

var MAX_NAME = 60, MAX_REL = 40, MAX_NOTES = 200;

/* ------------------------------ pure helpers ------------------------------ */

function isLeap_(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }

function daysInMonth_(m, y) {
  return [31, isLeap_(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
}

// 29 Feb birthdays are celebrated on 28 Feb in non-leap years.
function matchesDate_(day, month, y, m, d) {
  if (month !== m) return false;
  var eff = (month === 2 && day === 29 && !isLeap_(y)) ? 28 : day;
  return eff === d;
}

function addDays_(y, m, d, n) {
  var dt = new Date(Date.UTC(y, m - 1, d + n));
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
}

function joinNames_(names) {
  if (names.length <= 1) return names.join('');
  return names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
}

function composeMessage_(names, kind, offset) {
  var who = joinNames_(names);
  if (kind === 'advance') {
    var when = offset === 1 ? 'tomorrow' : 'in ' + offset + ' days';
    return '🎈 Heads-up: ' + when + ' is the birthday of ' + who + '.';
  }
  return '🎂 Birthday reminder: today is the birthday of ' + who + '. Don\'t forget to wish them!';
}

function normalizeNumber_(raw) {
  var digits = String(raw == null ? '' : raw).replace(/\D/g, '');
  return (digits.length >= 8 && digits.length <= 15) ? digits : '';
}

function isTruthy_(v) {
  return /^(y|yes|true|1)$/i.test(String(v == null ? '' : v).trim());
}

function safeEqual_(a, b) {
  a = String(a); b = String(b);
  var diff = a.length ^ b.length;
  for (var i = 0; i < Math.max(a.length, b.length); i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

// Returns a cleaned entry or throws {userError: '...'}.
function validateEntry_(d, thisYear) {
  var fail = function (msg) { throw { userError: msg }; };
  var name = String(d.name == null ? '' : d.name).trim();
  if (!name) fail('Enter a name.');
  if (name.length > MAX_NAME) fail('Name is too long.');
  var day = Number(d.day), month = Number(d.month);
  if (!Number.isInteger(day) || !Number.isInteger(month) || month < 1 || month > 12 ||
      day < 1 || day > daysInMonth_(month, 2000)) fail('That date does not exist.');
  var year = '';
  if (d.year !== null && d.year !== undefined && String(d.year).trim() !== '') {
    year = Number(d.year);
    if (!Number.isInteger(year) || year < 1900 || year > thisYear) fail('Year must be between 1900 and this year.');
    if (month === 2 && day === 29 && !isLeap_(year)) fail('That year was not a leap year.');
  }
  var rel = String(d.relationship == null ? '' : d.relationship).trim();
  var notes = String(d.notes == null ? '' : d.notes).trim();
  if (rel.length > MAX_REL) fail('Relationship is too long.');
  if (notes.length > MAX_NOTES) fail('Notes are too long.');
  return { name: name, day: day, month: month, year: year, relationship: rel, notes: notes };
}

/* ------------------------------ sheet access ------------------------------ */

function ss_() { return SpreadsheetApp.getActiveSpreadsheet(); }

function ensureSheet_(name, headers) {
  var sh = ss_().getSheetByName(name) || ss_().insertSheet(name);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

// Text columns are formatted as plain text so a value like =HYPERLINK(...) is never run as a formula.
function textFormat_(sh, firstCol, numCols) {
  sh.getRange(2, firstCol, Math.max(sh.getMaxRows() - 1, 1), numCols).setNumberFormat('@');
}

function setup() {
  var b = ensureSheet_(SHEET_BIRTHDAYS, BIRTHDAY_HEADERS);
  textFormat_(b, 2, 1);   // Name
  textFormat_(b, 6, 2);   // Relationship, Notes
  textFormat_(b, 8, 2);   // LastReminderSent, LastAdvanceSent
  var r = ensureSheet_(SHEET_RECIPIENTS, RECIPIENT_HEADERS);
  textFormat_(r, 1, 2);   // Label, Number
  if (r.getLastRow() === 1) r.appendRow(['Me', '', 'Y', '']);
  if (!PropertiesService.getScriptProperties().getProperty('APP_KEY')) {
    Logger.log('Set the APP_KEY script property (Project Settings > Script properties) before using the web page.');
  }
  return 'Tabs are ready.';
}

function readBirthdays_() {
  var sh = ss_().getSheetByName(SHEET_BIRTHDAYS);
  if (!sh || sh.getLastRow() < 2) return [];
  var values = sh.getRange(2, 1, sh.getLastRow() - 1, BIRTHDAY_HEADERS.length).getValues();
  var out = [];
  values.forEach(function (r, i) {
    var day = Number(r[2]), month = Number(r[3]);
    if (!r[1] || !Number.isInteger(day) || !Number.isInteger(month)) return; // skip incomplete rows
    out.push({
      row: i + 2, id: String(r[0] || ''), name: String(r[1]), day: day, month: month,
      year: r[4] === '' ? null : Number(r[4]), relationship: String(r[5] || ''), notes: String(r[6] || ''),
      lastReminderSent: String(r[7] || ''), lastAdvanceSent: String(r[8] || '')
    });
  });
  return out;
}

function publicShape_(p) {
  return { id: p.id, name: p.name, day: p.day, month: p.month, year: p.year, relationship: p.relationship, notes: p.notes };
}

function findRow_(id) {
  var list = readBirthdays_();
  for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i].row;
  return 0;
}

function writeEntry_(sh, row, id, e) {
  sh.getRange(row, 2).setNumberFormat('@');
  sh.getRange(row, 6, 1, 2).setNumberFormat('@');
  sh.getRange(row, 1, 1, 7).setValues([[id, e.name, e.day, e.month, e.year, e.relationship, e.notes]]);
}

/* ------------------------------ web API ------------------------------ */

function doGet() {
  return json_({ ok: true, service: 'birthday-tracker' });
}

function doPost(e) {
  var out;
  try {
    var req = JSON.parse(e.postData.contents);
    if (!checkKey_(req.key)) out = { ok: false, error: 'unauthorized' };
    else out = route_(String(req.action), req.data || {});
  } catch (err) {
    if (err && err.userError) out = { ok: false, error: err.userError };
    else { console.error(err); out = { ok: false, error: 'Something went wrong.' }; }
  }
  return json_(out);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function checkKey_(key) {
  var cache = CacheService.getScriptCache();
  if (Number(cache.get('fails') || 0) >= 20) return false; // paused for a few minutes after repeated misses
  var stored = PropertiesService.getScriptProperties().getProperty('APP_KEY');
  var ok = !!stored && typeof key === 'string' && key.length > 0 && safeEqual_(stored, key);
  if (!ok) cache.put('fails', String(Number(cache.get('fails') || 0) + 1), 600);
  return ok;
}

function route_(action, data) {
  var sh = ensureSheet_(SHEET_BIRTHDAYS, BIRTHDAY_HEADERS);
  if (action === 'list') {
    return { ok: true, birthdays: readBirthdays_().map(publicShape_) };
  }
  var thisYear = Number(Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy'));
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (action === 'add') {
      var entry = validateEntry_(data, thisYear);
      var id = Utilities.getUuid();
      writeEntry_(sh, sh.getLastRow() + 1, id, entry);
      return { ok: true, birthday: Object.assign({ id: id }, entry) };
    }
    if (action === 'update') {
      var row = findRow_(String(data.id));
      if (!row) throw { userError: 'That birthday no longer exists. Reload the page.' };
      var cleaned = validateEntry_(data, thisYear);
      writeEntry_(sh, row, String(data.id), cleaned); // leaves the "sent" columns alone
      return { ok: true };
    }
    if (action === 'delete') {
      var r = findRow_(String(data.id));
      if (!r) throw { userError: 'That birthday no longer exists. Reload the page.' };
      sh.deleteRow(r);
      return { ok: true };
    }
  } finally {
    lock.releaseLock();
  }
  return { ok: false, error: 'Unknown action.' };
}

/* ------------------------------ reminders ------------------------------ */

function readRecipients_() {
  var sh = ss_().getSheetByName(SHEET_RECIPIENTS);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, RECIPIENT_HEADERS.length).getValues()
    .map(function (r) { return { label: String(r[0] || ''), number: normalizeNumber_(r[1]), active: isTruthy_(r[2]), apiKey: String(r[3] || '').trim() }; })
    .filter(function (r) { return r.active && r.number; });
}

function sendDailyReminders() {
  var tz = Session.getScriptTimeZone();
  var todayStr = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  var p = todayStr.split('-').map(Number);
  var people = readBirthdays_();
  var recipients = readRecipients_();
  var sh = ss_().getSheetByName(SHEET_BIRTHDAYS);
  var problems = [];

  var jobs = [{ kind: 'today', offset: 0, sentCol: 8, field: 'lastReminderSent' }];
  if (ADVANCE_DAYS > 0) jobs.push({ kind: 'advance', offset: ADVANCE_DAYS, sentCol: 9, field: 'lastAdvanceSent' });

  jobs.forEach(function (job) {
    var t = addDays_(p[0], p[1], p[2], job.offset);
    var due = people.filter(function (x) { return matchesDate_(x.day, x.month, t.y, t.m, t.d) && x[job.field] !== todayStr; });
    if (!due.length) return;
    if (!recipients.length) { problems.push('No active recipient with a valid number in the Recipients tab.'); return; }

    var names = due.map(function (x) { return x.name.replace(/[\r\n\t]+/g, ' '); });
    var anySent = false;
    recipients.forEach(function (rc) {
      var res = sendWhatsApp_(rc, names, job.kind, job.offset);
      if (res.ok) anySent = true;
      else problems.push((rc.label || rc.number) + ': ' + res.detail);
    });
    if (anySent) due.forEach(function (x) { sh.getRange(x.row, job.sentCol).setNumberFormat('@').setValue(todayStr); });
  });

  if (problems.length) notifyOwner_('Birthday reminder problem', problems.join('\n'));
}

function sendWhatsApp_(recipient, names, kind, offset) {
  var props = PropertiesService.getScriptProperties();
  var provider = (props.getProperty('WA_PROVIDER') || 'callmebot').toLowerCase();
  try {
    if (provider === 'meta') return sendMeta_(props, recipient, names, kind);
    return sendCallMeBot_(recipient, composeMessage_(names, kind, offset));
  } catch (err) {
    return { ok: false, detail: String(err) };
  }
}

function sendCallMeBot_(recipient, text) {
  if (!recipient.apiKey) return { ok: false, detail: 'No CallMeBotApiKey for this recipient.' };
  var url = 'https://api.callmebot.com/whatsapp.php?phone=' + encodeURIComponent('+' + recipient.number) +
    '&text=' + encodeURIComponent(text) + '&apikey=' + encodeURIComponent(recipient.apiKey);
  var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  var body = res.getContentText().replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  var ok = res.getResponseCode() === 200 && !/error|invalid|not\s+valid|wrong/i.test(body);
  return { ok: ok, detail: ok ? 'sent' : 'CallMeBot said: ' + body.slice(0, 200) };
}

function sendMeta_(props, recipient, names, kind) {
  var token = props.getProperty('META_TOKEN'), phoneId = props.getProperty('META_PHONE_ID');
  var template = kind === 'advance' ? props.getProperty('META_TEMPLATE_ADVANCE') : props.getProperty('META_TEMPLATE_TODAY');
  if (!token || !phoneId || !template) return { ok: false, detail: 'Meta settings are incomplete (META_TOKEN, META_PHONE_ID, template name).' };
  var payload = {
    messaging_product: 'whatsapp', to: recipient.number, type: 'template',
    template: {
      name: template, language: { code: props.getProperty('META_LANG') || 'en' },
      components: [{ type: 'body', parameters: [{ type: 'text', text: joinNames_(names) }] }]
    }
  };
  var res = UrlFetchApp.fetch('https://graph.facebook.com/v21.0/' + encodeURIComponent(phoneId) + '/messages', {
    method: 'post', contentType: 'application/json', headers: { Authorization: 'Bearer ' + token },
    payload: JSON.stringify(payload), muteHttpExceptions: true
  });
  var ok = res.getResponseCode() >= 200 && res.getResponseCode() < 300;
  return { ok: ok, detail: ok ? 'sent' : 'Meta said: ' + res.getContentText().slice(0, 300) };
}

function notifyOwner_(subject, body) {
  console.error(subject + ': ' + body);
  try { MailApp.sendEmail(Session.getEffectiveUser().getEmail(), subject, body); } catch (e) { console.error(e); }
}

/* ------------------------------ menu and triggers ------------------------------ */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Birthdays')
    .addItem('Set up tabs', 'menuSetup_')
    .addItem('Send a test message', 'sendTestMessage')
    .addItem('Install daily trigger', 'installTriggers')
    .addToUi();
}

function menuSetup_() { SpreadsheetApp.getUi().alert(setup()); }

function sendTestMessage() {
  var recipients = readRecipients_();
  var ui = SpreadsheetApp.getUi();
  if (!recipients.length) { ui.alert('No active recipient with a valid number in the Recipients tab.'); return; }
  var lines = recipients.map(function (rc) {
    var res = sendWhatsApp_(rc, ['Test Person'], 'today', 0);
    return (rc.label || rc.number) + ': ' + (res.ok ? 'sent' : res.detail);
  });
  ui.alert('Test result', lines.join('\n'), ui.ButtonSet.OK);
}

function installTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'sendDailyReminders') ScriptApp.deleteTrigger(t);
  });
  [REMINDER_HOUR, RETRY_HOUR].forEach(function (hour) {
    ScriptApp.newTrigger('sendDailyReminders').timeBased().everyDays(1).atHour(hour).create();
  });
  try { SpreadsheetApp.getUi().alert('Daily triggers installed for ' + REMINDER_HOUR + ':00 and ' + RETRY_HOUR + ':00 (' + Session.getScriptTimeZone() + ').'); } catch (e) { /* run from the editor */ }
}
