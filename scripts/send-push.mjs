// Sends today's birthday notification to every subscribed browser.
// Run by .github/workflows/notify.yml. The repository is public, so this script never
// logs names, message text or subscription endpoints: only counts.
//
// Env: APP_KEY, VAPID_PRIVATE_KEY (secrets), TEST ("true" for a test notification),
//      FORCE ("true" for a manual run: send even if today's notification already went out),
//      EARLIEST_IST ("08:00": scheduled runs wait until then).
import fs from 'node:fs';
import webpush from 'web-push';

const cfgText = fs.readFileSync(new URL('../web/config.js', import.meta.url), 'utf8');
const pick = (name) => (cfgText.match(new RegExp(name + "\\s*:\\s*'([^']*)'")) || [])[1] || '';
const API_URL = pick('apiUrl');
const VAPID_PUBLIC = pick('vapidPublicKey');
const PAGE_URL = 'https://abhiram-akella.github.io/birthday-tracker/';
const { APP_KEY, VAPID_PRIVATE_KEY } = process.env;
const TEST = process.env.TEST === 'true';
const FORCE = process.env.FORCE === 'true';

function fail(msg) { console.error('::error::' + msg); process.exit(1); }

if (!API_URL || !VAPID_PUBLIC) fail('apiUrl or vapidPublicKey is missing from web/config.js.');
if (!APP_KEY || !VAPID_PRIVATE_KEY) fail('Add the APP_KEY and VAPID_PRIVATE_KEY repository secrets.');

// India has no daylight saving, so IST is always UTC+5:30.
const IST_MS = 5.5 * 3600 * 1000;
function istNow() { return new Date(Date.now() + IST_MS); }

async function waitUntilEarliest() {
  const m = /^(\d\d):(\d\d)$/.exec(process.env.EARLIEST_IST || '');
  if (!m || TEST) return;
  const now = istNow();
  const target = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), +m[1], +m[2]);
  const wait = target - now.getTime();
  if (wait > 0 && wait < 20 * 60 * 1000) {
    console.log(`Waiting ${Math.round(wait / 1000)}s until ${m[0]} IST.`);
    await new Promise((r) => setTimeout(r, wait));
  }
}

async function api(action, data) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ key: APP_KEY, action, data }),
        redirect: 'follow'
      });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error === 'unauthorized' ? 'The APP_KEY secret does not match the sheet.' : String(json.error));
      return json;
    } catch (e) {
      if (attempt >= 3 || /APP_KEY/.test(e.message)) throw e;
      await new Promise((r) => setTimeout(r, 5000 * attempt));
    }
  }
}

// Notifications expire at midnight IST, so a computer that was off all day never shows a stale one.
function secondsUntilMidnightIst() {
  const now = istNow();
  const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(60, Math.floor((midnight - now.getTime()) / 1000));
}

async function main() {
  await waitUntilEarliest();
  const job = await api('pushData', { test: TEST, force: FORCE });
  if (!job.due) {
    // The date is the sheet's idea of "today" (its time zone), which helps spot a wrong time zone.
    console.log(job.reason === 'sent'
      ? `Already sent for ${job.date}. Run the workflow by hand to send it again.`
      : job.reason === 'none'
        ? `No birthday on ${job.date} in the sheet. Check the row's Day and Month columns.`
        // An older Code.gs gives no reason; redeploy it so manual runs can resend.
        : `Nothing to send for ${job.date}. Update Code.gs in Apps Script and redeploy it.`);
    return;
  }
  if (!job.subscriptions.length) { console.log('No browsers are subscribed.'); return; }

  webpush.setVapidDetails(PAGE_URL, VAPID_PUBLIC, VAPID_PRIVATE_KEY);
  const payload = JSON.stringify({ title: job.title, body: job.body, tag: 'birthday-' + job.date, url: PAGE_URL });
  const options = { TTL: secondsUntilMidnightIst(), urgency: 'high' };

  let sent = 0, failed = 0;
  const gone = [];
  for (const sub of job.subscriptions) {
    try {
      await webpush.sendNotification(sub, payload, options);
      sent++;
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) gone.push(sub.endpoint); // browser unsubscribed
      else {
        failed++;
        console.error(e.statusCode === 403
          ? 'One send failed (HTTP 403): that browser subscribed with a different key, or VAPID_PRIVATE_KEY does not match vapidPublicKey. Open the site in that browser to re-subscribe.'
          : `One send failed (HTTP ${e.statusCode || '?'}).`);
      }
    }
  }
  console.log(`Sent ${sent}, failed ${failed}, removed ${gone.length} expired subscription(s).`);
  await api('pushDone', { date: job.date, test: TEST, sent, gone });
  if (!sent && failed) fail('No notification could be sent.');
}

main().catch((e) => fail(e.message || String(e)));
