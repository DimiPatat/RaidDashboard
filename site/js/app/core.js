/* Shared part of the dashboard: config, state, safe HTML templating, time / data helpers, shared UI pieces.
 * Read only: nothing in the dashboard writes to the sheet. */

// ───────────────────────── config ─────────────────────────
export const DEFAULT_TABS = {
  monday: "Monday", wednesday: "Wednesday", attendance: "Attendance", calendar: "Calendar", skip: "Skip dates",
  mondayGroups: "Monday Groups", wednesdayGroups: "Wednesday Groups", bossProgress: "Boss progress", wcl: "WCL data", roster: "Roster", alts: "Alts", bossInfo: "Boss info",
};
export const C = window.DASHBOARD_CONFIG || {};
export const CFG = Object.assign(
  { sheetId: "", apiKey: "", apiBase: "", theme: "venomous-abyss", refreshMinutes: 10, guildName: "", timezone: "Europe/Brussels", countUpcomingNights: false, demo: false },
  C, {
    tabs: Object.assign({}, DEFAULT_TABS, C.tabs || {}),
    // Raider.IO links: region + realm of the characters (same values as WCL_REGION / WCL_SERVER_SLUG in the sheet's script).
    // `characters` = list of "Name-Realm" (the exact in-game name with accents, the realm in CamelCase or as slug). A roster character found in
    // this list (accents and capitals ignored) is linked with its exact name and its own realm; anything else uses `realm`.
    // `aliases` = roster spelling → name in the list, for names that are spelled differently in the Roster tab.
    // `realms` = optional exceptions per character name, e.g. { "Awaki": "tarren-mill" } (wins over the list)
    // For alts, the Realm column of the Alts tab wins over all of this.
    raiderIo: Object.assign({ region: "eu", realm: "silvermoon", realms: {}, characters: [], aliases: {} }, C.raiderIo || {}),
  }
);
export const M = window.RaidModel;
export const params = new URLSearchParams(location.search);
export const DEMO = CFG.demo || params.has("demo") || !CFG.sheetId || !CFG.apiKey;
// Build stamp written into index.html by the deploy workflow (cache busting); "" when the site runs without that step.
export const BUILD = (() => { const m = document.querySelector('meta[name="build"]'); const v = m ? m.content : ""; return /^[\w.-]+$/.test(v) && !/^__/.test(v) ? v : ""; })(); // "__…__" = not stamped by the deploy workflow
export const withV = path => (BUILD ? `${path}?v=${BUILD}` : path);

// ───────────────────────── access: officer view / raider view ─────────────────────────
// Officers open the site once with ?officer=KEY (or #/page?officer=KEY). The key is checked against the SHA-256 hash in
// config.js (the key itself is never in the code), remembered in this browser and removed from the address bar.
// ?officer=off switches this browser back to the raider view. No officerKeyHash in config.js = everyone sees everything.
// NOTE: this only hides pages. The data still comes from the same public sheet (see README).
export const ACCESS = Object.assign({ officerKeyHash: "", raiderPages: ["overview", "calendar", "groups", "logs"] }, C.access || {});
export const LS_OFFICER = "raidDashboard.officerKey";
export const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
export const lsSet = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* storage blocked / private mode */ } };
export async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, "0")).join("");
}
// reads ?officer=… from the query or from behind the hash, then removes it from the address bar (no key in shared links)
export function takeKeyFromAddress() {
  const h = location.hash, cut = h.indexOf("?");
  const hp = new URLSearchParams(cut >= 0 ? h.slice(cut + 1) : "");
  const key = params.has("officer") ? params.get("officer") : hp.has("officer") ? hp.get("officer") : null;
  if (key === null) return null;
  params.delete("officer"); hp.delete("officer");
  const q = params.toString(), hq = hp.toString();
  history.replaceState(null, "", location.pathname + (q ? "?" + q : "") + (cut >= 0 ? h.slice(0, cut) : h) + (hq ? "?" + hq : ""));
  return key.trim();
}
export async function resolveAccess() {
  const want = String(ACCESS.officerKeyHash || "").trim().toLowerCase();
  state.accessOn = !!want; state.badKey = false;
  if (!want) { state.officer = true; return; }
  const fromUrl = takeKeyFromAddress();
  if (fromUrl !== null && /^(off|logout|raider)$/i.test(fromUrl)) { lsSet(LS_OFFICER, null); state.officer = false; return; }
  const key = fromUrl || lsGet(LS_OFFICER);
  state.officer = false;
  if (!key || !(window.crypto && crypto.subtle)) return;
  state.officer = (await sha256Hex(key)) === want;
  if (state.officer) lsSet(LS_OFFICER, key);
  else { lsSet(LS_OFFICER, null); state.badKey = fromUrl !== null; }
}
export const pageAllowed = id => state.officer || ACCESS.raiderPages.indexOf(id) >= 0;
export const visiblePages = () => { const v = PAGES.filter(([id]) => pageAllowed(id)); return v.length ? v : PAGES.slice(0, 1); };

export const PAGES = [
  ["overview", "Overview", "🏠"], ["calendar", "Calendar", "📅"], ["roster", "Roster", "👥"],
  ["attendance", "Attendance", "📊"], ["groups", "Groups", "🧩"], ["logs", "Logs", "📜"],
];
export const NIGHTS = [["monday", "Mon"], ["wednesday", "Wed"]];
export const ROLES = {
  Tank: { icon: null, label: "Tanks" }, Healer: { icon: null, label: "Healers" },
  Melee: { icon: null, label: "Melee" }, Ranged: { icon: null, label: "Ranged" },
};
export const ROLE_KEYS = Object.keys(ROLES);
export const CLASS_COLORS = {
  "Death Knight": "#C41E3A", "Demon Hunter": "#A330C9", "Druid": "#FF7C0A", "Evoker": "#33937F", "Hunter": "#AAD372",
  "Mage": "#3FC7EB", "Monk": "#00FF98", "Paladin": "#F48CBA", "Priest": "#FFFFFF", "Rogue": "#FFF468",
  "Shaman": "#0070DD", "Warlock": "#8788EE", "Warrior": "#C69B6D",
};
export const GROUPS = [["g1", "Group 1"], ["g2", "Group 2"], ["g3", "Group 3"], ["g4", "Group 4"], ["bench", "Bench"]];
export const DIFFS = [["normal", "Normal"], ["heroic", "Heroic"], ["mythic", "Mythic"]];
export const MAX_CHIPS = 3; // alt chips shown in the Roster table before "+N"

export const state = {
  model: null, demo: DEMO, demoNow: null,
  page: "overview", night: "monday", boss: 0, tier: 0, curve: null,
  openRole: { monday: null, wednesday: null }, // which role tile is expanded on each night card of the Overview
  nightFilter: "all",
  rosterRole: "all", rosterSearch: "", rosterSort: { key: "name", dir: 1 },
  rosterMode: "mains",      // "mains" | "all" (mains + alts)
  rosterOnlyAlts: false,    // only raiders that have at least one alt
  openAlts: new Set(),      // raiders whose alt list is expanded in the Roster table
  themeInfo: null,
  officer: true, accessOn: false, badKey: false, // see "access" above
  loading: false,   // a read of the sheet is running (⟳ spins)
  loadedAt: null,   // when the data on screen was read (ms)
};

// ───────────────────── safe HTML templating ─────────────────────
// Every interpolated value is escaped unless it is a Raw (the result of html``).
export class Raw { constructor(s) { this.s = s; } }
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const part = v => (v instanceof Raw ? v.s : Array.isArray(v) ? v.map(part).join("") : v == null || v === false ? "" : esc(v));
export const html = (strings, ...vals) => new Raw(strings.reduce((o, s, i) => o + s + (i < vals.length ? part(vals[i]) : ""), ""));

// ───────────────────────── role icons (SVG, same look on every system) ─────────────────────────
// Plain markup without anything from the sheet; colour per role in css/base.css (.ri-tank …).
export const ROLE_SVG = {
  Tank: '<svg class="ri ri-tank" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12 2 4 5v6.2c0 5 3.4 9.3 8 10.8 4.6-1.5 8-5.8 8-10.8V5l-8-3zm0 2.2 6 2.3v4.7c0 3.9-2.5 7.4-6 8.7V4.2z"/></svg>',
  Healer: '<svg class="ri ri-healer" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6V3z"/></svg>',
  Melee: '<svg class="ri ri-melee" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M21 2h-4.5L8.3 10.2l-1.6-1.6-1.4 1.4 2.2 2.2-3.3 3.3-1.4-.3L2 16.6 7.4 22l1.4-.8-.3-1.4 3.3-3.3 2.2 2.2 1.4-1.4-1.6-1.6L22 7.5V2h-1zM10.9 14.3l-1.2-1.2L17.3 5.5h1.2v1.2l-7.6 7.6z"/></svg>',
  Ranged: '<svg class="ri ri-ranged" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M5 3c7.5 1.2 14.8 8.5 16 16M5 3l16 16"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M3 21 15.5 8.5"/><path fill="currentColor" d="M18.5 5.5 13 7l4 4 1.5-5.5z"/></svg>',
};
Object.keys(ROLES).forEach(k => { ROLES[k].icon = new Raw(ROLE_SVG[k]); });

// ───────────────────────── time helpers ─────────────────────────
export const S = () => state.model;
export const tz = () => (S() && S().timezone) || CFG.timezone;
export const todayKey = () => S().calendar.today;
export const keyMs = M.keyMs;
export const dm = key => `${key.slice(8, 10)}/${key.slice(5, 7)}`;
export const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const dowOf = key => DOW[M.dowOfKey(key)];
export const fmtKeyLong = key => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "2-digit", month: "short", year: "numeric" }).format(new Date(keyMs(key)));
export const fmtDateLong = ms => new Intl.DateTimeFormat("en-GB", { timeZone: tz(), weekday: "short", day: "2-digit", month: "short", year: "numeric" }).format(new Date(ms));
export const fmtShort = ms => { const p = M.dayKeyIn(ms, tz()); const t = new Intl.DateTimeFormat("en-GB", { timeZone: tz(), hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ms)); return `${dm(p)} ${t}`; };
export const fmtDur = ms => { const m = Math.round(ms / 60000); return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`; };
export const daysUntilKey = key => Math.round((keyMs(key) - keyMs(todayKey())) / 86400000);
export const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) : 0);
export const pctClass = p => (p >= 75 ? "good" : p >= 50 ? "warn" : "bad");

// "Now" of the data on screen: the real clock, or — in demo mode — the demo's moment plus the time since it was loaded.
export const clockIn = ms => new Intl.DateTimeFormat("en-GB", { timeZone: tz(), hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ms));
export const nowMs = () => (state.demo && state.demoNow ? state.demoNow + (Date.now() - (state.loadedAt || Date.now())) : Date.now());

// "just now", "12 min ago", "3 h 5 min ago", "2 days ago"
export function relTime(ms) {
  const m = Math.round((nowMs() - ms) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  if (m < 24 * 60) { const h = Math.floor(m / 60), r = m % 60; return `${h} h${r ? ` ${r} min` : ""} ago`; }
  const d = Math.round(m / 1440);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}
// "2d 4h", "4h 12m", "12m" (counting down)
export function untilText(ms) {
  const m = Math.max(0, Math.ceil(ms / 60000));
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mi = m % 60;
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${String(mi).padStart(2, "0")}m`;
  return `${mi}m`;
}

// Raid times from config.js (raidTimes: { monday: "20:00-23:00", … }), in the sheet's time zone
const TIME_RE = /^\s*(\d{1,2})[:.h](\d{2})\s*(?:[-–]\s*(\d{1,2})[:.h](\d{2}))?\s*$/;
export function raidWindow(key) {
  const night = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"][M.dowOfKey(key)];
  const t = String((CFG.raidTimes || {})[night] || (CFG.raidTimes || {}).default || "").match(TIME_RE);
  if (!t) return null;
  const y = +key.slice(0, 4), mo = +key.slice(5, 7), d = +key.slice(8, 10);
  const start = M.wallToUtc({ y, mo, d, h: +t[1], mi: +t[2] }, tz());
  let end = t[3] ? M.wallToUtc({ y, mo, d, h: +t[3], mi: +t[4] }, tz()) : start + 3 * 3600000;
  if (end <= start) end += 86400000; // ends after midnight
  return { start, end };
}
// the next raid night that is not skipped: { day, start, end, live } (live = running now), or null
export function nextRaid() {
  const now = nowMs();
  for (const d of raidDays()) {
    if (d.skipped || d.key < todayKey()) continue;
    const w = raidWindow(d.key);
    if (!w) { if (d.key >= todayKey()) return { day: d, start: null, end: null, live: false }; continue; }
    if (w.end <= now) continue;
    return { day: d, start: w.start, end: w.end, live: w.start <= now };
  }
  return null;
}

export function countdown(key) {
  const d = daysUntilKey(key);
  if (d < 0) return html`<span class="badge muted">done</span>`;
  if (d === 0) return html`<span class="badge good">tonight</span>`;
  if (d === 1) return html`<span class="badge good">tomorrow</span>`;
  return html`<span class="badge ${d <= 7 ? "good" : "warn"}">in ${d} days</span>`;
}

// ───────────────────────── data helpers ─────────────────────────
export const classColor = cls => CLASS_COLORS[cls] || "var(--text)";
export const rosterByName = () => Object.fromEntries((S().roster || []).map(r => [r.name, r]));
export const nameSpan = (name, cls) => html`<span class="pname" style="color:${classColor(cls)}">${name}</span>`;
export const roleIcon = r => (ROLES[r] ? ROLES[r].icon : "•");
export const roleLabel = r => html`${roleIcon(r)} ${ROLES[r] ? ROLES[r].label : r}`;

export function attIdx(night) {
  const A = S().attendance;
  const idx = [];
  if (A) A.events.forEach((e, i) => { if (night === "all" || e.night === night) idx.push(i); });
  return idx;
}
export function attendanceStats() {
  const A = S().attendance, out = {};
  if (!A) return out;
  A.rows.forEach(r => {
    const calc = night => {
      const idx = attIdx(night);
      const a = idx.reduce((n, i) => n + (r.cells[i] === "1" ? 1 : 0), 0);
      return { a, t: idx.length, p: pct(a, idx.length) };
    };
    out[r.name] = { mon: calc("monday"), wed: calc("wednesday"), all: calc("all") };
  });
  return out;
}

// ───────────────────────── Raider.IO link ─────────────────────────
// https://raider.io/characters/<region>/<realm-slug>/<character name>. Only encoded parts are put behind a fixed https://raider.io/ prefix,
// so nothing from the sheet can change the target.
export const fold = t => String(t || "").trim().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
  .replace(/ø/gi, "o").replace(/æ/gi, "ae").replace(/ß/g, "ss").replace(/[łŁ]/g, "l").replace(/[đĐð]/g, "d").toLowerCase();
// "TarrenMill" / "Tarren Mill" / "tarren-mill" → tarren-mill, "Aman'thul" → amanthul, "Blade'sEdge" → blades-edge (Raider.IO's realm addresses)
export const realmSlug = t => String(t || "").replace(/['’`]/g, "").replace(/([a-z])([A-Z])/g, "$1-$2").trim().replace(/\s+/g, "-").toLowerCase();

// built once: folded name → { name (exact, with accents), realm (slug or "") } from raiderIo.characters ("Name-Realm"; names never contain a hyphen)
export let rioIndex = null;
export function rioChars() {
  if (rioIndex) return rioIndex;
  rioIndex = new Map();
  (CFG.raiderIo.characters || []).forEach(entry => {
    const text = String(entry || "").trim();
    if (!text) return;
    const cut = text.indexOf("-");
    const name = (cut < 0 ? text : text.slice(0, cut)).trim();
    const realm = cut < 0 ? "" : realmSlug(text.slice(cut + 1));
    if (name && !rioIndex.has(fold(name))) rioIndex.set(fold(name), { name, realm });
  });
  return rioIndex;
}

// realmText (optional) = a realm given for this very character (the Realm column of the Alts tab); it wins over everything else
export function raiderIoUrl(charName, realmText) {
  const typed = String(charName || "").trim();
  if (!typed) return null;
  const r = CFG.raiderIo;
  const index = rioChars();
  const aliasKey = Object.keys(r.aliases || {}).find(k => fold(k) === fold(typed));
  const entry = index.get(aliasKey ? fold(r.aliases[aliasKey]) : fold(typed));
  const name = entry ? entry.name : typed;
  const region = /^(us|eu|kr|tw|cn)$/i.test(String(r.region).trim()) ? String(r.region).trim().toLowerCase() : "eu";
  const own = Object.keys(r.realms || {}).find(k => fold(k) === fold(typed) || fold(k) === fold(name));
  const given = String(realmText || "").trim();
  const realm = realmSlug(given || (own ? r.realms[own] : (entry && entry.realm) || r.realm));
  if (!realm) return null;
  return `https://raider.io/characters/${region}/${encodeURIComponent(realm)}/${encodeURIComponent(name)}`;
}
export function raiderIoCell(charName, realmText) {
  const url = raiderIoUrl(charName, realmText);
  if (!url) return html`<span class="muted">–</span>`;
  const icon = html`<img src="img/raiderio.svg" alt="" width="26" height="26">`;
  // the demo data has fictional characters: do not link them to real people's profiles
  if (state.demo) return html`<span class="rio off" title="Demo data: no link">${icon}</span>`;
  return html`<a class="rio" href="${url}" target="_blank" rel="noopener noreferrer" title="Raider.IO profile of ${charName}" aria-label="Raider.IO profile of ${charName} (opens in a new tab)">${icon}</a>`;
}

// ───────────────────────── shared UI pieces ─────────────────────────
export function toggle(action, options, current) {
  return html`<div class="seg">${options.map(([v, label, name]) =>
    html`<button type="button" class="${String(current) === String(v) ? "on" : ""}" data-act="${action}" data-v="${v}" aria-pressed="${String(String(current) === String(v))}" ${name ? html`title="${name}" aria-label="${name}"` : ""}>${label}</button>`)}</div>`;
}
export const kpi = (label, value, sub, cls = "") => html`<div class="kpi panel"><div class="kpi-l">${label}</div><div class="kpi-v ${cls}">${value}</div>${sub ? html`<div class="kpi-s">${sub}</div>` : ""}</div>`;
export const empty = msg => html`<div class="panel empty">${msg}</div>`;

export function buffPanel(buffs, subtitle, title, compact) {
  if (!buffs || !buffs.list.length) return empty("No buff data in the sheet.");
  return html`<section class="panel">
    <header class="ph"><h2>${title || "Raid buffs"}</h2><span class="badge ${buffs.covered === buffs.total ? "good" : "warn"}">${buffs.covered} / ${buffs.total} covered</span></header>
    ${subtitle ? html`<p class="muted small">${subtitle}</p>` : ""}
    <div class="buffs">${buffs.list.map(b => html`<div class="buff ${b.ok ? "ok" : "no"} ${compact ? "compact" : ""}">
      <span class="buff-n">${b.buff}</span><span class="buff-c" style="color:${classColor(b.cls)}">${b.cls}</span><span class="buff-i">${b.ok ? "✅" : "❌"}</span></div>`)}</div>
  </section>`;
}


export function raidDays() {
  const days = [];
  S().calendar.weeks.forEach(w => w.days.forEach(d => { if (d.type === "RAID") days.push(d); }));
  return days;
}
export function countsText(c) {
  if (!c) return "";
  if (c.absent == null) return html`<span class="good-t">${c.attending}</span> attended`;
  return html`<span class="good-t">${c.attending}</span> · <span class="warn-t">${c.absent}</span> · <span class="bad-t">${c.none}</span>`;
}
export function upcomingPanel(limit) {
  const days = raidDays().filter(d => !d.isPast);
  return html`<section class="panel">
    <header class="ph"><h2>Upcoming nights</h2></header>
    ${days.length ? html`<ul class="upcoming">${days.slice(0, limit).map(d => {
      const st = calStatus(d);
      return html`<li class="${st.cls}"><div><b>${dowOf(d.key)} ${dm(d.key)}</b><div class="small muted">${st.label}${d.title ? " · " + d.title : ""}${d.skipped && d.note ? " · " + d.note : ""}</div></div>
        <div class="small right">${countsText(d.counts)}</div></li>`;
    })}</ul>` : html`<p class="muted">No upcoming raid nights in the calendar window.</p>`}
  </section>`;
}

// ───────────────────────── page: calendar ─────────────────────────
export function calStatus(d) {
  if (d.skipped) return { cls: "c-skip", label: d.status === "POSTED" ? "Skipped (event still posted)" : "Skipped", mark: "⏸" };
  if (d.status === "POSTED") return d.isPast ? { cls: "c-past", label: "Event", mark: "✔" } : { cls: "c-posted", label: "Event posted", mark: "✔" };
  if (d.status === "PLANNED") return { cls: "c-plan", label: "Not created yet", mark: "＋" };
  return { cls: "c-none", label: "No event", mark: "–" };
}
