/* Boss info card on the Groups page.
 *
 * Add-on: app.js calls it after every redraw (RaidApp.onRender). Under the boss buttons it puts one card for the selected
 * boss: portrait (js/bossart.js), progress per difficulty (Boss progress tab), links (guide, video, healer CD plan for the
 * selected raid night) and short tips per role + key mechanics (Boss info tab).
 *
 * Read only, and no requests of its own: both tabs come with the dashboard's single read of the sheet (js/sheet.js) and
 * Boss progress is the same data the Logs page shows (js/model.js parses it once).
 *
 * Boss info tab (row 1 = headers, columns found by name, any order; empty cells are simply not shown):
 *   Boss | Guide | Video | CD plan Mon | CD plan Wed | CD plan | Tanks | Healers | DPS | Mechanics | Notes
 *   - Boss: preferably the name exactly as in the Boss progress tab ("The Coiled Altar").
 *   - Guide / Video / CD plan …: full https:// links. "CD plan Mon/Wed" wins over "CD plan" for that night.
 *   - Tanks / Healers / DPS / Notes: one tip per line (Alt+Enter in the cell).
 *   - Mechanics: comma separated.
 * Boss names are matched loosely: capitals, accents, apostrophes and a leading "The" do not matter, a short name matches
 * the long one ("Vashnik" → "Vashnik the Malignant") and small typos are forgiven ("Coiled Alter" → "The Coiled Altar").
 */
(function () {
  "use strict";

  const App = window.RaidApp, Art = window.RaidBossArt;
  if (!App || !Art) { console.error("bossinfo.js: load it after js/bossart.js and js/app.js"); return; }
  const TAB = (App.config.tabs && App.config.tabs.bossInfo) || "Boss info";

  // ───────── names ─────────
  const fold = Art.fold;
  const core = t => fold(t).replace(/^the /, "");

  function distance(a, b) { // Levenshtein, small strings only
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  }
  // best entry of `list` (objects with .name) for `name`: exact → word prefix → max 2 typos (names of 6+ letters)
  function match(list, name) {
    const k = core(name);
    if (!k) return null;
    let hit = list.find(x => core(x.name) === k);
    if (hit) return hit;
    hit = list.find(x => { const o = core(x.name); return o.startsWith(k + " ") || k.startsWith(o + " "); });
    if (hit) return hit;
    if (k.length < 6) return null;
    let best = null, bd = 3;
    list.forEach(x => { const dd = distance(k, core(x.name)); if (dd < bd) { bd = dd; best = x; } });
    return best;
  }

  // ───────── links: only absolute https:// addresses ─────────
  function safeUrl(text) {
    const t = String(text == null ? "" : text).trim();
    if (!t) return null;
    try { const u = new URL(t); return u.protocol === "https:" ? u.href : null; } catch (e) { return null; }
  }

  // ───────── Boss info tab ─────────
  const HEAD = {
    boss: ["boss", "name", "boss name"],
    guide: ["guide", "mythic trap", "mythictrap", "strategy"],
    video: ["video", "youtube"],
    cdMon: ["cd plan mon", "cd plan monday", "cd mon", "cd monday"],
    cdWed: ["cd plan wed", "cd plan wednesday", "cd wed", "cd wednesday"],
    cd: ["cd plan", "cd planner", "cooldowns", "healer cds", "cd"],
    tanks: ["tanks", "tank"], healers: ["healers", "healer"], dps: ["dps", "damage"],
    mechanics: ["mechanics", "key mechanics"], notes: ["notes", "note", "raid lead", "rl notes"],
  };
  function parseInfo(rows) {
    if (!rows || !rows.length) return [];
    const hdr = rows[0].map(fold);
    const col = {};
    Object.keys(HEAD).forEach(k => { col[k] = hdr.findIndex(h => HEAD[k].indexOf(h) >= 0); });
    if (col.boss < 0) col.boss = 0;
    const get = (row, k) => (col[k] >= 0 ? String(row[col[k]] == null ? "" : row[col[k]]).trim() : "");
    const lines = t => t.split(/\r?\n/).map(s => s.replace(/^[-•*]\s*/, "").trim()).filter(Boolean);
    return rows.slice(1).map(row => ({
      name: get(row, "boss"),
      guide: safeUrl(get(row, "guide")), video: safeUrl(get(row, "video")),
      cd: { monday: safeUrl(get(row, "cdMon")), wednesday: safeUrl(get(row, "cdWed")), any: safeUrl(get(row, "cd")) },
      tanks: lines(get(row, "tanks")), healers: lines(get(row, "healers")), dps: lines(get(row, "dps")),
      mechanics: get(row, "mechanics").split(/[,;\n]/).map(s => s.trim()).filter(Boolean),
      notes: lines(get(row, "notes")),
    })).filter(r => r.name);
  }

  // parsed once per read of the sheet
  const cache = new WeakMap();
  function dataFor(model) {
    if (cache.has(model)) return cache.get(model);
    const bi = model.bossInfo || { found: false, rows: [] };
    const P = model.logs && model.logs.progress;
    const d = {
      found: !!bi.found,
      info: parseInfo(bi.rows),
      progress: P ? P.tiers.flatMap(t => t.bosses.map(b => Object.assign({ tier: t.name }, b))) : [],
    };
    cache.set(model, d);
    return d;
  }

  // ───────── drawing (DOM nodes only; text from the sheet is never parsed as HTML) ─────────
  const dm = key => `${key.slice(8, 10)}/${key.slice(5, 7)}`;
  const dmy = key => `${dm(key)}/${key.slice(0, 4)}`;
  function cellText(c) { // a cell of the Boss progress tab as parsed by js/model.js
    const pulls = c.pulls != null ? ` · ${c.pulls} pull${c.pulls === 1 ? "" : "s"}` : "";
    if (c.state === "killed") return { icon: "✅ ", text: (c.date ? dm(c.date) : "killed") + pulls, title: "killed " };
    if (c.state === "progress") return { icon: "⚔️ ", text: `${c.best}% left${pulls}`, title: "in progress, " };
    return { icon: "", text: "—", title: "" };
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function link(href, cls, label, title) {
    const a = el("a", cls, label);
    a.href = href; a.target = "_blank"; a.rel = "noopener noreferrer";
    if (title) { a.title = title; a.setAttribute("aria-label", title + " (opens in a new tab)"); }
    return a;
  }
  const NIGHT_LABEL = { monday: "Monday", wednesday: "Wednesday" };
  // puts the role's SVG icon (fixed markup from app.js, nothing from the sheet) in front of the element's text
  function withIcon(node, role) {
    const svg = App.roleIcon(role);
    if (svg) { const t = document.createElement("template"); t.innerHTML = svg; node.prepend(t.content); }
    return node;
  }

  function buildCard(d, bossName, night) {
    const info = match(d.info, bossName);
    const prog = match(d.progress, bossName);
    const title = (prog && prog.name) || (info && info.name) || bossName;

    const card = el("section", "panel bossinfo");
    card.id = "boss-info";
    card.setAttribute("aria-label", "Boss info: " + title);
    card.appendChild(Art.portrait(title, { tag: "div", cls: "bi-pic", size: 112 }));

    const body = el("div", "bi-body");
    const head = el("div", "bi-head");
    head.appendChild(el("h2", "", title));
    if (prog && prog.tier) head.appendChild(el("span", "muted small", prog.tier));
    body.appendChild(head);

    if (prog) {
      const pills = el("div", "bi-prog");
      [["N", "Normal", prog.normal], ["H", "Heroic", prog.heroic], ["M", "Mythic", prog.mythic]].forEach(([s, l, c]) => {
        const t = cellText(c || { state: "none" });
        const p = el("span", "kc " + ((c && c.state) || "none"));
        p.title = l + ": " + t.title + t.text;
        p.appendChild(el("b", "", s + " "));
        p.appendChild(document.createTextNode(t.icon + t.text));
        pills.appendChild(p);
      });
      if (prog.lastPull) pills.appendChild(el("span", "muted small", "last pull " + dmy(prog.lastPull)));
      body.appendChild(pills);
    }

    const btns = el("div", "bi-links");
    const cd = info && (info.cd[night] || info.cd.any);
    if (cd) btns.appendChild(withIcon(link(cd, "bi-btn cd", "Healer CD plan ↗", `Healer cooldown plan for ${title} (${NIGHT_LABEL[night] || night})`), "Healer"));
    else if (info) btns.appendChild(withIcon(el("span", "bi-btn off", "No CD plan for " + (NIGHT_LABEL[night] || "this night") + " yet"), "Healer"));
    if (info && info.guide) btns.appendChild(link(info.guide, "bi-btn", "📖 Guide ↗", "Boss guide for " + title));
    if (info && info.video) btns.appendChild(link(info.video, "bi-btn", "▶ Video ↗", "Video guide for " + title));
    if (btns.childNodes.length) body.appendChild(btns);

    if (info) {
      const roles = [["Tank", "Tanks", info.tanks], ["Healer", "Healers", info.healers], ["Melee", "DPS", info.dps]].filter(r => r[2].length);
      if (roles.length) {
        const grid = el("div", "bi-roles");
        roles.forEach(([role, label, list]) => {
          const col = el("div", "bi-role");
          col.appendChild(withIcon(el("h3", "", " " + label), role));
          const ul = el("ul");
          list.forEach(t => ul.appendChild(el("li", "", t)));
          col.appendChild(ul);
          grid.appendChild(col);
        });
        body.appendChild(grid);
      }
      if (info.mechanics.length) {
        const m = el("div", "bi-mech");
        m.appendChild(el("span", "muted small", "Key mechanics"));
        info.mechanics.forEach(t => m.appendChild(el("span", "bi-chip", t)));
        body.appendChild(m);
      }
      if (info.notes.length) {
        const n = el("div", "bi-notes");
        info.notes.forEach(t => n.appendChild(el("p", "", "📌 " + t)));
        body.appendChild(n);
      }
    }

    let hint = "";
    if (!d.found) hint = App.demo
      ? "Demo data: the tactics and the CD plan button come from the Boss info tab of the real sheet."
      : `No "${TAB}" tab found in the sheet: add it to show tactics and the CD plan button (then reload the page).`;
    else if (!info) hint = `No row for this boss in the ${TAB} tab yet (name in the Groups tab: "${bossName}").`;
    if (hint) body.appendChild(el("p", "muted small bi-hint", hint));

    card.appendChild(body);
    return card;
  }

  // ───────── placing the card (after every redraw of the Groups page) ─────────
  function place(app) {
    if (app.page !== "groups" || !app.model) return;
    const first = document.querySelector('#page .tabs .tab[data-act="boss"]');
    if (!first) return;
    const n = app.model.nights[app.night];
    const bosses = n && n.groups ? n.groups.bosses : [];
    if (!bosses.length) return;
    const boss = bosses[Math.min(app.bossIndex, bosses.length - 1)];
    const old = document.getElementById("boss-info");
    if (old) old.remove();
    first.closest(".tabs").insertAdjacentElement("afterend", buildCard(dataFor(app.model), boss.name, app.night));
  }

  App.onRender(place);
  window.RaidBossInfo = { match, parseInfo, safeUrl }; // for testing
})();
