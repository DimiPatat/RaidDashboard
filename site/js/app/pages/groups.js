/* Dashboard page module (read only). */
import { NIGHTS, ROLES, ROLE_KEYS, GROUPS, state, html, S, fmtKeyLong, nameSpan, roleIcon, toggle, empty, buffPanel } from "../core.js?v=__BUILD__";

// ───────────────────────── page: groups ─────────────────────────
export function pageGroups() {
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

