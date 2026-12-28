/* Raid dashboard — read-only front end for the guild Google Sheet.
 * Reads the sheet's own tabs (js/sheet.js), turns them into what the pages show (js/model.js) and draws them.
 * It never writes anything and calls nothing but the Google Sheets API (plus data/demo.json while in demo mode).
 */
(() => {
  "use strict";

  // ───────────────────────── config ─────────────────────────
  const DEFAULT_TABS = {
    monday: "Monday", wednesday: "Wednesday", attendance: "Attendance", calendar: "Calendar", skip: "Skip dates",
    mondayGroups: "Monday Groups", wednesdayGroups: "Wednesday Groups", bossProgress: "Boss progress", wcl: "WCL data", roster: "Roster", alts: "Alts", bossInfo: "Boss info",
  };
  const C = window.DASHBOARD_CONFIG || {};
  const CFG = Object.assign(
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
  const M = window.RaidModel;
  const params = new URLSearchParams(location.search);
  const DEMO = CFG.demo || params.has("demo") || !CFG.sheetId || !CFG.apiKey;
  // Build stamp written into index.html by the deploy workflow (cache busting); "" when the site runs without that step.
  const BUILD = (() => { const m = document.querySelector('meta[name="build"]'); const v = m ? m.content : ""; return /^[\w.-]+$/.test(v) && v !== "__BUILD__" ? v : ""; })();
  const withV = path => (BUILD ? `${path}?v=${BUILD}` : path);

  // ───────────────────────── access: officer view / raider view ─────────────────────────
  // Officers open the site once with ?officer=KEY (or #/page?officer=KEY). The key is checked against the SHA-256 hash in
  // config.js (the key itself is never in the code), remembered in this browser and removed from the address bar.
  // ?officer=off switches this browser back to the raider view. No officerKeyHash in config.js = everyone sees everything.
  // NOTE: this only hides pages. The data still comes from the same public sheet (see README).
  const ACCESS = Object.assign({ officerKeyHash: "", raiderPages: ["overview", "calendar", "groups", "logs"] }, C.access || {});
  const LS_OFFICER = "raidDashboard.officerKey";
  const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* storage blocked / private mode */ } };
  async function sha256Hex(text) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, "0")).join("");
  }
  // reads ?officer=… from the query or from behind the hash, then removes it from the address bar (no key in shared links)
  function takeKeyFromAddress() {
    const h = location.hash, cut = h.indexOf("?");
    const hp = new URLSearchParams(cut >= 0 ? h.slice(cut + 1) : "");
    const key = params.has("officer") ? params.get("officer") : hp.has("officer") ? hp.get("officer") : null;
    if (key === null) return null;
    params.delete("officer"); hp.delete("officer");
    const q = params.toString(), hq = hp.toString();
    history.replaceState(null, "", location.pathname + (q ? "?" + q : "") + (cut >= 0 ? h.slice(0, cut) : h) + (hq ? "?" + hq : ""));
    return key.trim();
  }
  async function resolveAccess() {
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
  const pageAllowed = id => state.officer || ACCESS.raiderPages.indexOf(id) >= 0;
  const visiblePages = () => { const v = PAGES.filter(([id]) => pageAllowed(id)); return v.length ? v : PAGES.slice(0, 1); };

  const PAGES = [
    ["overview", "Overview", "🏠"], ["calendar", "Calendar", "📅"], ["roster", "Roster", "👥"],
    ["attendance", "Attendance", "📊"], ["groups", "Groups", "🧩"], ["logs", "Logs", "📜"],
  ];
  const NIGHTS = [["monday", "Mon"], ["wednesday", "Wed"]];
  const ROLES = {
    Tank: { icon: "🛡️", label: "Tanks" }, Healer: { icon: "💚", label: "Healers" },
    Melee: { icon: "⚔️", label: "Melee" }, Ranged: { icon: "🏹", label: "Ranged" },
  };
  const ROLE_KEYS = Object.keys(ROLES);
  const CLASS_COLORS = {
    "Death Knight": "#C41E3A", "Demon Hunter": "#A330C9", "Druid": "#FF7C0A", "Evoker": "#33937F", "Hunter": "#AAD372",
    "Mage": "#3FC7EB", "Monk": "#00FF98", "Paladin": "#F48CBA", "Priest": "#FFFFFF", "Rogue": "#FFF468",
    "Shaman": "#0070DD", "Warlock": "#8788EE", "Warrior": "#C69B6D",
  };
  const GROUPS = [["g1", "Group 1"], ["g2", "Group 2"], ["g3", "Group 3"], ["g4", "Group 4"], ["bench", "Bench"]];
  const DIFFS = [["normal", "Normal"], ["heroic", "Heroic"], ["mythic", "Mythic"]];
  const MAX_CHIPS = 3; // alt chips shown in the Roster table before "+N"

  const state = {
    model: null, demo: DEMO, demoNow: null,
    page: "overview", night: "monday", boss: 0, tier: 0,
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
  class Raw { constructor(s) { this.s = s; } }
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const part = v => (v instanceof Raw ? v.s : Array.isArray(v) ? v.map(part).join("") : v == null || v === false ? "" : esc(v));
  const html = (strings, ...vals) => new Raw(strings.reduce((o, s, i) => o + s + (i < vals.length ? part(vals[i]) : ""), ""));

  // ───────────────────────── time helpers ─────────────────────────
  const S = () => state.model;
  const tz = () => (S() && S().timezone) || CFG.timezone;
  const todayKey = () => S().calendar.today;
  const keyMs = M.keyMs;
  const dm = key => `${key.slice(8, 10)}/${key.slice(5, 7)}`;
  const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const dowOf = key => DOW[M.dowOfKey(key)];
  const fmtKeyLong = key => new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: "short", day: "2-digit", month: "short", year: "numeric" }).format(new Date(keyMs(key)));
  const fmtDateLong = ms => new Intl.DateTimeFormat("en-GB", { timeZone: tz(), weekday: "short", day: "2-digit", month: "short", year: "numeric" }).format(new Date(ms));
  const fmtShort = ms => { const p = M.dayKeyIn(ms, tz()); const t = new Intl.DateTimeFormat("en-GB", { timeZone: tz(), hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ms)); return `${dm(p)} ${t}`; };
  const fmtDur = ms => { const m = Math.round(ms / 60000); return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`; };
  const daysUntilKey = key => Math.round((keyMs(key) - keyMs(todayKey())) / 86400000);
  const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) : 0);
  const pctClass = p => (p >= 75 ? "good" : p >= 50 ? "warn" : "bad");

  function countdown(key) {
    const d = daysUntilKey(key);
    if (d < 0) return html`<span class="badge muted">done</span>`;
    if (d === 0) return html`<span class="badge good">tonight</span>`;
    if (d === 1) return html`<span class="badge good">tomorrow</span>`;
    return html`<span class="badge ${d <= 7 ? "good" : "warn"}">in ${d} days</span>`;
  }

  // ───────────────────────── data helpers ─────────────────────────
  const classColor = cls => CLASS_COLORS[cls] || "var(--text)";
  const rosterByName = () => Object.fromEntries((S().roster || []).map(r => [r.name, r]));
  const nameSpan = (name, cls) => html`<span class="pname" style="color:${classColor(cls)}">${name}</span>`;
  const roleIcon = r => (ROLES[r] ? ROLES[r].icon : "•");

  function attIdx(night) {
    const A = S().attendance;
    const idx = [];
    if (A) A.events.forEach((e, i) => { if (night === "all" || e.night === night) idx.push(i); });
    return idx;
  }
  function attendanceStats() {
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
  const fold = t => String(t || "").trim().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/ø/gi, "o").replace(/æ/gi, "ae").replace(/ß/g, "ss").replace(/[łŁ]/g, "l").replace(/[đĐð]/g, "d").toLowerCase();
  // "TarrenMill" / "Tarren Mill" / "tarren-mill" → tarren-mill, "Aman'thul" → amanthul, "Blade'sEdge" → blades-edge (Raider.IO's realm addresses)
  const realmSlug = t => String(t || "").replace(/['’`]/g, "").replace(/([a-z])([A-Z])/g, "$1-$2").trim().replace(/\s+/g, "-").toLowerCase();

  // built once: folded name → { name (exact, with accents), realm (slug or "") } from raiderIo.characters ("Name-Realm"; names never contain a hyphen)
  let rioIndex = null;
  function rioChars() {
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
  function raiderIoUrl(charName, realmText) {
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
  function raiderIoCell(charName, realmText) {
    const url = raiderIoUrl(charName, realmText);
    if (!url) return html`<span class="muted">–</span>`;
    const icon = html`<img src="img/raiderio.svg" alt="" width="26" height="26">`;
    // the demo data has fictional characters: do not link them to real people's profiles
    if (state.demo) return html`<span class="rio off" title="Demo data: no link">${icon}</span>`;
    return html`<a class="rio" href="${url}" target="_blank" rel="noopener noreferrer" title="Raider.IO profile of ${charName}" aria-label="Raider.IO profile of ${charName} (opens in a new tab)">${icon}</a>`;
  }

  // ───────────────────────── shared UI pieces ─────────────────────────
  function toggle(action, options, current) {
    return html`<div class="seg">${options.map(([v, label]) =>
      html`<button type="button" class="${String(current) === String(v) ? "on" : ""}" data-act="${action}" data-v="${v}">${label}</button>`)}</div>`;
  }
  const kpi = (label, value, sub, cls = "") => html`<div class="kpi panel"><div class="kpi-l">${label}</div><div class="kpi-v ${cls}">${value}</div>${sub ? html`<div class="kpi-s">${sub}</div>` : ""}</div>`;
  const empty = msg => html`<div class="panel empty">${msg}</div>`;

  function buffPanel(buffs, subtitle, title, compact) {
    if (!buffs || !buffs.list.length) return empty("No buff data in the sheet.");
    return html`<section class="panel">
      <header class="ph"><h2>${title || "Raid buffs"}</h2><span class="badge ${buffs.covered === buffs.total ? "good" : "warn"}">${buffs.covered} / ${buffs.total} covered</span></header>
      ${subtitle ? html`<p class="muted small">${subtitle}</p>` : ""}
      <div class="buffs">${buffs.list.map(b => html`<div class="buff ${b.ok ? "ok" : "no"} ${compact ? "compact" : ""}">
        <span class="buff-n">${b.buff}</span><span class="buff-c" style="color:${classColor(b.cls)}">${b.cls}</span><span class="buff-i">${b.ok ? "✅" : "❌"}</span></div>`)}</div>
    </section>`;
  }

  // ───────────────────────── page: overview ─────────────────────────
  // One card per raid night. The four role tiles are buttons: a click opens the list of raiders who signed up in that role.
  function nightCard(key) {
    const n = S().nights[key];
    const label = key === "monday" ? "Monday" : "Wednesday";
    if (!n) return html`<section class="panel night"><header class="ph"><h2>${label}</h2></header><p class="muted">No event found in the ${label} tab.</p></section>`;
    const total = n.rosterSize || 1, c = n.counts;
    const open = state.openRole[key];
    const roleTiles = ROLE_KEYS.map(r => html`<button type="button" class="tile ${open === r ? "on" : ""}" data-act="role" data-v="${key}:${r}" aria-expanded="${String(open === r)}" title="Show who signed up as ${ROLES[r].label.toLowerCase()}">
      <span class="tile-i">${ROLES[r].icon}</span><span class="tile-l">${ROLES[r].label}</span><span class="tile-v">${n.roleCounts[r] || 0}</span></button>`);
    const hint = [n.roleCounts.Late ? `${n.roleCounts.Late} late` : "", n.roleCounts.Bench ? `${n.roleCounts.Bench} bench` : "", "click a role to see who signed up"].filter(Boolean).join(" · ");

    let rolePanel = "";
    if (open) {
      const rb = rosterByName();
      const who = n.signedUp.filter(s => s.role === open);
      rolePanel = html`<div class="rolelist" role="region" aria-label="${ROLES[open].label} signed up for ${n.title}">
        <h3>${ROLES[open].icon} ${ROLES[open].label} (${who.length})</h3>
        ${who.length ? html`<ul>${who.map(s => {
          const cls = (rb[s.name] || {}).class || "";
          return html`<li>${nameSpan(s.name, cls)}<span class="small muted">${cls}</span><span class="small muted">${s.at ? "signed up " + fmtShort(s.at) : ""}</span></li>`;
        })}</ul>` : html`<p class="muted small">Nobody has signed up for this role yet.</p>`}
      </div>`;
    }

    return html`<section class="panel night">
      <header class="ph">
        <div><h2>${n.title || label}</h2><div class="muted">${fmtKeyLong(n.dateKey)}</div></div>
        ${n.skipped ? html`<span class="badge bad">⏸ skipped</span>` : countdown(n.dateKey)}
      </header>
      <div class="stackbar" role="img" aria-label="Attending ${c.attending}, absent or tentative ${c.absent}, no response ${c.none}">
        <i class="s-good" style="width:${pct(c.attending, total)}%"></i><i class="s-warn" style="width:${pct(c.absent, total)}%"></i><i class="s-bad" style="width:${pct(c.none, total)}%"></i>
      </div>
      <div class="legend small">
        <span><i class="dot s-good"></i>Attending <b>${c.attending}</b></span>
        <span><i class="dot s-warn"></i>Absent / tentative <b>${c.absent}</b></span>
        <span><i class="dot s-bad"></i>No response <b>${c.none}</b></span>
        <span class="muted">of ${n.rosterSize} raiders</span>
      </div>
      <div class="tiles">${roleTiles}</div>
      <p class="muted small tiles-hint">${hint}</p>
      ${rolePanel}
      <div class="missing">
        <h3>❌ Not signed up (${n.missing.length})</h3>
        ${n.missing.length ? html`<div class="chips">${n.missing.map(nm => html`<span class="chip">${nameSpan(nm, (rosterByName()[nm] || {}).class)}</span>`)}</div>` : html`<p class="good-t">Everyone has responded 🎉</p>`}
      </div>
    </section>`;
  }

  // Raid buffs of one night, worked out by the sheet from who signed up for that night
  function nightBuffs(key) {
    const n = S().nights[key];
    const label = key === "monday" ? "Monday" : "Wednesday";
    if (!n) return html`<section class="panel"><header class="ph"><h2>Raid buffs · ${label}</h2></header><p class="muted">No event found in the ${label} tab.</p></section>`;
    return buffPanel(n.buffs, `Based on who has signed up for ${n.title} (${fmtKeyLong(n.dateKey)}): Tank / Healer / Melee / Ranged only.`, `Raid buffs · ${label}`);
  }

  function raidDays() {
    const days = [];
    S().calendar.weeks.forEach(w => w.days.forEach(d => { if (d.type === "RAID") days.push(d); }));
    return days;
  }
  function countsText(c) {
    if (!c) return "";
    if (c.absent == null) return html`<span class="good-t">${c.attending}</span> attended`;
    return html`<span class="good-t">${c.attending}</span> · <span class="warn-t">${c.absent}</span> · <span class="bad-t">${c.none}</span>`;
  }
  function upcomingPanel(limit) {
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

  function pageOverview() {
    return html`
      <div class="grid two">${nightCard("monday")}${nightCard("wednesday")}</div>
      <div class="grid two">${nightBuffs("monday")}${nightBuffs("wednesday")}</div>`;
  }

  // ───────────────────────── page: calendar ─────────────────────────
  function calStatus(d) {
    if (d.skipped) return { cls: "c-skip", label: d.status === "POSTED" ? "Skipped (event still posted)" : "Skipped", mark: "⏸" };
    if (d.status === "POSTED") return d.isPast ? { cls: "c-past", label: "Event", mark: "✔" } : { cls: "c-posted", label: "Event posted", mark: "✔" };
    if (d.status === "PLANNED") return { cls: "c-plan", label: "Not created yet", mark: "＋" };
    return { cls: "c-none", label: "No event", mark: "–" };
  }
  // consecutive skipped raid nights (no un-skipped raid night in between) form one break
  function breaks() {
    const list = []; let cur = null;
    raidDays().forEach(d => {
      if (d.skipped) { if (!cur) { cur = { from: d.key, to: d.key, n: 0, note: d.note }; list.push(cur); } cur.to = d.key; cur.n++; if (!cur.note) cur.note = d.note; } else cur = null;
    });
    return list.filter(b => b.to >= todayKey());
  }

  function pageCalendar() {
    const cal = S().calendar, bs = breaks();
    const rows = cal.weeks.map(w => html`<tr>
      <th>W${String(w.week).padStart(2, "0")} <span class="muted small">${dm(w.start)} – ${dm(w.end)}</span>${w.current ? html` <span class="badge good">this week</span>` : ""}</th>
      ${w.days.map(d => {
        if (d.type === "OFF") return html`<td class="off ${d.isToday ? "today" : ""}">–</td>`;
        const st = calStatus(d), c = d.counts;
        return html`<td class="raid ${st.cls} ${d.isToday ? "today" : ""}" title="${st.label}${d.title ? " · " + d.title : ""}${d.note ? " · " + d.note : ""}">
          <div class="cal-d">${dm(d.key)} <span>${st.mark}</span></div>
          ${c && !d.skipped ? html`<div class="cal-c small">${c.absent == null ? html`${c.attending} attended` : html`${c.attending} ✓ · ${c.absent} ✗ · ${c.none} ?`}</div>` : html`<div class="cal-c small">${st.label}</div>`}
        </td>`;
      })}</tr>`);
    const ct = S().calendarTabRefreshed;
    return html`
      ${bs.map(b => html`<div class="banner">⏸ <b>${b.from === b.to ? "Skipped night" : "Break"}: ${dm(b.from)}${b.from === b.to ? "" : " – " + dm(b.to)}</b>${b.note ? html` · ${b.note}` : ""}
        <span class="muted">(${b.n} night${b.n === 1 ? "" : "s"} · from the Skip dates tab)</span></div>`)}
      <div class="grid cal-grid">
        <section class="panel">
          <header class="ph"><h2>Raid calendar (${cal.weeks.length} weeks)</h2>
            <div class="legend small">
              <span><i class="dot c-posted"></i>Event posted</span><span><i class="dot c-plan"></i>Not created yet</span>
              <span><i class="dot c-skip"></i>Skipped / break</span><span><i class="dot c-past"></i>Past event</span></div></header>
          <div class="scroll"><table class="cal"><thead><tr><th>Week</th>${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(x => html`<th>${x}</th>`)}</tr></thead><tbody>${rows}</tbody></table></div>
          <p class="muted small">✓ attending · ✗ absent / tentative · ? no response. Skipped nights come from the <b>Skip dates</b> tab, events and counts from the Monday / Wednesday, Attendance and Calendar tabs${ct ? html` (the Calendar tab itself was last refreshed ${ct.label})` : ""}.</p>
        </section>
        ${upcomingPanel(8)}
      </div>`;
  }

  // ───────────────────────── page: roster ─────────────────────────
  const emptyStat = { mon: { p: 0, t: 0 }, wed: { p: 0, t: 0 }, all: { p: 0, t: 0 } };
  const allAlts = () => S().roster.flatMap(r => r.alts || []);
  const hasAlts = () => S().roster.some(r => (r.alts || []).length > 0);
  const wideMode = () => state.rosterMode === "all";
  const searchQuery = () => fold(state.rosterSearch);
  const altMatchesSearch = a => { const q = searchQuery(); return !!q && fold([a.name, a.class || a.classText, a.spec].join(" ")).includes(q); };

  function rosterRows() {
    const stats = attendanceStats();
    let rows = S().roster.map(r => Object.assign({}, r, { alts: r.alts || [], st: stats[r.name] || emptyStat }));
    if (state.rosterRole !== "all") rows = rows.filter(r => r.role === state.rosterRole || (wideMode() && r.alts.some(a => a.role === state.rosterRole)));
    if (state.rosterOnlyAlts) rows = rows.filter(r => r.alts.length > 0);
    const q = searchQuery();
    if (q) rows = rows.filter(r => fold(r.name + " " + r.charName + " " + r.class).includes(q) || r.alts.some(altMatchesSearch));
    const { key, dir } = state.rosterSort;
    const val = r => ({ name: r.name.toLowerCase(), char: r.charName.toLowerCase(), class: r.class.toLowerCase(), role: ROLE_KEYS.indexOf(r.role), alts: r.alts.length, mon: r.st.mon.p, wed: r.st.wed.p, all: r.st.all.p, last: r.lastSignup || 0 })[key];
    rows.sort((a, b) => { const x = val(a), y = val(b); return (x < y ? -1 : x > y ? 1 : a.name.localeCompare(b.name)) * dir; });
    return rows;
  }

  // small chip in the table: class-coloured dot + character name (gold outline = this alt is why the raider is shown)
  function altChip(a) {
    const hit = altMatchesSearch(a) || (wideMode() && state.rosterRole !== "all" && a.role === state.rosterRole);
    const tip = [a.class || a.classText, a.spec, a.role].filter(Boolean).join(" · ");
    return html`<span class="achip ${hit ? "hit" : ""}" title="${tip}"><i class="adot" style="background:${classColor(a.class)}"></i>${a.name}</span>`;
  }
  function altCard(a) {
    const sub = [a.class || a.classText, a.spec].filter(Boolean).join(" · ");
    const more = [a.realm, a.note].filter(Boolean).join(" · ");
    return html`<div class="altcard">
      <div class="altcard-h"><span class="pname" style="color:${classColor(a.class)}">${a.name}</span>${raiderIoCell(a.name, a.realm)}</div>
      <div class="small">${roleIcon(a.role)} ${a.role || a.roleText || "no role"}${sub ? " · " + sub : ""}</div>
      ${more ? html`<div class="small muted">${more}</div>` : ""}
    </div>`;
  }

  const altsLabel = (open, n, name) => `${open ? "Hide" : "Show"} the ${n} alt${n === 1 ? "" : "s"} of ${name}`;
  const altRowHtml = (r, cols) => html`<tr class="altrow"><td colspan="${cols}"><div class="altpanel"><h3>Alts of ${r.name} (${r.alts.length})</h3><div class="altcards">${r.alts.map(altCard)}</div></div></td></tr>`;

  function rosterTable() {
    const rows = rosterRows();
    const withAlts = hasAlts();
    const cols = withAlts ? 11 : 10;
    const th = (k, label) => html`<th class="sortable" data-act="sort" data-v="${k}">${label}${state.rosterSort.key === k ? (state.rosterSort.dir > 0 ? " ▲" : " ▼") : ""}</th>`;
    const cell = x => (x.t ? html`<td class="${pctClass(x.p)}-t">${x.p}%</td>` : html`<td class="muted">–</td>`);
    const body = rows.length ? rows.map(r => {
      const n = r.alts.length, open = n > 0 && state.openAlts.has(r.name);
      const chev = n ? html`<button type="button" class="chev ${open ? "open" : ""}" data-act="alts" data-v="${r.name}" aria-expanded="${String(open)}" aria-label="${altsLabel(open, n, r.name)}"></button>` : html`<span class="chev-gap" aria-hidden="true"></span>`;
      const altCell = !withAlts ? "" : n
        ? html`<td><button type="button" class="altchips" data-act="alts" data-v="${r.name}" aria-expanded="${String(open)}" aria-label="${altsLabel(open, n, r.name)}">${r.alts.slice(0, MAX_CHIPS).map(altChip)}${n > MAX_CHIPS ? html`<span class="achip more">+${n - MAX_CHIPS}</span>` : ""}</button></td>`
        : html`<td class="muted">–</td>`;
      return html`<tr class="${open ? "open" : ""}">
        <td class="name-td"><div class="nm">${withAlts ? chev : ""}<span class="pname">${r.name}</span></div></td>
        <td class="small">${r.charName ? html`<span class="mainchar" style="color:${classColor(r.class)}">${r.charName}</span>` : "–"}</td>
        <td class="rio-td">${raiderIoCell(r.charName)}</td>
        <td>${r.class ? html`<span style="color:${classColor(r.class)}">${r.class}</span>` : html`<span class="muted">${r.classText || "–"}</span>`}</td>
        <td>${roleIcon(r.role)} <span class="small muted">${r.role}</span></td>
        ${altCell}
        ${cell(r.st.mon)}${cell(r.st.wed)}
        <td>${r.st.all.t ? html`<span class="pill ${pctClass(r.st.all.p)}">${r.st.all.p}%</span>` : html`<span class="muted">–</span>`}</td>
        <td class="small">${r.lastSignup ? fmtShort(r.lastSignup) : "–"}</td>
        <td class="small">${r.trial ? html`<span class="badge warn">trial</span>` : ""}${r.joined ? html` <span class="muted">since ${dm(r.joined)}</span>` : ""}</td></tr>
        ${open ? altRowHtml(r, cols) : ""}`;
    }) : html`<tr><td colspan="${cols}" class="muted">No raiders match.</td></tr>`;
    return html`<div class="scroll"><table class="tbl">
      <thead><tr>${th("name", "Raider")}${th("char", "Main character")}<th>Raider.IO</th>${th("class", "Class")}${th("role", "Main Char Role")}${withAlts ? th("alts", "Alts") : ""}${th("mon", "Mon")}${th("wed", "Wed")}${th("all", "Overall")}${th("last", "Last signup")}<th>Notes</th></tr></thead>
      <tbody>${body}</tbody></table></div>`;
  }

  function pageRoster() {
    const roster = S().roster, withAlts = hasAlts(), A = S().alts || { orphans: [], ignored: 0, total: 0 };
    const countMains = r => roster.filter(x => x.role === r).length;
    const countChip = r => roster.filter(x => x.role === r || (wideMode() && (x.alts || []).some(a => a.role === r))).length;
    const characters = roster.map(r => r.class).concat(wideMode() ? allAlts().map(a => a.class) : []);
    const classes = {};
    characters.forEach(c => { if (c) classes[c] = (classes[c] || 0) + 1; });
    const defs = S().buffDefs;
    // a buff is covered when at least one character of that class exists; the buffs and their classes are the ones of the Monday / Wednesday tabs
    const buffsFor = chars => {
      const have = new Set(chars.map(c => c.class).filter(Boolean));
      const list = defs.map(b => ({ buff: b.buff, cls: b.cls, ok: have.has(b.cls) }));
      return { covered: list.filter(b => b.ok).length, total: list.length, list };
    };
    const mainBuffs = buffsFor(roster), altBuffs = buffsFor(allAlts());
    const buffsOk = mainBuffs.covered;
    const dist = Object.entries(classes).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const maxN = Math.max(1, ...dist.map(d => d[1]));
    const notices = [];
    if (A.orphans.length) notices.push(html`<div class="banner warn">${A.orphans.length} alt${A.orphans.length === 1 ? "" : "s"} in the Alts tab belong${A.orphans.length === 1 ? "s" : ""} to a raider who is not in the Roster tab: ${A.orphans.map(a => `${a.name} (Raider "${a.raider || "empty"}")`).join(", ")}. Check the spelling in the Raider column; it must equal the name in column A of the Roster tab.</div>`);
    if (A.ignored) notices.push(html`<div class="banner warn">${A.ignored} row${A.ignored === 1 ? "" : "s"} in the Alts tab ${A.ignored === 1 ? "has" : "have"} no character name and ${A.ignored === 1 ? "is" : "are"} ignored.</div>`);
    return html`
      ${notices}
      <div class="grid kpisN">
        ${kpi("Roster", roster.length + " raiders")}
        ${withAlts ? kpi("Alts", A.total) : ""}
        ${ROLE_KEYS.map(r => kpi(ROLES[r].icon + " " + ROLES[r].label, countMains(r)))}
        ${kpi("Buffs (roster)", defs.length ? `${buffsOk} / ${defs.length}` : "–", "", defs.length ? (buffsOk === defs.length ? "good" : "warn") : "")}
      </div>
      <section class="panel">
        <header class="ph"><h2>Class distribution</h2>${withAlts ? html`<span class="muted small">${wideMode() ? "mains + alts" : "mains"}</span>` : ""}</header>
        <div class="dist wide">${dist.map(([cls, n]) => html`<div class="dist-r"><span style="color:${classColor(cls)}">${cls}</span>
          <span class="bar"><i style="width:${(n / maxN) * 100}%;background:${classColor(cls)}"></i></span><span class="small">${n}</span></div>`)}</div>
      </section>
      <div class="grid roster-grid">
        <section class="panel">
          <div class="toolbar">
            <input id="roster-search" type="search" placeholder="${withAlts ? "Search raider, character or alt…" : "Search raider, character, class…"}" value="${state.rosterSearch}" aria-label="Search roster">
            ${toggle("rrole", [["all", `All (${roster.length})`], ...ROLE_KEYS.map(r => [r, `${ROLES[r].icon} ${countChip(r)}`])], state.rosterRole)}
            ${withAlts ? html`${toggle("rmode", [["mains", "Mains"], ["all", "Mains + alts"]], state.rosterMode)}
              <label class="chk"><input type="checkbox" id="roster-only-alts" ${state.rosterOnlyAlts ? "checked" : ""}> Only raiders with alts</label>` : ""}
          </div>
          <div id="roster-table">${rosterTable()}</div>
        </section>
        <div class="stackcol">
          ${buffPanel(mainBuffs, "", "Raid buffs · Main characters", true)}
          ${withAlts ? buffPanel(altBuffs, "", "Raid buffs · Alts", true) : ""}
        </div>
      </div>`;
  }

  // ───────────────────────── page: attendance ─────────────────────────
  function lineChart(points) {
    if (!points.length) return html`<p class="muted">No past raid nights in the sheet.</p>`;
    const W = 900, H = 250, L = 42, R = 14, T = 14, B = 46;
    const vals = points.map(p => p.v);
    const lo = Math.max(0, Math.floor((Math.min(...vals) - 10) / 10) * 10), hi = 100;
    const x = i => L + (points.length < 2 ? (W - L - R) / 2 : (i * (W - L - R)) / (points.length - 1));
    const y = v => T + ((hi - v) * (H - T - B)) / (hi - lo);
    const step = hi - lo > 50 ? 20 : 10;
    const grid = []; for (let v = lo; v <= hi; v += step) grid.push(v);
    const labelEvery = Math.ceil(points.length / 18);
    const n = points.length; let sx = 0, sy = 0, sxy = 0, sxx = 0;
    vals.forEach((v, i) => { sx += i; sy += v; sxy += i * v; sxx += i * i; });
    const den = n * sxx - sx * sx;
    const slope = den ? (n * sxy - sx * sy) / den : 0, icpt = (sy - slope * sx) / n;
    const clamp = v => Math.max(lo, Math.min(hi, v));
    const poly = points.map((p, i) => `${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
    const area = `${x(0).toFixed(1)},${y(lo).toFixed(1)} ${poly} ${x(n - 1).toFixed(1)},${y(lo).toFixed(1)}`;
    return html`<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Attendance per raid night">
      ${grid.map(v => html`<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="gl"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" class="gt">${v}%</text>`)}
      <polygon points="${area}" class="area"/>
      ${n > 1 ? html`<line x1="${x(0)}" y1="${y(clamp(icpt))}" x2="${x(n - 1)}" y2="${y(clamp(icpt + slope * (n - 1)))}" class="trend"/>` : ""}
      <polyline points="${poly}" class="ln"/>
      ${points.map((p, i) => html`<circle cx="${x(i)}" cy="${y(p.v)}" r="4.5" class="pt ${pctClass(p.v)}"><title>${p.dow} ${dm(p.key)}: ${p.v}% (${p.a}/${p.t})</title></circle>
        ${i % labelEvery === 0 ? html`<text x="${x(i)}" y="${H - 24}" text-anchor="middle" class="gt">${p.dow}</text><text x="${x(i)}" y="${H - 10}" text-anchor="middle" class="gt">${dm(p.key)}</text>` : ""}`)}
    </svg>`;
  }

  function pageAttendance() {
    const A = S().attendance;
    if (!A) return empty("The Attendance tab could not be read.");
    const idx = attIdx(state.nightFilter), total = A.rows.length;
    const perNight = idx.map(i => {
      const a = A.rows.reduce((n, r) => n + (r.cells[i] === "1" ? 1 : 0), 0);
      return { i, key: A.events[i].key, dow: dowOf(A.events[i].key), a, t: total, v: pct(a, total) };
    });
    const best = perNight.slice().sort((a, b) => b.v - a.v)[0], worst = perNight.slice().sort((a, b) => a.v - b.v)[0];
    const rows = A.rows.map(r => {
      const a = idx.reduce((n, i) => n + (r.cells[i] === "1" ? 1 : 0), 0);
      return { name: r.name, cells: r.cells, a, p: pct(a, idx.length) };
    }).sort((a, b) => b.p - a.p || a.name.localeCompare(b.name));
    const avg = rows.length && idx.length ? Math.round(rows.reduce((n, r) => n + r.p, 0) / rows.length) : null;
    const rb = rosterByName();
    const left = A.upcomingLeftOut || [];
    return html`
      <div class="grid kpis">
        ${kpi("Guild average", avg === null ? "–" : avg + "%", "", avg === null ? "" : pctClass(avg))}
        ${kpi("Raid nights", idx.length)}
        ${kpi("Best night", best ? `${best.dow} ${dm(best.key)}` : "–", best ? best.v + "%" : "", "good")}
        ${kpi("Lowest night", worst ? `${worst.dow} ${dm(worst.key)}` : "–", worst ? worst.v + "%" : "", "bad")}
      </div>
      <div class="toolbar panel">
        <span class="small muted">Raid night</span>${toggle("nfilter", [["all", "All"], ["monday", "Mon"], ["wednesday", "Wed"]], state.nightFilter)}
        <span class="small muted">Window: last 30 days, as in the Attendance tab</span>
      </div>
      <section class="panel"><header class="ph"><h2>Attendance per raid night</h2><div class="legend small"><span><i class="dot s-good"></i>attendance</span><span><i class="dot gold"></i>trend</span></div></header>${lineChart(perNight)}</section>
      <section class="panel"><header class="ph"><h2>Attendance per raider</h2><span class="muted small">Late and bench count as attended; absent, tentative and no response do not.</span></header>
        ${idx.length ? html`<div class="scroll heat"><table class="tbl heat-t"><thead><tr><th class="stick">Raider</th><th>%</th><th>Att.</th>
          ${idx.map(i => html`<th class="hd">${dowOf(A.events[i].key)}<br>${dm(A.events[i].key)}</th>`)}</tr></thead>
          <tbody>${rows.map(r => html`<tr><td class="stick">${nameSpan(r.name, (rb[r.name] || {}).class)}</td><td class="${pctClass(r.p)}-t"><b>${r.p}%</b></td><td class="small">${r.a}/${idx.length}</td>
            ${idx.map(i => r.cells[i] === "1" ? html`<td class="hm y">✓</td>` : html`<td class="hm n">✗</td>`)}</tr>`)}</tbody></table></div>` : html`<p class="muted">No raid nights in this window.</p>`}
        ${left.length ? html`<p class="muted small">The Attendance tab also lists ${left.length} upcoming night${left.length === 1 ? "" : "s"} (${left.map(dm).join(", ")}) and counts everybody who has not signed up yet as absent. The dashboard leaves them out, so its percentages can differ from the tab's.</p>` : ""}
      </section>`;
  }

  // ───────────────────────── page: groups ─────────────────────────
  function pageGroups() {
    const n = S().nights[state.night];
    const head = html`<div class="toolbar panel"><span class="small muted">Raid night</span>${toggle("night", NIGHTS, state.night)}${n ? html`<span class="small muted">${n.title} · ${fmtKeyLong(n.dateKey)}</span>` : ""}</div>`;
    const g = n && n.groups;
    if (!g || !g.bosses.length) return html`${head}${empty("No group lineup found. Add boss names on the Bosses tab of the Google Sheet and refresh it.")}`;
    const bi = Math.min(state.boss, g.bosses.length - 1), boss = g.bosses[bi];
    const summary = list => {
      const c = { Tank: 0, Healer: 0, dps: 0, other: 0 };
      list.forEach(p => { if (p.role === "Tank") c.Tank++; else if (p.role === "Healer") c.Healer++; else if (p.role === "Melee" || p.role === "Ranged") c.dps++; else c.other++; });
      return `${c.Tank} tank, ${c.Healer} healer, ${c.dps} dps${c.other ? ", " + c.other + " other" : ""}`;
    };
    const chip = p => html`<div class="gchip"><span class="gi">${roleIcon(p.role)}</span>${nameSpan(p.name, p.class)}<span class="small muted">${p.class}${ROLES[p.role] ? "" : p.role ? " · " + p.role : ""}</span></div>`;
    const assigned = [].concat(...[1, 2, 3, 4].map(i => boss.groups["g" + i]));
    const counts = (list, r) => list.filter(p => p.role === r).length;
    const classesIn = new Set(assigned.map(p => p.class).filter(Boolean));
    const buffList = S().buffDefs.map(b => ({ buff: b.buff, cls: b.cls, ok: classesIn.has(b.cls) }));
    const buffs = { covered: buffList.filter(b => b.ok).length, total: buffList.length, list: buffList };
    return html`${head}
      <div class="tabs">${g.bosses.map((b, i) => html`<button type="button" class="tab ${i === bi ? "on" : ""}" data-act="boss" data-v="${i}">${b.name}</button>`)}</div>
      <div class="grid groups-grid">
        ${GROUPS.map(([k, label]) => html`<section class="panel gcol ${k === "bench" ? "bench" : ""}">
          <header class="ph"><h2>${label}</h2></header><div class="small muted">${boss.groups[k].length} players${k === "bench" ? "" : " · " + summary(boss.groups[k])}</div>
          <div class="glist">${boss.groups[k].length ? boss.groups[k].map(chip) : html`<p class="muted small">empty</p>`}</div></section>`)}
      </div>
      <div class="grid three">
        <section class="panel"><header class="ph"><h2>Without a group</h2><span class="badge ${boss.unassigned.length ? "warn" : "good"}">${boss.unassigned.length}</span></header>
          <div class="glist">${boss.unassigned.length ? boss.unassigned.map(chip) : html`<p class="good-t small">Everyone has a group 🎉</p>`}</div>
          ${boss.multiple.length ? html`<h3 class="bad-t">❌ In more than one group</h3><div class="glist">${boss.multiple.map(chip)}</div>` : ""}</section>
        <section class="panel"><header class="ph"><h2>Composition</h2></header>
          <table class="tbl"><thead><tr><th>Role</th><th>Groups 1–4</th><th>Bench</th></tr></thead><tbody>
            ${ROLE_KEYS.map(r => html`<tr><td>${ROLES[r].icon} ${ROLES[r].label}</td><td>${counts(assigned, r)}</td><td>${counts(boss.groups.bench, r)}</td></tr>`)}
            <tr><td><b>Total</b></td><td><b>${assigned.length}</b></td><td><b>${boss.groups.bench.length}</b></td></tr></tbody></table></section>
        ${buffPanel(buffs, "Classes in groups 1–4 for this boss.")}
      </div>
      <p class="muted small">Group assignments are made in the Google Sheet; this page shows them as they are now.</p>`;
  }

  // ───────────────────────── page: logs ─────────────────────────
  function killCell(c) {
    if (!c || c.state === "none") return html`<span class="kc none">—</span>`;
    const pulls = c.pulls != null ? ` · ${c.pulls} pull${c.pulls === 1 ? "" : "s"}` : "";
    if (c.state === "killed") return html`<span class="kc killed">✅ ${c.date ? fmtKeyLong(c.date).replace(/^\w+, /, "") : "killed"}${pulls}</span>`;
    return html`<span class="kc progress">⚔️ ${c.best}% left${pulls}</span>`;
  }
  function pageLogs() {
    const P = S().logs.progress, R = S().logs.reports;
    if (!P) return empty("The Boss progress tab could not be read (or is empty).");
    const ti = Math.min(state.tier, P.tiers.length - 1), tier = P.tiers[ti];
    const cells = tier.bosses.flatMap(b => DIFFS.map(([k]) => b[k]));
    const pulls = cells.reduce((n, c) => n + (c.pulls || 0), 0);
    const open = tier.bosses.map(b => ({ name: b.name, c: b.mythic })).filter(x => x.c.state === "progress").sort((a, b) => a.c.best - b.c.best)[0];
    const mt = tier.tally.mythic, ht = tier.tally.heroic;
    const wclLink = code => (/^[A-Za-z0-9]+$/.test(code) ? `https://www.warcraftlogs.com/reports/${code}` : "#");
    const diffName = { 3: "Normal", 4: "Heroic", 5: "Mythic" };
    const noteParts = P.note.split("·").map(x => x.trim()).filter(Boolean);
    return html`
      ${P.tiers.length > 1 ? html`<div class="tabs">${P.tiers.map((t, i) => html`<button type="button" class="tab ${i === ti ? "on" : ""}" data-act="tier" data-v="${i}">${t.name}</button>`)}</div>` : ""}
      ${/⏳|not complete/i.test(P.note) ? html`<div class="banner warn">The Boss progress tab says its numbers are not complete yet: ${noteParts.slice(1).join(" · ").replace(/⏳\s*/g, "")}</div>` : ""}
      <div class="grid kpis">
        ${kpi("Mythic progress", `${mt[0]} / ${mt[1]}`, mt[1] ? pct(mt[0], mt[1]) + "%" : "", "good")}
        ${kpi("Heroic progress", `${ht[0]} / ${ht[1]}`, tier.tally.normal ? `Normal ${tier.tally.normal[0]} / ${tier.tally.normal[1]}` : "")}
        ${kpi("Best Mythic pull", open ? open.name : "–", open ? open.c.best + "% left" : "all Mythic bosses killed or not pulled")}
        ${kpi("Pulls this tier", pulls, "all difficulties")}
      </div>
      <section class="panel"><header class="ph"><h2>${tier.name}</h2><span class="muted small">Killed: first kill · pulls &nbsp;|&nbsp; In progress: boss health left · pulls</span></header>
        <div class="scroll"><table class="tbl"><thead><tr><th>#</th><th>Boss</th>${DIFFS.map(([, l]) => html`<th>${l}</th>`)}<th>Last pull</th></tr></thead><tbody>
        ${tier.bosses.map((b, i) => html`<tr><td>${i + 1}</td><td><b>${b.name}</b></td>${DIFFS.map(([k]) => html`<td>${killCell(b[k])}</td>`)}<td class="small">${b.lastPull ? fmtKeyLong(b.lastPull) : "–"}</td></tr>`)}
        </tbody></table></div></section>
      <section class="panel"><header class="ph"><h2>Recent reports</h2><span class="muted small">newest first, all tiers</span></header>
        ${R.length ? html`<div class="scroll"><table class="tbl"><thead><tr><th>Date</th><th>Difficulty</th><th>Duration</th><th>Pulls</th><th>Kills</th><th>Wipes</th><th>Report</th></tr></thead><tbody>
          ${R.slice(0, 8).map(r => html`<tr><td>${fmtDateLong(r.startTime)}</td><td>${diffName[r.difficulty] || "–"}</td><td>${fmtDur(r.durationMs)}</td><td>${r.pulls}</td><td>${r.kills}</td><td>${r.wipes}</td>
            <td><a href="${wclLink(r.code)}" target="_blank" rel="noopener noreferrer">open ↗</a></td></tr>`)}</tbody></table></div>` : html`<p class="muted">No reports in the WCL data tab.</p>`}</section>
      <p class="muted small">Boss progress last refreshed in the sheet: ${noteParts[0] || "unknown"}.</p>`;
  }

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
        <div class="brand"><div class="logo">${guild.slice(0, 1)}</div><div><h1>${guild}</h1><div class="sub">Raid dashboard</div></div></div>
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
  }

  function renderStatus() {
    const el = document.getElementById("status-info");
    if (!el) return;
    const s = S(), r = s.refreshed;
    const stale = r && !state.demo && s.now - r.ms > 26 * 3600 * 1000;
    el.innerHTML = html`
      ${r ? html`<span class="upd ${stale ? "stale" : ""}" title="When the sheet last refreshed its Monday / Wednesday / Attendance tabs. Read by this page at ${clock(state.loadedAt)}.">Sheet updated: ${r.label}</span>` : ""}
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
    onRender(fn) {
      if (typeof fn !== "function") return;
      hooks.push(fn);
      if (state.model && document.getElementById("page")) { try { fn(window.RaidApp); } catch (err) { console.error(err); } }
    },
  };

  // ───────────────────────── start ─────────────────────────
  async function start() {
    const link = document.getElementById("theme-css");
    if (link) link.href = withV(`themes/${encodeURIComponent(CFG.theme)}/theme.css`);
    try {
      const r = await fetch(withV(`themes/${encodeURIComponent(CFG.theme)}/theme.json`));
      if (r.ok) state.themeInfo = await r.json();
    } catch (e) { /* theme.json is optional */ }
    await resolveAccess();
    await load();
    if (CFG.refreshMinutes > 0) {
      setInterval(() => { if (!document.hidden && state.model) load(false); }, CFG.refreshMinutes * 60000);
    }
  }
  start();
})();
