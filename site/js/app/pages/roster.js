/* Dashboard page module (read only). */
import { ROLES, ROLE_KEYS, MAX_CHIPS, state, html, S, dm, fmtShort, pctClass, classColor, roleIcon, attendanceStats, fold, raiderIoCell, toggle, kpi, empty, buffPanel , roleLabel } from "../core.js?v=__BUILD__";

// ───────────────────────── page: roster ─────────────────────────
export const emptyStat = { mon: { p: 0, t: 0 }, wed: { p: 0, t: 0 }, all: { p: 0, t: 0 } };
export const allAlts = () => S().roster.flatMap(r => r.alts || []);
export const hasAlts = () => S().roster.some(r => (r.alts || []).length > 0);
export const wideMode = () => state.rosterMode === "all";
export const searchQuery = () => fold(state.rosterSearch);
export const altMatchesSearch = a => { const q = searchQuery(); return !!q && fold([a.name, a.class || a.classText, a.spec].join(" ")).includes(q); };

export function rosterRows() {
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
export function altChip(a) {
  const hit = altMatchesSearch(a) || (wideMode() && state.rosterRole !== "all" && a.role === state.rosterRole);
  const tip = [a.class || a.classText, a.spec, a.role].filter(Boolean).join(" · ");
  return html`<span class="achip ${hit ? "hit" : ""}" title="${tip}"><i class="adot" style="background:${classColor(a.class)}"></i>${a.name}</span>`;
}
export function altCard(a) {
  const sub = [a.class || a.classText, a.spec].filter(Boolean).join(" · ");
  const more = [a.realm, a.note].filter(Boolean).join(" · ");
  return html`<div class="altcard">
    <div class="altcard-h"><span class="pname" style="color:${classColor(a.class)}">${a.name}</span>${raiderIoCell(a.name, a.realm)}</div>
    <div class="small">${roleIcon(a.role)} ${a.role || a.roleText || "no role"}${sub ? " · " + sub : ""}</div>
    ${more ? html`<div class="small muted">${more}</div>` : ""}
  </div>`;
}

export const altsLabel = (open, n, name) => `${open ? "Hide" : "Show"} the ${n} alt${n === 1 ? "" : "s"} of ${name}`;
export const altRowHtml = (r, cols) => html`<tr class="altrow"><td colspan="${cols}"><div class="altpanel"><h3>Alts of ${r.name} (${r.alts.length})</h3><div class="altcards">${r.alts.map(altCard)}</div></div></td></tr>`;

export function rosterTable() {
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
      <td class="rio-td">${raiderIoCell(r.charName, r.realm)}</td>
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

export function pageRoster() {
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
      ${ROLE_KEYS.map(r => kpi(roleLabel(r), countMains(r)))}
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
          ${toggle("rrole", [["all", `All (${roster.length})`], ...ROLE_KEYS.map(r => [r, html`${ROLES[r].icon} ${countChip(r)}`, ROLES[r].label])], state.rosterRole)}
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

