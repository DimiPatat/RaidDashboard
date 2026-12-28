/* Dashboard page module (read only). */
import { html, S, todayKey, dm, raidDays, upcomingPanel, calStatus } from "../core.js?v=__BUILD__";

// ───────────────────────── page: calendar ─────────────────────────
// consecutive skipped raid nights (no un-skipped raid night in between) form one break
export function breaks() {
  const list = []; let cur = null;
  raidDays().forEach(d => {
    if (d.skipped) { if (!cur) { cur = { from: d.key, to: d.key, n: 0, note: d.note }; list.push(cur); } cur.to = d.key; cur.n++; if (!cur.note) cur.note = d.note; } else cur = null;
  });
  return list.filter(b => b.to >= todayKey());
}

export function pageCalendar() {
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

