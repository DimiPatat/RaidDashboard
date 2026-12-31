/* Dashboard page module (read only). */
import { ROLES, ROLE_KEYS, state, html, S, fmtKeyLong, fmtShort, pct, countdown, rosterByName, nameSpan, buffPanel , nextRaid, untilText, nowMs, clockIn, calStatus, dowOf } from "../core.js?v=__BUILD__";

// ───────────────────────── page: overview ─────────────────────────
// One card per raid night. The four role tiles are buttons: a click opens the list of raiders who signed up in that role.
export function nightCard(key) {
  const n = S().nights[key];
  const label = key === "monday" ? "Monday" : "Wednesday";
  if (!n) return html`<section class="panel night"><header class="ph"><h2>${label}</h2></header><p class="muted">No event found in the ${label} tab.</p></section>`;
  const total = n.rosterSize || 1, c = n.counts;
  const open = state.openRole[key];
  const roleTiles = ROLE_KEYS.map(r => html`<button type="button" class="tile ${open === r ? "on" : ""}" data-act="role" data-v="${key}:${r}" aria-expanded="${String(open === r)}" title="Show who signed up as ${ROLES[r].label.toLowerCase()}">
    <span class="tile-i">${ROLES[r].icon}</span><span class="tile-l">${ROLES[r].label}</span><span class="tile-v">${n.roleCounts[r] || 0}</span></button>`);
  const hint = [n.roleCounts.Late ? `${n.roleCounts.Late} late` : "", n.roleCounts.Bench ? `${n.roleCounts.Bench} bench` : "", "click a role to see who signed up"].filter(Boolean).join(" · ");

  // who answered Late / Tentative / Absent (a section only appears when someone gave that answer)
  const rbAll = rosterByName();
  const STATUS_LISTS = [["late", "🕐", "Late"], ["tentative", "❓", "Tentative"], ["absence", "🚫", "Absent"]];
  const statusLists = STATUS_LISTS.map(([kind, icon, title]) => {
    const who = n.signedUp.filter(s => s.kind === kind);
    if (!who.length) return "";
    return html`<div class="missing">
      <h3>${icon} ${title} (${who.length})</h3>
      <div class="chips">${who.map(s => html`<span class="chip" title="${s.at ? "responded " + fmtShort(s.at) : ""}">${nameSpan(s.name, (rbAll[s.name] || {}).class)}</span>`)}</div>
    </div>`;
  });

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
    ${statusLists}
    <div class="missing">
      <h3>❌ Not signed up (${n.missing.length})</h3>
      ${n.missing.length ? html`<div class="chips">${n.missing.map(nm => html`<span class="chip">${nameSpan(nm, (rosterByName()[nm] || {}).class)}</span>`)}</div>` : html`<p class="good-t">Everyone has responded 🎉</p>`}
    </div>
  </section>`;
}

// Raid buffs of one night, worked out by the sheet from who signed up for that night
export function nightBuffs(key) {
  const n = S().nights[key];
  const label = key === "monday" ? "Monday" : "Wednesday";
  if (!n) return html`<section class="panel"><header class="ph"><h2>Raid buffs · ${label}</h2></header><p class="muted">No event found in the ${label} tab.</p></section>`;
  return buffPanel(n.buffs, `Based on who has signed up for ${n.title} (${fmtKeyLong(n.dateKey)}): Tank / Healer / Melee / Ranged only.`, `Raid buffs · ${label}`);
}

// Big "next raid in 2d 4h" panel. The countdown text is updated every 30 s by main.js (elements with data-until / data-live).
export function nextRaidPanel() {
  const nr = nextRaid();
  if (!nr) return html`<section class="panel nextraid"><div class="nr-l">Next raid</div><div class="nr-big muted">No raid night planned in the calendar window</div></section>`;
  const d = nr.day, st = calStatus(d);
  const when = nr.start ? `${fmtKeyLong(d.key)} · ${clockIn(nr.start)}–${clockIn(nr.end)}` : fmtKeyLong(d.key);
  const n = Object.values(S().nights).find(x => x && x.dateKey === d.key);
  const big = !nr.start ? html`<span>${countdown(d.key)}</span>`
    : nr.live ? html`<span class="good-t">Raid in progress</span> <span class="nr-sub" data-until="${nr.end}" data-prefix="ends in ">ends in ${untilText(nr.end - nowMs())}</span>`
    : html`<span data-until="${nr.start}" data-prefix="">${untilText(nr.start - nowMs())}</span>`;
  return html`<section class="panel nextraid ${nr.live ? "live" : ""}" aria-live="off">
    <div class="nr-main">
      <div class="nr-l">${nr.live ? "Now" : "Next raid in"}</div>
      <div class="nr-big">${big}</div>
      <div class="nr-when">${d.title || n && n.title || dowOf(d.key) + " raid"} · ${when}</div>
    </div>
    <div class="nr-side">
      <span class="badge ${st.cls === "c-posted" ? "good" : st.cls === "c-plan" ? "warn" : "muted"}">${st.label}</span>
      ${n ? html`<div class="small"><b class="good-t">${n.counts.attending}</b> signed up · <b class="bad-t">${n.counts.none}</b> no response</div>` : ""}
      ${nr.start ? "" : html`<div class="small muted">Set <code>raidTimes</code> in config.js for an exact countdown.</div>`}
    </div>
  </section>`;
}

export function pageOverview() {
  return html`
    ${nextRaidPanel()}
    <div class="grid two">${nightCard("monday")}${nightCard("wednesday")}</div>
    <div class="grid two">${nightBuffs("monday")}${nightBuffs("wednesday")}</div>`;
}
