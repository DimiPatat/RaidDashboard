/* Dashboard page module (read only). */
import { DIFFS, state, html, S, fmtKeyLong, fmtDateLong, fmtDur, pct, kpi, empty , dm, dowOf } from "../core.js?v=__BUILD__";

// ───────────────────────── page: logs ─────────────────────────
export function killCell(c) {
  if (!c || c.state === "none") return html`<span class="kc none">—</span>`;
  const pulls = c.pulls != null ? ` · ${c.pulls} pull${c.pulls === 1 ? "" : "s"}` : "";
  if (c.state === "killed") return html`<span class="kc killed">✅ ${c.date ? fmtKeyLong(c.date).replace(/^\w+, /, "") : "killed"}${pulls}</span>`;
  return html`<span class="kc progress">⚔️ ${c.best}% left${pulls}</span>`;
}
// ───────── progression curve (WCL data tab) ─────────
const DIFF_NAME = { 3: "Normal", 4: "Heroic", 5: "Mythic" };
const foldB = t => String(t || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
// one series per boss + difficulty: the nights up to and including the first kill (farm nights after that say little)
export function curveSeries(tier) {
  const curves = S().logs.curves || {};
  const inTier = new Set(tier ? tier.bosses.map(b => foldB(b.name)) : []);
  let list = Object.keys(curves).map(id => {
    const cut = id.lastIndexOf("|"), boss = id.slice(0, cut), diff = +id.slice(cut + 1);
    const all = curves[id], k = all.findIndex(n => n.kills > 0);
    const nights = k >= 0 ? all.slice(0, k + 1) : all;
    return { id, boss, diff, nights, killed: k >= 0 ? all[k] : null, pulls: nights.reduce((a, n) => a + n.pulls, 0), last: all[all.length - 1].key };
  }).filter(x => x.diff >= 3);
  const own = list.filter(x => inTier.has(foldB(x.boss)));
  if (own.length) list = own;
  return list.sort((a, b) => b.diff - a.diff || a.boss.localeCompare(b.boss));
}
export function curveChart(c) {
  const pts = c.nights;
  const W = 900, H = 270, L = 48, R = 36, T = 26, B = 44;
  const n = pts.length;
  const x = i => L + (n < 2 ? (W - L - R) / 2 : (i * (W - L - R)) / (n - 1));
  const y = v => T + ((100 - v) * (H - T - B)) / 100; // 100 % boss health at the top, a kill at the bottom
  const val = p => (p.kills > 0 ? 0 : p.best);
  const maxPulls = Math.max(1, ...pts.map(p => p.pulls));
  const bw = Math.min(36, (W - L - R) / Math.max(n, 1) * 0.5);
  const line = pts.map((p, i) => (val(p) == null ? null : `${x(i).toFixed(1)},${y(val(p)).toFixed(1)}`)).filter(Boolean).join(" ");
  const labelEvery = Math.ceil(n / 14);
  return html`<svg viewBox="0 0 ${W} ${H}" class="chart curve" role="img" aria-label="Best pull per raid night on ${c.boss} (${DIFF_NAME[c.diff]})">
    ${[100, 75, 50, 25, 0].map(v => html`<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="gl"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" class="gt">${v}%</text>`)}
    ${pts.map((p, i) => { const h = (p.pulls / maxPulls) * (H - T - B) * 0.32; return html`<rect x="${x(i) - bw / 2}" y="${y(0) - h}" width="${bw}" height="${h}" rx="3" class="pullbar"><title>${dm(p.key)}: ${p.pulls} pull${p.pulls === 1 ? "" : "s"}</title></rect>`; })}
    ${line ? html`<polyline points="${line}" class="ln"/>` : ""}
    ${pts.map((p, i) => val(p) == null ? "" : p.kills > 0
      ? html`<g class="killmark"><circle cx="${x(i)}" cy="${y(0)}" r="8"/><text x="${x(i)}" y="${y(0) + 4}" text-anchor="middle">✓</text><title>${dm(p.key)}: killed (${p.pulls} pulls that night)</title></g>`
      : html`<circle cx="${x(i)}" cy="${y(p.best)}" r="5" class="pt ${p.best <= 10 ? "good" : p.best <= 40 ? "warn" : "bad"}"><title>${dm(p.key)}: best ${p.best}% left · ${p.pulls} pulls</title></circle>
        <text x="${x(i)}" y="${y(p.best) - 10}" text-anchor="middle" class="gv">${p.best}%</text>`)}
    ${pts.map((p, i) => (i % labelEvery === 0 || i === n - 1) ? html`<text x="${x(i)}" y="${H - 22}" text-anchor="middle" class="gt">${dowOf(p.key)}</text><text x="${x(i)}" y="${H - 8}" text-anchor="middle" class="gt">${dm(p.key)}</text>` : "")}
  </svg>`;
}
export function curvePanel(tier, openName) {
  const list = curveSeries(tier);
  if (!list.length) return html`<section class="panel"><header class="ph"><h2>Progression curve</h2></header><p class="muted">No pulls in the WCL data tab for this tier.</p></section>`;
  // default: the Mythic boss the guild is working on, otherwise the newest series
  let cur = list.find(c => c.id === state.curve);
  if (!cur) cur = (openName && list.find(c => c.diff === 5 && foldB(c.boss) === foldB(openName))) || list.slice().sort((a, b) => (a.last < b.last ? 1 : -1))[0];
  const bests = cur.nights.filter(p => p.best != null && !p.kills).map(p => p.best);
  const first = bests[0], best = bests.length ? Math.min(...bests) : null;
  return html`<section class="panel">
    <header class="ph"><div><h2>Progression curve</h2><div class="muted small">Best pull per raid night (boss health left; lower is better) · bars = pulls that night · up to the first kill</div></div>
      <label class="small muted curve-pick">Boss <select id="curve-sel" aria-label="Boss for the progression curve">
        ${[5, 4, 3].filter(d => list.some(c => c.diff === d)).map(d => html`<optgroup label="${DIFF_NAME[d]}">${list.filter(c => c.diff === d).map(c => html`<option value="${c.id}" ${c.id === cur.id ? "selected" : ""}>${c.boss}${c.killed ? " ✓" : ""}</option>`)}</optgroup>`)}
      </select></label></header>
    <div class="curve-kpis small">
      <span><b>${cur.nights.length}</b> night${cur.nights.length === 1 ? "" : "s"}</span><span><b>${cur.pulls}</b> pulls</span>
      ${best != null ? html`<span>best <b class="good-t">${best}%</b></span>` : ""}
      ${first != null && best != null && bests.length > 1 ? html`<span>from ${first}% → ${best}% (<b>${(first - best).toFixed(1)}</b> points)</span>` : ""}
      ${cur.killed ? html`<span class="good-t">✓ killed ${dm(cur.killed.key)}</span>` : html`<span class="warn-t">not killed yet</span>`}
    </div>
    ${curveChart(cur)}
  </section>`;
}

export function pageLogs() {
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
    ${curvePanel(tier, open && open.name)}
    <section class="panel"><header class="ph"><h2>Recent reports</h2><span class="muted small">newest first, all tiers</span></header>
      ${R.length ? html`<div class="scroll"><table class="tbl"><thead><tr><th>Date</th><th>Difficulty</th><th>Duration</th><th>Pulls</th><th>Kills</th><th>Wipes</th><th>Report</th></tr></thead><tbody>
        ${R.slice(0, 8).map(r => html`<tr><td>${fmtDateLong(r.startTime)}</td><td>${diffName[r.difficulty] || "–"}</td><td>${fmtDur(r.durationMs)}</td><td>${r.pulls}</td><td>${r.kills}</td><td>${r.wipes}</td>
          <td><a href="${wclLink(r.code)}" target="_blank" rel="noopener noreferrer">open ↗</a></td></tr>`)}</tbody></table></div>` : html`<p class="muted">No reports in the WCL data tab.</p>`}</section>
    <p class="muted small">Boss progress last refreshed in the sheet: ${noteParts[0] || "unknown"}.</p>`;
}

