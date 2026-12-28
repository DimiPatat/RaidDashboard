/* Raid dashboard — read-only front end for the guild Google Sheet.
 * Reads the sheet's own tabs (js/sheet.js), turns them into what the pages show (js/model.js) and draws them (js/app/pages/*).
 * It never writes anything and calls nothing but the Google Sheets API (plus data/demo.json while in demo mode).
 */
import { CFG, M, withV, LS_OFFICER, lsSet, resolveAccess, pageAllowed, visiblePages, ROLES, state, html, S, tz, empty , relTime, untilText, nowMs, ROLE_SVG } from "./core.js?v=__BUILD__";
import { pageOverview } from "./pages/overview.js?v=__BUILD__";
import { pageCalendar } from "./pages/calendar.js?v=__BUILD__";
import { altsLabel, altRowHtml, rosterTable, pageRoster } from "./pages/roster.js?v=__BUILD__";
import { pageAttendance } from "./pages/attendance.js?v=__BUILD__";
import { pageGroups } from "./pages/groups.js?v=__BUILD__";
import { pageLogs } from "./pages/logs.js?v=__BUILD__";

// ───────────────────────── shell / rendering ─────────────────────────
const PAGE_FN = { overview: pageOverview, calendar: pageCalendar, roster: pageRoster, attendance: pageAttendance, groups: pageGroups, logs: pageLogs };

// The shell (header, menu, footer) is drawn once. After that only its parts are updated, so a refresh never throws away
// what the user is doing (typing in the search box, scroll position, focus).
function renderShell() {
  const guild = CFG.guildName || "Raid dashboard";
  const t = state.themeInfo || {};
  document.title = `${guild} · Raid dashboard`;
  document.getElementById("app").innerHTML = html`
    <header class="hero"><div class="hero-in">
      <div class="brand">${CFG.emblem ? html`<img class="logo emblem" src="${withV(CFG.emblem)}" alt="" width="64" height="64" decoding="async">` : html`<div class="logo">${guild.slice(0, 1)}</div>`}<div><h1>${guild}</h1><div class="sub">Raid dashboard</div></div></div>
      <div class="tier"><div class="tier-s">${t.season || ""}</div><div class="tier-n">${t.name || ""}</div><div class="tier-l">${t.location || ""}</div></div>
      <div class="status"><span id="status-info"></span>
        <button type="button" class="icon-btn" data-act="reload" title="Read the sheet again" aria-label="Read the sheet again">⟳</button>
      </div></div></header>
    <div class="shell">
      <nav class="side" id="nav" aria-label="Pages"></nav>
      <main id="view" tabindex="-1"><div id="banners"></div><div id="page"></div></main>
    </div>
    <footer class="foot">Read-only view of the guild Google Sheet. Theme artwork: Visual in this file was generated with Microsoft Copilot.</footer>
    <div id="toast" class="toast" role="status" aria-live="polite" hidden></div>`.s;
  setSpinning(state.loading);
  // emblem missing → the first letter of the guild name, as before (no inline handlers: the CSP forbids them)
  const em = document.querySelector(".logo.emblem");
  if (em) em.addEventListener("error", () => { const d = document.createElement("div"); d.className = "logo"; d.textContent = guild.slice(0, 1); em.replaceWith(d); });
}

function renderStatus() {
  const el = document.getElementById("status-info");
  if (!el) return;
  const s = S(), r = s.refreshed;
  const stale = r && !state.demo && s.now - r.ms > 26 * 3600 * 1000;
  el.innerHTML = html`
    ${r ? html`<span class="upd ${stale ? "stale" : ""}" title="Sheet updated: ${r.label} (Monday / Wednesday / Attendance tabs). Read by this page at ${clock(state.loadedAt)}.">Sheet updated <span data-rel="${r.ms}">${relTime(r.ms)}</span></span>` : ""}
    ${state.accessOn && state.officer ? html`<span class="upd officer" title="This browser sees every page. ?officer=off switches back to the raider view.">🔑 Officer view</span><button type="button" class="icon-btn" data-act="logout" title="Switch this browser to the raider view" aria-label="Switch this browser to the raider view">⏏</button>` : ""}`.s;
}

function renderBanners() {
  const el = document.getElementById("banners");
  if (!el) return;
  const s = S(), r = s.refreshed;
  const stale = r && !state.demo && s.now - r.ms > 26 * 3600 * 1000;
  el.innerHTML = html`
    ${state.badKey ? html`<div class="banner warn">The officer key in the address is not correct, so you see the raider view.</div>` : ""}
    ${state.demo ? html`<div class="banner demo">Demo data: an anonymised copy of the sheet (fictional names). Fill in <code>sheetId</code> and <code>apiKey</code> in <code>config.js</code> to show your own sheet.</div>` : ""}
    ${stale ? html`<div class="banner warn">The sheet was last refreshed on ${r.label}. If that is more than a day ago, check the hourly trigger of the sheet's script.</div>` : ""}
    ${s.missingTabs.length ? html`<div class="banner warn">Tab${s.missingTabs.length === 1 ? "" : "s"} not found in the sheet: <b>${s.missingTabs.join(", ")}</b>. Pages that use ${s.missingTabs.length === 1 ? "it" : "them"} stay empty. Check the tab names in <code>config.js</code>.</div>` : ""}
    ${s.warnings.length ? html`<div class="banner warn">Some data could not be read: ${s.warnings.join(" · ")}</div>` : ""}`.s;
}

function renderNav() {
  const el = document.getElementById("nav");
  if (el) el.innerHTML = html`${visiblePages().map(([id, label, ic]) => html`<a href="#/${id}" class="${state.page === id ? "on" : ""}" ${state.page === id ? html`aria-current="page"` : ""}><span>${ic}</span>${label}</a>`)}`.s;
}

// keep = true: a background refresh. Scroll position and the focused field (with its cursor) survive the redraw.
function renderPage(opts) {
  const el = document.getElementById("page");
  if (!el) return;
  const keep = !!(opts && opts.keep);
  const a = document.activeElement;
  const focus = keep && a && a.id && el.contains(a)
    ? { id: a.id, start: typeof a.selectionStart === "number" ? a.selectionStart : null, end: typeof a.selectionEnd === "number" ? a.selectionEnd : null }
    : null;
  const y = window.scrollY;
  try { el.innerHTML = PAGE_FN[state.page]().s; }
  catch (err) { console.error(err); el.innerHTML = html`<div class="panel empty">Something in this page could not be drawn (${err.message}).</div>`.s; }
  runHooks();
  if (keep) {
    if (focus) {
      const f = document.getElementById(focus.id);
      if (f) { f.focus({ preventScroll: true }); if (focus.start !== null && f.setSelectionRange) try { f.setSelectionRange(focus.start, focus.end); } catch (e) { /* not a text field */ } }
    }
    window.scrollTo(0, y);
  }
}

// draws everything that depends on the data; the first time (or after an error screen) the shell itself too
function paint(keep) {
  if (!document.getElementById("page")) renderShell();
  renderStatus(); renderBanners(); renderNav(); renderPage({ keep });
}

// ───────────────────────── add-on hooks (js/bosses.js, js/bossinfo.js) ─────────────────────────
const hooks = [];
function runHooks() { hooks.forEach(fn => { try { fn(window.RaidApp); } catch (err) { console.error(err); } }); }

// ───────────────────────── ⟳ spinner + toast ─────────────────────────
const clock = ms => (ms ? new Intl.DateTimeFormat("en-GB", { timeZone: tz(), hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ms)) : "–");
function setSpinning(on) {
  document.querySelectorAll('.icon-btn[data-act="reload"]').forEach(b => {
    b.classList.toggle("spin", on);
    b.setAttribute("aria-busy", String(on));
    b.title = on ? "Reading the sheet…" : "Read the sheet again";
  });
}
let toastTimer = null;
function toast(text, kind, ms) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.className = "toast " + (kind || "");
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, ms || 4000);
}

function renderMessage(title, text, hints) {
  document.getElementById("app").innerHTML = html`<div class="center"><div class="panel login">
    <div class="logo big">⚔</div><h1>${title}</h1><p class="muted">${text}</p>
    ${hints && hints.length ? html`<ul class="hints">${hints.map(h => html`<li>${h}</li>`)}</ul>` : ""}
    <button class="primary" type="button" data-act="reload">Try again</button></div></div>`.s;
}

// ───────────────────────── loading ─────────────────────────
function explain(err) {
  const g = err.googleMessage || "";
  if (err.code === "network") return ["Could not reach Google", "The browser could not make the request.", ["Check your internet connection.", "An ad blocker or privacy extension can block requests to sheets.googleapis.com."]];
  if (err.status === 403 && /referer|referrer/i.test(g)) return ["The API key refuses this website", g, ["In Google Cloud → Credentials → your key → Application restrictions → HTTP referrers, add this site's address, e.g. https://YOUR-USER.github.io/*"]];
  if (err.status === 403 && /not been used|disabled|SERVICE_DISABLED/i.test(g + err.googleStatus)) return ["Google Sheets API is switched off", g, ["Open Google Cloud → APIs & Services → Library → Google Sheets API → Enable (in the same project as the key)."]];
  if (err.status === 403) return ["The sheet is not readable", g || "Google refused access.", ["Share the spreadsheet: Share → General access → Anyone with the link → Viewer.", "Check that the API key may use the Google Sheets API (API restrictions)."]];
  if (err.status === 404) return ["Spreadsheet not found", g || "Google could not find that spreadsheet.", ["Check sheetId in config.js: it is the long text between /d/ and /edit in the sheet's address."]];
  if (err.status === 400 && /API key/i.test(g)) return ["The API key is not valid", g, ["Check apiKey in config.js (copy it again from Google Cloud → Credentials)."]];
  if (err.status === 429) return ["Too many requests", "Google asks to slow down.", ["Wait a minute and press Try again."]];
  return ["Could not read the sheet", g || err.message || "Unknown error.", ["Check sheetId and apiKey in config.js."]];
}

async function loadModel() {
  if (state.demo) {
    const res = await fetch(withV("data/demo.json"), { cache: "no-store" });
    if (!res.ok) throw Object.assign(new Error("The demo data file is missing."), { code: "demo" });
    const bundle = await res.json();
    state.demoNow = Date.parse(bundle.now);
    return M.build(bundle.tabs, { now: state.demoNow, tz: CFG.timezone, countUpcomingNights: CFG.countUpcomingNights });
  }
  const { tabs, missing } = await window.RaidSheet.fetchTabs(CFG);
  // `tabs` is keyed by the configured tab names, so the model needs the same names
  return M.build(tabs, { now: Date.now(), tz: CFG.timezone, missingTabs: missing, countUpcomingNights: CFG.countUpcomingNights, tabNames: CFG.tabs });
}

// manual = the ⟳ button / "Try again". The data on screen is only replaced when the new read succeeded.
async function load(manual) {
  if (state.loading) return; // one read at a time
  state.loading = true; setSpinning(true);
  try {
    const model = await loadModel();
    const hadPage = !!(state.model && document.getElementById("page"));
    state.model = model; state.loadedAt = Date.now();
    if (hadPage) paint(true); else route();
    if (manual && hadPage) toast(`Sheet read again at ${clock(state.loadedAt)}.`, "good", 2500);
  } catch (err) {
    console.error(err);
    if (state.model && document.getElementById("page")) {
      // keep showing what we have; just say that this read did not work
      const [title] = err.code === "demo" ? [err.message] : explain(err);
      toast(`Refresh failed (${title}). Showing the data read at ${clock(state.loadedAt)}.`, "bad", manual ? 8000 : 6000);
    } else {
      const [title, text, hints] = err.code === "demo" ? ["No data", err.message, []] : explain(err);
      renderMessage(title, text, hints);
    }
  } finally {
    state.loading = false; setSpinning(false);
  }
}

function route() {
  const id = (location.hash.match(/^#\/(\w+)/) || [])[1];
  const ok = PAGE_FN[id] && pageAllowed(id);
  state.page = ok ? id : visiblePages()[0][0];
  if (!ok && id) history.replaceState(null, "", location.pathname + location.search + "#/" + state.page); // hidden page → first visible page
  if (state.model) paint(false);
}

// ───────────────────────── events ─────────────────────────
const refreshRosterTable = () => { const t = document.getElementById("roster-table"); if (t) t.innerHTML = rosterTable().s; };

document.addEventListener("click", e => {
  const el = e.target.closest("[data-act]");
  if (!el) return;
  const v = el.dataset.v;
  let refocus = null;
  switch (el.dataset.act) {
    case "night": state.night = v; state.boss = 0; break;
    case "boss": state.boss = +v; break;
    case "tier": state.tier = +v; break;
    case "nfilter": state.nightFilter = v; break;
    case "rrole": state.rosterRole = v; break;
    case "rmode": state.rosterMode = v === "all" ? "all" : "mains"; break;
    case "role": {
      const [night, role] = String(v).split(":");
      if (!(night in state.openRole) || !ROLES[role]) return;
      state.openRole[night] = state.openRole[night] === role ? null : role; // click again to close
      refocus = `[data-act="role"][data-v="${v}"]`;
      break;
    }
    case "alts": { // open / close the alts of one raider (the chevron and the chips both do this); only this row changes
      const open = !state.openAlts.has(v);
      if (open) state.openAlts.add(v); else state.openAlts.delete(v);
      const tr = el.closest("tr"), r = S().roster.find(x => x.name === v);
      if (!tr || !r) { refreshRosterTable(); return; }
      const next = tr.nextElementSibling, has = !!(next && next.classList.contains("altrow"));
      if (open && !has) tr.insertAdjacentHTML("afterend", altRowHtml(r, tr.children.length).s);
      if (!open && has) next.remove();
      tr.classList.toggle("open", open);
      tr.querySelectorAll('[data-act="alts"]').forEach(b => {
        b.setAttribute("aria-expanded", String(open));
        b.setAttribute("aria-label", altsLabel(open, r.alts.length, r.name));
        if (b.classList.contains("chev")) b.classList.toggle("open", open);
      });
      return;
    }
    case "sort": state.rosterSort = { key: v, dir: state.rosterSort.key === v ? -state.rosterSort.dir : 1 }; break;
    case "logout": lsSet(LS_OFFICER, null); state.officer = false; state.badKey = false; route(); return;
    case "reload": load(true); return;
    default: return;
  }
  renderPage();
  if (refocus) { // the page was redrawn: give the keyboard focus back to the control that was used
    const b = document.querySelector(refocus);
    if (b) b.focus({ preventScroll: true });
  }
});
document.addEventListener("input", e => {
  if (e.target.id !== "roster-search") return;
  state.rosterSearch = e.target.value;
  refreshRosterTable();
});
document.addEventListener("change", e => {
  if (e.target.id === "curve-sel") { state.curve = e.target.value; renderPage({ keep: true }); return; }
  if (e.target.id !== "roster-only-alts") return;
  state.rosterOnlyAlts = !!e.target.checked;
  refreshRosterTable();
});
window.addEventListener("hashchange", async () => {
  if (/[?&]officer=/.test(location.hash)) await resolveAccess(); // key typed behind the hash of an open page
  route(); window.scrollTo(0, 0);
});

// ───────────────────────── API for the add-ons ─────────────────────────
// js/bosses.js and js/bossinfo.js use the data this page already read (no requests of their own) and are called after
// every redraw of the page.
window.RaidApp = {
  get model() { return state.model; },
  get demo() { return state.demo; },
  get page() { return state.page; },
  get night() { return state.night; },
  get bossIndex() { return state.boss; },
  config: CFG,
  roleIcon: role => ROLE_SVG[role] || "", // SVG markup (fixed, nothing from the sheet)
  onRender(fn) {
    if (typeof fn !== "function") return;
    hooks.push(fn);
    if (state.model && document.getElementById("page")) { try { fn(window.RaidApp); } catch (err) { console.error(err); } }
  },
};

// ───────────────────────── live texts: countdown + "… min ago" ─────────────────────────
// Only these texts change (no redraw), except when a countdown reaches zero: then the page is drawn again.
function tick() {
  if (!state.model || document.hidden) return;
  document.querySelectorAll("[data-rel]").forEach(el => { el.textContent = relTime(+el.dataset.rel); });
  let due = false;
  document.querySelectorAll("[data-until]").forEach(el => {
    const left = +el.dataset.until - nowMs();
    if (left <= 0) due = true; else el.textContent = (el.dataset.prefix || "") + untilText(left);
  });
  if (due) renderPage({ keep: true });
}

// ───────────────────────── header collapses while scrolling ─────────────────────────
// Hysteresis (collapse below 90 px, expand above 20 px) so the shrinking header cannot make it flip back and forth.
let compact = false, ticking = false;
window.addEventListener("scroll", () => {
  if (ticking) return;
  ticking = true;
  requestAnimationFrame(() => {
    ticking = false;
    const y = window.scrollY;
    if (!compact && y > 90) { compact = true; document.body.classList.add("hero-compact"); }
    else if (compact && y < 20) { compact = false; document.body.classList.remove("hero-compact"); }
  });
}, { passive: true });

// ───────────────────────── start ─────────────────────────
async function start() {
  // the theme stylesheet itself is already loaded before the first paint by js/boot.js
  try {
    const r = await fetch(withV(`themes/${encodeURIComponent(CFG.theme)}/theme.json`));
    if (r.ok) state.themeInfo = await r.json();
  } catch (e) { /* theme.json is optional */ }
  await resolveAccess();
  await load();
  setInterval(tick, 30000);
  if (CFG.refreshMinutes > 0) {
    setInterval(() => { if (!document.hidden && state.model) load(false); }, CFG.refreshMinutes * 60000);
  }
}
start();
