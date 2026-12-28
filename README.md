# Raid dashboard (reads the Google Sheet, nothing else)

A GitHub Pages dashboard that **only reads your raid spreadsheet**. No Apps Script, no snapshot, no passphrase, no Raid-Helper or Warcraft Logs calls of its own: it shows what the sheet's own tabs already contain. Everything you configure (roster, skip dates / breaks, bosses, group lineups) stays in the sheet.

```
Google Sheet (your existing tabs)  ──►  Google Sheets API (read only, 1 request)  ──►  dashboard on GitHub Pages
```

## What you need to know first (privacy)

A website on GitHub Pages cannot sign in to Google, so the spreadsheet has to be readable by anyone who has its link:

- **Share → General access → Anyone with the link → Viewer.** The `sheetId` is in `config.js` in your (public) repository, so treat the *whole* spreadsheet as public: it also contains the Discord IDs on the Roster tab (column B) and on the Groups tabs (column J), join dates and the "Trial" flags.
- The dashboard itself never asks for the Discord ID columns and never shows them, and it only ever sends `GET` requests. That does not change who can open the sheet directly.
- If that is not acceptable, use a separate "dashboard copy" spreadsheet that only contains the needed tabs without the ID columns (for example filled with `IMPORTRANGE`), share only that one and put its id in `config.js`. The dashboard works with any spreadsheet that has the same tab layout.

## Setup

### 1. Share the sheet
Google Sheet → **Share** → *General access* → **Anyone with the link** → role **Viewer**.
Also check **File → Settings → Time zone** (it should be the zone you put in `config.js`, default `Europe/Brussels`).

### 2. Create an API key (once, about 10 minutes)
1. Open <https://console.cloud.google.com/>, create a project (or reuse one).
2. **APIs & Services → Library → Google Sheets API → Enable.**
3. **APIs & Services → Credentials → Create credentials → API key.** Copy it.
4. Edit that key and restrict it (strongly recommended, the key is visible in the website's code):
   - *Application restrictions* → **Websites** → add `https://YOUR-USER.github.io/*`
   - *API restrictions* → **Restrict key** → **Google Sheets API**
   Restrictions can take a few minutes to become active.

(Button names in Google's console change now and then; the idea is: enable the Sheets API, make a key, limit it to your website and to the Sheets API.)

### 3. Fill in `site/config.js`
```js
sheetId: "1AbC…",     // the text between /d/ and /edit in the sheet's address
apiKey:  "AIza…",     // the key from step 2
```
Leave everything else unless you renamed a tab (then change the matching name under `tabs`). The key and the sheet id are not secrets you can hide; that is why step 2.4 matters.

**Check that the key restrictions really work** (PowerShell, fill in your own id and key):
```powershell
$id = "YOUR-SHEET-ID"; $key = "YOUR-API-KEY"
# 1. without your website as referrer → must FAIL with 403 "Requests from referer <empty> are blocked"
try { Invoke-RestMethod "https://sheets.googleapis.com/v4/spreadsheets/$id`?key=$key&fields=properties.title" } catch { $_.ErrorDetails.Message }
# 2. another Google API with your website as referrer → must FAIL with 403 (API_KEY_SERVICE_BLOCKED / "blocked")
try { Invoke-RestMethod "https://www.googleapis.com/drive/v3/files?key=$key" -Headers @{ Referer = "https://YOUR-USER.github.io/" } } catch { $_.ErrorDetails.Message }
```
If test 1 returns the title of your sheet, the website restriction is not active; if test 2 does not say "blocked", the API restriction is not active.
A referrer can be faked by anyone outside a browser, so these restrictions stop other websites from using your key, not people from reading the sheet: the sheet itself stays public (see the privacy part above).

### 4. Put it on GitHub Pages
1. Create a repository, push this folder (keep `site/` and `.github/` at the top level; the branch must be called `main`).
2. **Settings → Pages → Build and deployment → Source: GitHub Actions.**
3. The workflow in `.github/workflows/pages.yml` publishes `site/` on every push. The address is `https://YOUR-USER.github.io/REPO/`.

The workflow also writes the commit into `index.html` (every file link ends in `?v=<commit>`), so after a deploy browsers fetch all new files together instead of mixing new and cached ones.

Until `sheetId` and `apiKey` are filled in, the site shows **demo data** (an anonymised copy of your sheet, fictional names) so you can see the result first.

### 5. Switch off what you no longer need (the earlier Apps Script version)
Not required for the dashboard, but the old web app still publishes your data:
1. Apps Script → delete the `DashboardSnapshot` file and the `updateDashboardSnapshot();` lines in `checkMissingSignups()` / `refreshMondayWednesday()`.
2. **Deploy → Manage deployments** → archive the web app deployment.
3. **Project Settings → Script properties** → delete `DASHBOARD_TOKEN` (and `WCL_CLIENT_ID` / `WCL_CLIENT_SECRET` if you only added them for that).
4. **View → Hidden sheets → Snapshot** → delete that tab (a full copy of the data).

## What each page reads

| Page | Tabs | Notes |
|---|---|---|
| Overview | Monday, Wednesday, Skip dates, Attendance | signups, missing raiders, role counts, buffs (the ✅/❌ list of the tab) |
| Calendar | Skip dates, Monday, Wednesday, Attendance, Calendar | 7 weeks; skipped nights from **Skip dates**, events and counts from the other tabs |
| Roster | Roster (columns A, C–G), **Alts** (optional), Attendance, Monday, Wednesday | class / role are the Roster tab's; last signup from the Monday / Wednesday tabs; alts, alt class distribution and alt raid buffs from the Alts tab |
| Attendance | Attendance | the tab's own 30-day window |
| Groups | Monday Groups, Wednesday Groups, **Boss info** (optional), Boss progress | per boss: groups 1–4, bench, raiders without a group; boss portraits on the boss buttons; boss info card (progress, healer CD plan for the selected night, guide / video, tips per role, mechanics) |
| Logs | Boss progress, WCL data | tiers and Normal / Heroic / Mythic as the tab shows them; recent reports from WCL data |

All of it comes from **one** request (`values:batchGet`), the boss portraits and the boss info card included: they use the data the dashboard already read. The dashboard reads again every 10 minutes while open, and with the ⟳ button.

- If an optional tab (Alts, Boss info) does not exist, the first read takes a few extra requests (Google refuses the whole batch); the following reads leave that tab out. After adding such a tab, reload the page.
- ⟳ spins while the sheet is read. The data on screen is only replaced when the new read worked; if it fails, a message at the bottom right says so and the dashboard keeps showing the last data (with the time it was read). The automatic refresh only redraws the page itself, so typing in the search box, the scroll position and open rows are not disturbed.

## Optional tabs

### Alts
Row 1 = headers, found by name: `Raider | Character | Realm | Class | Spec | Role | Note`. **Raider** must be the name in column A of the Roster tab (a yellow bar lists alts whose raider is not found). **Realm** is used for that alt's Raider.IO link.

### Boss info
Row 1 = headers, found by name, any order; empty cells are simply not shown:
`Boss | Guide | Video | CD plan Mon | CD plan Wed | CD plan | Tanks | Healers | DPS | Mechanics | Notes`
- **Boss:** preferably the name as in the Boss progress tab. Names are matched loosely (capitals, accents, a leading "The", a short name for the long one, small typos).
- **Guide / Video / CD plan …:** full `https://` links (anything else is ignored). *CD plan Mon* / *CD plan Wed* win over *CD plan* for that raid night; the green **Healer CD plan** button on the Groups page opens the one for the selected night.
- **Tanks / Healers / DPS / Notes:** one tip per line (Alt+Enter in the cell). **Mechanics:** comma separated.

### Boss portraits
`site/img/bosses/`. Which picture a boss gets (`js/bossart.js`): `bossImages` in `config.js` (`{ "Boss name": "img/bosses/file.jpg" }`) → the built-in list of The Venomous Abyss bosses (all ten, Nymrissa and Kith'ix included). Only those files are requested; any other boss gets its first letter in a round badge, so there are no failed (404) requests. For a new tier: add the pictures and list them in `bossImages`.

## Officer view / raider view
Raiders only see the pages in `access.raiderPages` (default Overview, Calendar, Groups, Logs); officers see everything.
1. Choose a key (letters, digits and `-` only) and make its SHA-256 hash:
   ```powershell
   $k = "your-officer-key"
   -join ([Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($k)) | % { $_.ToString("x2") })
   ```
2. Put the **hash** in `access.officerKeyHash` in `config.js` and push. Empty = everybody sees every page.
3. Officers open the site once with the **key**: `https://YOUR-USER.github.io/REPO/?officer=your-officer-key#/groups`. The browser remembers it and the key is removed from the address bar. ⏏ in the header (or `?officer=off`) switches that browser back to the raider view.

This hides pages; it does not protect data. The dashboard still reads the whole (public) sheet, so anyone who opens the sheet or the browser's developer tools can see everything. Browsers that clear site data on close forget the key: bookmark the officer link.

## Good to know

- **Every page is as fresh as its tab.** The header shows when the Monday / Wednesday / Attendance tabs were last refreshed; a yellow bar appears after 26 hours.
- **Calendar:** the *Calendar* tab only changes when someone runs it (yours was last refreshed on 18/12). So the dashboard takes skipped nights from *Skip dates*, the next events from the Monday / Wednesday tabs, past nights from *Attendance*, and uses the Calendar tab for the counts of older nights. (Optional: add `buildCalendarSheet();` to your hourly trigger function to keep that tab current too.)
- **Attendance:** the sheet's Attendance tab also lists upcoming nights and counts everybody who has not signed up yet as absent. The dashboard leaves nights that have not happened yet out, so its percentages can be higher than the tab's. Set `countUpcomingNights: true` in `config.js` to get exactly the tab's numbers.
- **"Buffs covered" cell:** in the Monday / Wednesday tabs that cell shows a date (Sheets turned "7/10" into 7 October). The dashboard does not use it and counts the ✅ itself. To fix the sheet, format that cell as plain text.
- **Boss progress:** the tab says it was last refreshed on 18/12 and that older reports are still being read; the Logs page shows that note.
- **Not on the dashboard:** spec of main characters (the Roster tab only has class and role; alts have a Spec column), Discord IDs, top-performer parses.

## Settings in config.js (besides the sheet)

| Setting | What it does |
|---|---|
| `raidTimes` | `{ monday: "20:00-23:00", wednesday: "20:00-23:00" }` in the sheet's time zone. Drives the **Next raid in 2d 4h** countdown on the Overview (during the raid: *Raid in progress · ends in …*). **The values in the file are an example — set your real times.** Without a time for a night, the Overview shows "in N days". |
| `emblem` | Guild emblem in the header and the browser tab (`img/emblem.webp`). Empty = first letter of `guildName`. |
| `theme` | Theme folder; loaded before the first paint by `js/boot.js`, so a tier change shows no flash of the old theme. |
| `access` | Officer view / raider view (see above). |
| `bossImages` | Extra boss portraits (see Boss portraits). |

## What's on the pages (additions)
- **Overview:** the next-raid countdown (skipped nights are left out; the text updates every 30 seconds).
- **Logs:** **progression curve** per boss and difficulty from the WCL data tab: the best pull of every raid night (boss health left), up to and including the first kill, with the pulls per night as bars. Defaults to the Mythic boss you are working on; pick another in the list.
- **Attendance:** per raider a **streak** (▲ attended / ▼ missed the last N nights) and a **trend** sparkline (attendance over the last 3 nights, night by night); a **Trials** panel (join date and attendance since joining, from the Roster tab's Trial / JoinDate columns); and, **in the officer view only**, an **At risk · below 60%** list (needs 3+ raid nights in the window).
- **Header:** emblem; *Sheet updated 12 min ago* (hover for the exact time); the header shrinks to one line when you scroll down.
- While the first read runs you see a skeleton of the page instead of an empty screen.

## Security header
`index.html` has a Content-Security-Policy: scripts, styles, images and data only from this site, plus `https://sheets.googleapis.com` for the sheet. If you ever set `apiBase` in `config.js`, add that address to `connect-src` in `index.html`. External links (Raider.IO, Warcraft Logs, CD plans) still open normally.

## Code layout
```
site/index.html          page + CSP + skeleton
site/config.js           settings (the only file you normally edit)
site/js/boot.js          theme stylesheet before the first paint
site/js/model.js         turns the sheet's tabs into data (no drawing)
site/js/sheet.js         the one read of the sheet (Google Sheets API, GET only)
site/js/bossart.js       boss portraits
site/js/app/core.js      config, state, templating, helpers, shared UI      ┐
site/js/app/pages/*.js   one module per page (overview, calendar, roster,   │ ES modules, no build step
                         attendance, groups, logs)                          │
site/js/app/main.js      shell, loading, events, refresh, add-on hooks      ┘
site/js/bosses.js        add-on: portraits on the boss buttons
site/js/bossinfo.js      add-on: boss info card
```
The modules need the site to be served over http(s) (GitHub Pages, or `python -m http.server` in `site/` for a local test); opening `index.html` as a file does not work.

## Changing the raid theme
Copy `site/themes/venomous-abyss/` to a new folder, replace `header.jpg` and `background.jpg`, adjust the colours in `theme.css` and the names in `theme.json`, and set `theme` in `config.js`.

## Troubleshooting

| What you see | Cause / fix |
|---|---|
| "The sheet is not readable" | The sheet is not shared as *Anyone with the link → Viewer*, or the key may not use the Sheets API |
| "The API key refuses this website" | The key's website restriction does not match the address of your Pages site |
| "Google Sheets API is switched off" | Enable the Google Sheets API in the same Google Cloud project as the key |
| "The API key is not valid" | Typo in `apiKey` |
| "Spreadsheet not found" | Wrong `sheetId` |
| Yellow bar "Tab(s) not found" | A tab was renamed; change its name under `tabs` in `config.js` |
| Yellow Demo bar | `sheetId` or `apiKey` is empty on the deployed site (push after editing, wait for the workflow, Ctrl+F5) |
| Groups page empty | No boss names on the Bosses tab / Groups tabs not built yet |
| Times off by an hour | `timezone` in `config.js` is not the spreadsheet's time zone |
| "Refresh failed … Showing the data read at …" (bottom right) | That read did not work (network, Google busy); the page keeps the last data. Press ⟳ again later |
| Boss info card: "No "Boss info" tab found" | Add the tab (name as `tabs.bossInfo` in `config.js`) and reload the page |
| Boss info card: "No row for this boss" | The Boss column has no name close enough to the boss name of the Groups tab |
| Yellow bar "The officer key in the address is not correct" | The address has to contain the key, not the hash; check capitals and typos |
| Officers have to use the key link every time | The browser clears site data on close (company policy, InPrivate): bookmark the officer link |
| Changes not visible after a push | Wait for the GitHub Actions run to finish, then Ctrl+F5 |

## What was tested
- The page code against a **mock** of the Google Sheets API that answers with your workbook's real data in the API's format: every page, the filters, error messages (private sheet, bad key, wrong sheet id, API off, no network), a renamed tab, phone width, and a check that only `GET` requests are made and the Discord ID columns are never requested.
- The parsers against the exact values in your exported workbook (counts, roster, attendance, calendar, groups, boss progress).
- Against the mock and in demo mode, with the Content-Security-Policy active: the countdown, relative time, SVG role icons, emblem, collapsing header, progression curve (boss list, kill mark), sparklines, streaks, trials, at-risk list, no failed requests and no CSP violations.
- Against the mock as well: one request per read including Alts and Boss info; the boss info card (tips, mechanics, progress, CD plan per night, loose name matching); a missing Boss info tab (fallback once, one request on the next reads, no yellow bar); a failing ⟳ (dashboard stays, message shown); the automatic refresh while typing in the roster search (focus and cursor kept); officer / raider view; the `?v=` cache busting; demo mode.
- **Not tested:** the real Google Sheets API with your sheet and key. The request format follows Google's documented API, but the first run on your side is the real proof; if a message appears that is not in the table above, send it to me.

## Credits
Theme artwork: Visual in this file was generated with Microsoft Copilot.
