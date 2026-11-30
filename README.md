# Birthday tracker

A Google Sheet holds your friends' birthdays. A read-only web page on GitHub Pages shows them. The sheet is the single source of truth, so you edit dates there. A daily Apps Script job sends **you** a WhatsApp message when it is someone's birthday, and the page can also give you a browser notification at 8 am.

```
Google Sheet <--> Apps Script (JSON API + daily trigger) <--> GitHub Pages page
                                  |
                                  +--> WhatsApp message to you
```

No server and no LLM. The message text is hardcoded in `apps-script/Code.gs`; the only variable is the name from the sheet.

## Setup (about 20 minutes)

### 1. The sheet and the backend

1. Create a new Google Sheet. Open **Extensions > Apps Script**.
2. Replace the contents of `Code.gs` with `apps-script/Code.gs` from this repo.
3. Open **Project Settings**, tick **Show "appsscript.json" manifest file**, and paste in `apps-script/appsscript.json` (it sets the time zone to Asia/Kolkata).
4. In **Project Settings > Script properties**, add `APP_KEY` with a long passphrase of your own (20+ characters). The web page asks for it once per browser.
5. Reload the sheet. A **Birthdays** menu appears. Choose **Birthdays > Set up tabs** and approve the permissions. This creates the `Birthdays` and `Recipients` tabs.
6. **Deploy > New deployment > Web app.** Execute as **Me**, access **Anyone**. Copy the web app URL.

### 2. The page

1. Put the URL in `web/config.js` as `apiUrl`.
2. Push this repo to GitHub, then **Settings > Pages > Source: GitHub Actions**. The workflow in `.github/workflows/pages.yml` runs the tests and publishes `web/`.
3. Open the Pages URL and enter your passphrase.

Without `apiUrl` the page runs in demo mode with sample data, so you can preview it first. Open `web/index.html` directly.

### 3. WhatsApp reminders

Fill in the **Recipients** tab: `Label | Number | Active | CallMeBotApiKey`. Numbers include the country code, for example `919876543210`. Set `Active` to `Y` for each number that should get reminders.

**Option A: CallMeBot (quickest, free, unofficial).** Each recipient number must activate it once:

1. Add the CallMeBot WhatsApp contact and send it the activation message described at <https://www.callmebot.com/blog/free-api-whatsapp-messages/>.
2. It replies with an API key. Put that in the `CallMeBotApiKey` column.
3. `WA_PROVIDER` defaults to `callmebot`, so nothing else is needed.

**Option B: Meta WhatsApp Cloud API (official).** Add these script properties:

| Property | Value |
|---|---|
| `WA_PROVIDER` | `meta` |
| `META_TOKEN` | Your access token |
| `META_PHONE_ID` | The sending phone number ID |
| `META_TEMPLATE_TODAY` | Name of an approved template whose body is `Birthday reminder: today is the birthday of {{1}}. Don't forget to wish them!` |
| `META_TEMPLATE_ADVANCE` | Only if you turn on advance reminders. Body: `Heads-up: an upcoming birthday: {{1}}.` |
| `META_LANG` | Template language code, default `en` |

Then, from the sheet menu:

1. **Birthdays > Send a test message** to check delivery.
2. **Birthdays > Install daily trigger**. It runs at 08:00 and again at 12:00 IST. The second run only sends if the first one failed, because each birthday row is stamped with the date it was sent.

Settings at the top of `Code.gs`: `REMINDER_HOUR`, `RETRY_HOUR`, and `ADVANCE_DAYS` (set to `1` for a "tomorrow" heads-up as well).

### 4. Browser notifications at 8 am (optional)

The page has a **Get 8 am reminders** button. It saves that browser's push subscription in a `Subscriptions` tab. Every morning `.github/workflows/notify.yml` asks Apps Script whether anyone has a birthday today and, if so, sends a notification such as "🎂 Meera's birthday today: College friend · turns 35".

1. Update `Code.gs` in Apps Script, then **Deploy > Manage deployments > Edit (pencil) > Version: New version > Deploy**, so the web app URL stays the same.
2. A repository admin adds two secrets under **Settings > Secrets and variables > Actions**:
   - `APP_KEY`: the same passphrase as the `APP_KEY` script property.
   - `VAPID_PRIVATE_KEY`: the private half of the key pair whose public half is `vapidPublicKey` in `web/config.js`. To make a new pair, run `npx web-push generate-vapid-keys`, then put the public key in `config.js` and the private key in the secret. Changing the pair means everyone has to turn reminders on again.
3. Open the page in each browser that should be notified and click **Get 8 am reminders**.
4. Check it works: **Actions > Birthday notifications > Run workflow**, tick **Send a test notification**.

When it runs: GitHub starts scheduled jobs a little late at times, so the job starts at 07:50 IST and waits until 08:00. An 08:30 run is a backup; it sends nothing if the first one worked. For an extra backup, add the script properties `GH_TOKEN` (a fine-grained token for this repository with **Actions: read and write**) and `GH_REPO` (`Abhiram-Akella/birthday-tracker`); the daily Apps Script trigger then also starts the job. The automatic runs send at most once a day. Running the workflow by hand (**Run workflow**) always sends, as many times as you like.

Where it works with the browser closed:

- **Android:** yes.
- **Windows and Mac:** yes while Chrome is still running in the background (the default after closing its windows on Windows; on a Mac, until you quit Chrome). Otherwise it appears the next time Chrome opens, as long as that is the same day.
- **iPhone/iPad:** only after adding the page to the Home Screen and turning reminders on from there.

The repository is public, so the job logs only counts, never names or subscriptions.

## Behaviour worth knowing

- Several birthdays on one day become one message: "today is the birthday of A, B and C".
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

Covers the date logic (leap years, year boundary), the Apps Script helpers (validation, message text, matching) and number handling.

## Layout

```
apps-script/   Code.gs, appsscript.json   (pasted into the sheet's Apps Script project)
web/           index.html, styles.css, app.js, dates.js, config.js   (GitHub Pages)
sheet-template/ header rows for the two tabs, if you prefer to create them by hand
test/          node tests
.github/       Pages deploy workflow
```
