/* Dashboard page module (read only). */
import { state, html, S, dm, dowOf, pct, pctClass, rosterByName, nameSpan, attIdx, toggle, kpi, empty } from "../core.js?v=__BUILD__";

// ───────────────────────── page: attendance ─────────────────────────
export function lineChart(points) {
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

// Tiny trend line per raider: attendance over the last 3 nights at every night (0–100 %), oldest → newest
export function sparkline(bits) {
  if (bits.length < 2) return html`<span class="muted">–</span>`;
  const W = 76, H = 20, n = bits.length;
  const vals = bits.map((_, i) => { const w = bits.slice(Math.max(0, i - 2), i + 1); return w.reduce((a, b) => a + b, 0) / w.length; });
  const x = i => 2 + (i * (W - 4)) / (n - 1), y = v => 2 + (1 - v) * (H - 4);
  const pts = vals.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const last = vals[n - 1];
  return html`<svg class="spark" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Trend over the last nights: ${Math.round(last * 100)}% at the end">
    <line x1="2" x2="${W - 2}" y1="${y(0.6)}" y2="${y(0.6)}" class="sp-60"/><polyline points="${pts}" class="sp-ln"/>
    <circle cx="${x(n - 1)}" cy="${y(last)}" r="2.6" class="sp-pt ${last >= 0.75 ? "good" : last >= 0.5 ? "warn" : "bad"}"/></svg>`;
}
// current streak: +n = attended the last n nights, −n = missed the last n nights
export function streakOf(bits) {
  if (!bits.length) return 0;
  const last = bits[bits.length - 1]; let n = 0;
  for (let i = bits.length - 1; i >= 0 && bits[i] === last; i--) n++;
  return last ? n : -n;
}
const streakCell = s => (s > 0 ? html`<span class="streak good-t" title="Attended the last ${s} night${s === 1 ? "" : "s"}">▲ ${s}</span>`
  : s < 0 ? html`<span class="streak bad-t" title="Missed the last ${-s} night${s === -1 ? "" : "s"}">▼ ${-s}</span>` : html`<span class="muted">–</span>`);
const RISK = 60; // % — "at risk" below this (officers only)

export function pageAttendance() {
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
    const bits = idx.map(i => (r.cells[i] === "1" ? 1 : 0));
    return { name: r.name, cells: r.cells, a, p: pct(a, idx.length), bits, streak: streakOf(bits) };
  }).sort((a, b) => b.p - a.p || a.name.localeCompare(b.name));
  const avg = rows.length && idx.length ? Math.round(rows.reduce((n, r) => n + r.p, 0) / rows.length) : null;
  const rb = rosterByName();
  const left = A.upcomingLeftOut || [];
  // trials: attendance since their join date (all nights of the window from that day on)
  const trials = S().roster.filter(r => r.trial).map(r => {
    const since = idx.filter(i => !r.joined || A.events[i].key >= r.joined);
    const row = A.rows.find(x => x.name === r.name);
    const a = row ? since.reduce((n, i) => n + (row.cells[i] === "1" ? 1 : 0), 0) : 0;
    return { r, a, t: since.length, p: pct(a, since.length) };
  });
  const risk = state.officer && idx.length >= 3 ? rows.filter(r => r.p < RISK).sort((a, b) => a.p - b.p || a.name.localeCompare(b.name)) : [];
  const lastSeen = r => { for (let k = idx.length - 1; k >= 0; k--) if (r.bits[k]) return A.events[idx[k]].key; return null; };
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
    <div class="grid two">
      <section class="panel"><header class="ph"><h2>Trials</h2><span class="badge muted">${trials.length}</span></header>
        ${trials.length ? html`<div class="scroll"><table class="tbl"><thead><tr><th>Raider</th><th>Class</th><th>Joined</th><th>Since joining</th><th>%</th></tr></thead><tbody>
          ${trials.map(t => html`<tr><td>${nameSpan(t.r.name, t.r.class)}</td><td class="small muted">${t.r.classText || t.r.class || "–"}</td><td>${t.r.joined ? dm(t.r.joined) : "–"}</td>
            <td class="small">${t.t ? `${t.a} / ${t.t} nights` : "no raid night yet"}</td><td>${t.t ? html`<b class="${pctClass(t.p)}-t">${t.p}%</b>` : html`<span class="muted">–</span>`}</td></tr>`)}
          </tbody></table></div>` : html`<p class="muted small">No raiders marked as trial in the Roster tab.</p>`}
      </section>
      ${state.officer ? html`<section class="panel risk"><header class="ph"><h2>At risk · below ${RISK}%</h2><span class="badge ${risk.length ? "bad" : "good"}">${risk.length}</span></header>
        ${idx.length < 3 ? html`<p class="muted small">Needs at least 3 raid nights in the window.</p>`
          : risk.length ? html`<ul class="risklist">${risk.map(r => html`<li>${nameSpan(r.name, (rb[r.name] || {}).class)}
            <span class="small muted">${r.a}/${idx.length} · last attended ${lastSeen(r) ? dm(lastSeen(r)) : "–"}</span>${streakCell(r.streak)}<b class="${pctClass(r.p)}-t">${r.p}%</b></li>`)}</ul>`
          : html`<p class="good-t">Nobody below ${RISK}% 🎉</p>`}
        <p class="muted small">Only shown in the officer view.</p></section>` : ""}
    </div>
    <section class="panel"><header class="ph"><h2>Attendance per raid night</h2><div class="legend small"><span><i class="dot s-good"></i>attendance</span><span><i class="dot gold"></i>trend</span></div></header>${lineChart(perNight)}</section>
    <section class="panel"><header class="ph"><h2>Attendance per raider</h2><span class="muted small">Late and bench count as attended; absent, tentative and no response do not.</span></header>
      ${idx.length ? html`<div class="scroll heat"><table class="tbl heat-t"><thead><tr><th class="stick">Raider</th><th>%</th><th>Att.</th><th>Streak</th><th>Trend</th>
        ${idx.map(i => html`<th class="hd">${dowOf(A.events[i].key)}<br>${dm(A.events[i].key)}</th>`)}</tr></thead>
        <tbody>${rows.map(r => html`<tr><td class="stick">${nameSpan(r.name, (rb[r.name] || {}).class)}</td><td class="${pctClass(r.p)}-t"><b>${r.p}%</b></td><td class="small">${r.a}/${idx.length}</td><td>${streakCell(r.streak)}</td><td>${sparkline(r.bits)}</td>
          ${idx.map(i => r.cells[i] === "1" ? html`<td class="hm y">✓</td>` : html`<td class="hm n">✗</td>`)}</tr>`)}</tbody></table></div>` : html`<p class="muted">No raid nights in this window.</p>`}
      ${left.length ? html`<p class="muted small">The Attendance tab also lists ${left.length} upcoming night${left.length === 1 ? "" : "s"} (${left.map(dm).join(", ")}) and counts everybody who has not signed up yet as absent. The dashboard leaves them out, so its percentages can differ from the tab's.</p>` : ""}
    </section>`;
}

