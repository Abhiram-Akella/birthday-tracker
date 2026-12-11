# Birthday tracker

A Google Sheet holds your friends' birthdays. A read-only web page on GitHub Pages shows them. The sheet is the single source of truth, so you edit dates there. The page can send you a browser notification at 8 am on someone's birthday. A WhatsApp reminder through the Meta Cloud API is available as an optional extra.

```
Google Sheet <--> Apps Script (JSON API) <--> GitHub Pages page
                       ^
                       +-- GitHub Actions job --> browser notification to you
```

No server and no LLM. The notification text is hardcoded in `apps-script/Code.gs`; the only variables are the names and details from the sheet.

## Setup (about 20 minutes)

### 1. The sheet and the backend

1. Create a new Google Sheet. Open **Extensions > Apps Script**.
2. Replace the contents of `Code.gs` with `apps-script/Code.gs` from this repo.
3. Open **Project Settings**, tick **Show "appsscript.json" manifest file**, and paste in `apps-script/appsscript.json` (it sets the time zone to Asia/Kolkata).
4. In **Project Settings > Script properties**, add `APP_KEY` with a long passphrase of your own (20+ characters). The web page asks for it once per browser.
5. Reload the sheet. A **Birthdays** menu appears. Choose **Birthdays > Set up tabs** and approve the permissions. This creates the `Birthdays`, `Subscriptions` and `Recipients` tabs. `Recipients` is only used for the optional WhatsApp reminder.
6. **Deploy > New deployment > Web app.** Execute as **Me**, access **Anyone**. Copy the web app URL.

### 2. The page

1. Put the URL in `web/config.js` as `apiUrl`.
2. Push this repo to GitHub, then **Settings > Pages > Source: GitHub Actions**. The workflow in `.github/workflows/pages.yml` runs the tests and publishes `web/`.
3. Open the Pages URL and enter your passphrase.

Demo mode shows sample birthdays and never contacts your sheet. It turns on when `apiUrl` is empty, so you can preview the page by opening `web/index.html`. On a live site, add `?demo=1` to the address (for example `https://abhiram-akella.github.io/birthday-tracker/?demo=1`) to see the demo without a passphrase; the passphrase screen also has a **Try the demo** button. Browser notifications are switched off in the demo, and **Exit demo** returns to your sheet.

### 3. Browser notifications at 8 am

The page has a **Get 8 am reminders** button. It saves that browser's push subscription in a `Subscriptions` tab. Every morning `.github/workflows/notify.yml` asks Apps Script whether anyone has a birthday today and, if so, sends a notification such as "🎂 Meera's birthday today: College friend · turns 35".

1. Update `Code.gs` in Apps Script, then **Deploy > Manage deployments > Edit (pencil) > Version: New version > Deploy**, so the web app URL stays the same.
2. A repository admin adds two secrets under **Settings > Secrets and variables > Actions**:
   - `APP_KEY`: the same passphrase as the `APP_KEY` script property.
   - `VAPID_PRIVATE_KEY`: the private half of the key pair whose public half is `vapidPublicKey` in `web/config.js`. To make a new pair, run `npx web-push generate-vapid-keys` (or the browser-console snippet below), then put the public key in `config.js` and the private key in the secret. After a change, each browser switches to the new key automatically the next time it opens the page; until then it gets no notifications.

   ```js
   // Paste into the browser's DevTools console (F12 > Console)
   (async () => {
     const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
     const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
     console.log('Public key: ' + b64(await crypto.subtle.exportKey('raw', k.publicKey)));
     console.log('Private key: ' + (await crypto.subtle.exportKey('jwk', k.privateKey)).d);
   })();
   ```
3. Open the page in each browser that should be notified and click **Get 8 am reminders**.
4. Check it works: **Actions > Birthday notifications > Run workflow**, tick **Send a test notification**.

When it runs: GitHub starts scheduled jobs a little late at times, so the job starts at 07:50 IST and waits until 08:00. An 08:30 run is a backup; it sends nothing if the first one worked. For an extra backup, add the script properties `GH_TOKEN` (a fine-grained token for this repository with **Actions: read and write**) and `GH_REPO` (`Abhiram-Akella/birthday-tracker`); the daily Apps Script trigger then also starts the job. The automatic runs send at most once a day. Running the workflow by hand (**Run workflow**) always sends, as many times as you like.

Where it works with the browser closed:

- **Android:** yes.
- **Windows and Mac:** yes while Chrome is still running in the background (the default after closing its windows on Windows; on a Mac, until you quit Chrome). Otherwise it appears the next time Chrome opens, as long as that is the same day.
- **iPhone/iPad:** only after adding the page to the Home Screen and turning reminders on from there.

The repository is public, so the job logs only counts, never names or subscriptions.

### 4. WhatsApp reminders (optional)

Off by default. It uses the Meta WhatsApp Cloud API, which needs a Meta business account and an approved message template, and charges per delivered message. Add these script properties to turn it on:

| Property | Value |
|---|---|
| `WA_PROVIDER` | `meta` |
| `META_TOKEN` | Your access token |
| `META_PHONE_ID` | The sending phone number ID |
| `META_TEMPLATE_TODAY` | Name of an approved template whose body is `Birthday reminder: today is the birthday of {{1}}. Don't forget to wish them!` |
| `META_TEMPLATE_ADVANCE` | Only if you turn on advance reminders. Body: `Heads-up: an upcoming birthday: {{1}}.` |
| `META_LANG` | Template language code, default `en` |

Then fill in the **Recipients** tab: `Label | Number | Active`. Numbers include the country code, for example `919876543210`. Set `Active` to `Y` for each number that should get reminders.

From the sheet menu:

1. **Birthdays > Send a test WhatsApp message** to check delivery.
2. **Birthdays > Install daily trigger**. It runs at 08:00 and again at 12:00 IST. The second run only sends if the first one failed, because each birthday row is stamped with the date it was sent. This trigger also starts the backup notification job described in step 3.

Settings at the top of `Code.gs`: `REMINDER_HOUR`, `RETRY_HOUR`, and `ADVANCE_DAYS` (set to `1` for a "tomorrow" heads-up as well).

## Behaviour worth knowing

- Several birthdays on one day become one notification, with the names joined: "A, B and C".
- 29 February birthdays are celebrated on 28 February in non-leap years.
- If sending fails, the script emails you the reason.
- The page is read-only. Edit the `Birthdays` tab and the page shows the change on its next load. Rows with an impossible date (for example 30 February) are skipped.
- Year is optional. With it, the page shows the age they are turning.

## Security notes

- The web app URL is not secret, so the passphrase is what protects your data. Every request needs it. The only writes are saving or removing a browser's push subscription; birthdays can only be edited in the sheet. After 20 wrong attempts the API pauses for 10 minutes.
- The passphrase is stored in your browser's local storage on that device.
- Phone numbers stay in the sheet and are never sent to the page.
- Name, relationship and notes columns are plain text, so a value like `=HYPERLINK(...)` is never run as a formula.
- The page sets `noindex`, but a public GitHub Pages site is still reachable by anyone with the link. It shows nothing without the passphrase.

## Tests

```
node --test "test/*.test.js"
```

Covers the date logic (leap years, year boundary) and the Apps Script helpers (matching, name joining, number handling).

## Layout

```
apps-script/    Code.gs, appsscript.json   (pasted into the sheet's Apps Script project)
web/            index.html, styles.css, app.js, dates.js, config.js, sw.js   (GitHub Pages)
scripts/        send-push.mjs   (run by the notification workflow)
sheet-template/ header rows for the sheet's tabs, if you prefer to create them by hand
test/           node tests
.github/        Pages deploy and notification workflows
```
