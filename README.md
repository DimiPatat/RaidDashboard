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

### 4. Put it on GitHub Pages
1. Create a repository, push this folder (keep `site/` and `.github/` at the top level; the branch must be called `main`).
2. **Settings → Pages → Build and deployment → Source: GitHub Actions.**
3. The workflow in `.github/workflows/pages.yml` publishes `site/` on every push. The address is `https://YOUR-USER.github.io/REPO/`.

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
| Roster | Roster (columns A, C–G), Attendance, Monday, Wednesday | class / role are the Roster tab's; last signup from the Monday / Wednesday tabs |
| Attendance | Attendance | the tab's own 30-day window |
| Groups | Monday Groups, Wednesday Groups | per boss: groups 1–4, bench, raiders without a group |
| Logs | Boss progress, WCL data | tiers and Normal / Heroic / Mythic as the tab shows them; recent reports from WCL data |

All of it comes from **one** request (`values:batchGet`). The dashboard reads again every 10 minutes while open, and with the ⟳ button.

## Good to know

- **Every page is as fresh as its tab.** The header shows when the Monday / Wednesday / Attendance tabs were last refreshed; a yellow bar appears after 26 hours.
- **Calendar:** the *Calendar* tab only changes when someone runs it (yours was last refreshed on 18/12). So the dashboard takes skipped nights from *Skip dates*, the next events from the Monday / Wednesday tabs, past nights from *Attendance*, and uses the Calendar tab for the counts of older nights. (Optional: add `buildCalendarSheet();` to your hourly trigger function to keep that tab current too.)
- **Attendance:** the sheet's Attendance tab also lists upcoming nights and counts everybody who has not signed up yet as absent. The dashboard leaves nights that have not happened yet out, so its percentages can be higher than the tab's. Set `countUpcomingNights: true` in `config.js` to get exactly the tab's numbers.
- **"Buffs covered" cell:** in the Monday / Wednesday tabs that cell shows a date (Sheets turned "7/10" into 7 October). The dashboard does not use it and counts the ✅ itself. To fix the sheet, format that cell as plain text.
- **Boss progress:** the tab says it was last refreshed on 18/12 and that older reports are still being read; the Logs page shows that note.
- **Not on the dashboard:** spec (the sheet tabs only have class and role), Discord IDs, top-performer parses.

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

## What was tested
- The page code against a **mock** of the Google Sheets API that answers with your workbook's real data in the API's format: every page, the filters, error messages (private sheet, bad key, wrong sheet id, API off, no network), a renamed tab, phone width, and a check that only `GET` requests are made and the Discord ID columns are never requested.
- The parsers against the exact values in your exported workbook (counts, roster, attendance, calendar, groups, boss progress).
- **Not tested:** the real Google Sheets API with your sheet and key. The request format follows Google's documented API, but the first run on your side is the real proof; if a message appears that is not in the table above, send it to me.

## Credits
Theme artwork: Visual in this file was generated with Microsoft Copilot.
