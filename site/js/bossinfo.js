/* Boss info card on the Groups page.
 *
 * Add-on: it does not change app.js. When the boss buttons of the Groups page are on screen, it puts one card under them
 * for the selected boss: portrait, progress per difficulty (Boss progress tab), links (guide, video, healer CD plan for
 * the selected raid night) and short tips per role + key mechanics (Boss info tab).
 *
 * Read only: it sends two GET requests to the Google Sheets API ('Boss info'!A:L and 'Boss progress'!A:E), when the
 * page opens, when ⟳ is pressed and every refreshMinutes. It never writes anything.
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

  const C = window.DASHBOARD_CONFIG || {};
  const TABS = Object.assign({ bossInfo: "Boss info", bossProgress: "Boss progress" }, C.tabs || {});
  const params = new URLSearchParams(location.search);
  const DEMO = !!C.demo || params.has("demo") || !C.sheetId || !C.apiKey;
  const DIR = "img/bosses/";

  // ───────── names ─────────
  const fold = t => String(t == null ? "" : t).normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/['’`´]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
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

  // ───────── portrait (same rules as js/bosses.js) ─────────
  const BUILTIN = [
    [/\bnekzali\b|\bsoulcoiler\b/, "nekzali.jpg"],
    [/\bentombed\b|\bsentinels?\b/, "entombed-sentinels.jpg"],
    [/\bexplorers?\b/, "lost-explorers.jpg"],
    [/\bvashnik\b/, "vashnik.jpg"],
    [/\bsszorak\b/, "sszorak.jpg"],
    [/\btwin ?fangs?\b|\bvexhul\b|\bithraz\b/, "twin-fangs.jpg"],
    [/\bcoiled alt[ae]r\b|\bzuljan\b|\bmalacrass\b/, "coiled-altar.jpg"],
    [/\bula ?tek\b/, "ulatek.jpg"],
  ];
  const overrides = new Map(Object.keys(C.bossImages || {}).map(k => [fold(k), String(C.bossImages[k])]));
  function pictureFor(name) {
    const key = fold(name);
    if (!key) return null;
    let src = overrides.get(key);
    if (!src) { const hit = BUILTIN.find(([re]) => re.test(key)); if (hit) src = DIR + hit[1]; }
    return src || DIR + key.replace(/ /g, "-") + ".jpg";
  }

  // ───────── links: only absolute https:// addresses ─────────
  function safeUrl(text) {
    const t = String(text || "").trim();
    if (!t) return null;
    try { const u = new URL(t); return u.protocol === "https:" ? u.href : null; } catch (e) { return null; }
  }

  // ───────── reading the sheet ─────────
  const data = { info: [], progress: [], infoState: DEMO ? "demo" : "loading", progressState: DEMO ? "demo" : "loading" };

  async function getRange(tab, span) {
    const base = (C.apiBase || "https://sheets.googleapis.com").replace(/\/+$/, "");
    const range = encodeURIComponent(`'${String(tab).replace(/'/g, "''")}'!${span}`);
    const url = `${base}/v4/spreadsheets/${encodeURIComponent(C.sheetId)}/values/${range}` +
      `?key=${encodeURIComponent(C.apiKey)}&valueRenderOption=FORMATTED_VALUE&majorDimension=ROWS`;
    const res = await fetch(url, { method: "GET", cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const body = await res.json();
    return body.values || [];
  }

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
    if (!rows.length) return [];
    const hdr = rows[0].map(fold);
    const col = {};
    Object.keys(HEAD).forEach(k => { const i = hdr.findIndex(h => HEAD[k].indexOf(h) >= 0); col[k] = i; });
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
  // Boss progress: one table per tier, header row "Boss | Normal | Heroic | Mythic | Last pull", one row per boss
  function cellState(text) {
    const t = String(text || "").trim();
    if (!t || /^[—–-]$/.test(t)) return { state: "none", text: "—" };
    const pulls = (t.match(/(\d+)\s+pulls?/i) || [])[1];
    const best = (t.match(/best\s+([\d.,]+)\s*%/i) || [])[1];
    const date = (t.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/) || []);
    if (best) return { state: "progress", text: `${best}% left${pulls ? " · " + pulls + " pulls" : ""}` };
    if (/✅|kill/i.test(t) || date[0]) return { state: "killed", text: `${date[0] ? date[1].padStart(2, "0") + "/" + date[2].padStart(2, "0") : "killed"}${pulls ? " · " + pulls + " pulls" : ""}` };
    return { state: "none", text: t };
  }
  function parseProgress(rows) {
    const out = [];
    let inTable = false, tier = "";
    rows.forEach(row => {
      const a = String(row[0] == null ? "" : row[0]).trim();
      if (/\bN\s*\d+\/\d+/.test(row.join(" "))) { tier = a; inTable = false; return; }
      if (fold(a) === "boss" && fold(row[1]) === "normal") { inTable = true; return; }
      if (!a) { inTable = false; return; }
      if (inTable) out.push({ name: a, tier, normal: cellState(row[1]), heroic: cellState(row[2]), mythic: cellState(row[3]), lastPull: String(row[4] || "").trim() });
    });
    return out;
  }

  let loading = null;
  function load() {
    if (DEMO) return Promise.resolve();
    if (loading) return loading;
    loading = Promise.all([
      getRange(TABS.bossInfo, "A:L").then(r => { data.info = parseInfo(r); data.infoState = "ok"; })
        .catch(() => { data.info = []; data.infoState = "missing"; }),
      getRange(TABS.bossProgress, "A:E").then(r => { data.progress = parseProgress(r); data.progressState = "ok"; })
        .catch(() => { data.progress = []; data.progressState = "missing"; }),
    ]).then(() => { loading = null; redraw(); });
    return loading;
  }

  // ───────── drawing (DOM nodes only; text from the sheet is never parsed as HTML) ─────────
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

  function buildCard(bossName, night) {
    const info = match(data.info, bossName);
    const prog = match(data.progress, bossName);
    const title = (prog && prog.name) || (info && info.name) || bossName;

    const card = el("section", "panel bossinfo");
    card.id = "boss-info";
    card.dataset.key = night + "|" + bossName + "|" + data.infoState + data.progressState;
    card.setAttribute("aria-label", "Boss info: " + title);

    // portrait
    const pic = el("div", "bi-pic");
    const src = pictureFor(title) || pictureFor(bossName);
    if (src) {
      const img = el("img"); img.alt = ""; img.src = src; img.width = 112; img.height = 112;
      img.addEventListener("error", () => { pic.textContent = title.replace(/^the\s+/i, "").charAt(0).toUpperCase(); pic.classList.add("fallback"); });
      pic.appendChild(img);
    }
    card.appendChild(pic);

    const body = el("div", "bi-body");
    const head = el("div", "bi-head");
    const h = el("h2", "", title);
    head.appendChild(h);
    if (prog && prog.tier) head.appendChild(el("span", "muted small", prog.tier.replace(/\s{2,}.*$/, "")));
    body.appendChild(head);

    // progress pills
    if (prog) {
      const pills = el("div", "bi-prog");
      [["N", "Normal", prog.normal], ["H", "Heroic", prog.heroic], ["M", "Mythic", prog.mythic]].forEach(([s, l, c]) => {
        const p = el("span", "kc " + c.state);
        p.title = l + ": " + (c.state === "killed" ? "killed " : c.state === "progress" ? "in progress, " : "") + c.text;
        p.appendChild(el("b", "", s + " "));
        p.appendChild(document.createTextNode((c.state === "killed" ? "✅ " : c.state === "progress" ? "⚔️ " : "") + c.text));
        pills.appendChild(p);
      });
      if (prog.lastPull) pills.appendChild(el("span", "muted small", "last pull " + prog.lastPull));
      body.appendChild(pills);
    }

    // buttons
    const btns = el("div", "bi-links");
    const cd = info && (info.cd[night] || info.cd.any);
    if (cd) btns.appendChild(link(cd, "bi-btn cd", "💚 Healer CD plan ↗", `Healer cooldown plan for ${title} (${NIGHT_LABEL[night] || night})`));
    else if (info) btns.appendChild(el("span", "bi-btn off", "💚 No CD plan for " + (NIGHT_LABEL[night] || "this night") + " yet"));
    if (info && info.guide) btns.appendChild(link(info.guide, "bi-btn", "📖 Guide ↗", "Boss guide for " + title));
    if (info && info.video) btns.appendChild(link(info.video, "bi-btn", "▶ Video ↗", "Video guide for " + title));
    if (btns.childNodes.length) body.appendChild(btns);

    // tips per role
    if (info) {
      const roles = [["🛡️ Tanks", info.tanks], ["💚 Healers", info.healers], ["⚔️ DPS", info.dps]].filter(r => r[1].length);
      if (roles.length) {
        const grid = el("div", "bi-roles");
        roles.forEach(([label, list]) => {
          const col = el("div", "bi-role");
          col.appendChild(el("h3", "", label));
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

    // nothing (yet) for this boss
    let hint = "";
    if (data.infoState === "demo") hint = "Demo data: the boss info is read from the Boss info tab of the real sheet.";
    else if (data.infoState === "loading") hint = "Reading the Boss info tab…";
    else if (data.infoState === "missing") hint = `No "${TABS.bossInfo}" tab found in the sheet: add it to show tactics and the CD plan button.`;
    else if (!info) hint = `No row for this boss in the ${TABS.bossInfo} tab yet (name in the Groups tab: "${bossName}").`;
    if (hint) body.appendChild(el("p", "muted small bi-hint", hint));

    card.appendChild(body);
    return card;
  }

  // ───────── placing the card ─────────
  function selected() {
    const btn = document.querySelector('.tabs .tab[data-act="boss"].on');
    if (!btn) return null;
    const bn = btn.querySelector(".bn");
    const name = (bn ? bn.textContent : btn.textContent).trim();
    const nb = document.querySelector('[data-act="night"].on');
    return { tabs: btn.closest(".tabs"), name, night: nb ? nb.dataset.v : "monday" };
  }
  function place() {
    const s = selected();
    const old = document.getElementById("boss-info");
    if (!s || !s.name) { if (old) old.remove(); return; }
    const key = s.night + "|" + s.name + "|" + data.infoState + data.progressState;
    if (old && old.dataset.key === key && old.previousElementSibling === s.tabs) return;
    if (old) old.remove();
    s.tabs.insertAdjacentElement("afterend", buildCard(s.name, s.night));
  }
  function redraw() { const old = document.getElementById("boss-info"); if (old) old.remove(); place(); }

  function start() {
    place();
    new MutationObserver(place).observe(document.body, { childList: true, subtree: true });
    load();
    document.addEventListener("click", e => { if (e.target.closest('[data-act="reload"]')) setTimeout(load, 0); });
    const every = Number(C.refreshMinutes == null ? 10 : C.refreshMinutes);
    if (every > 0 && !DEMO) setInterval(() => { if (!document.hidden) load(); }, every * 60000);
  }
  if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);

  window.RaidBossInfo = { match, parseInfo, parseProgress, cellState, safeUrl }; // for testing
})();
