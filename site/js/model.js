/* Raid dashboard — turns the raw tab grids of the Google Sheet into what the pages show.
 *
 * Pure functions, no network, no DOM: RaidModel.build(tabs, options) → model.
 * `tabs` maps a tab name to its rows (array of arrays), exactly as the Google Sheets API returns them with
 * valueRenderOption=UNFORMATTED_VALUE and dateTimeRenderOption=SERIAL_NUMBER:
 *   text → string · numbers → number · dates / times → serial number · checkboxes → boolean · empty → "".
 *
 * Every parser looks for its content by labels ("Status", "Buff", "BOSS" bar …) instead of fixed row numbers,
 * so a row more or less in the sheet does not break the dashboard.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.RaidModel = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const DAY_MS = 86400000;
  const CLASSES = ["Death Knight", "Demon Hunter", "Druid", "Evoker", "Hunter", "Mage", "Monk", "Paladin", "Priest", "Rogue", "Shaman", "Warlock", "Warrior"];
  const ROLE_KEYS = ["Tank", "Healer", "Melee", "Ranged"];
  const NIGHT_BY_ABBR = { mon: "monday", wed: "wednesday" };
  const DEFAULT_TAB_NAMES = {
    monday: "Monday", wednesday: "Wednesday", attendance: "Attendance", calendar: "Calendar", skip: "Skip dates",
    mondayGroups: "Monday Groups", wednesdayGroups: "Wednesday Groups", bossProgress: "Boss progress", wcl: "WCL data", roster: "Roster", alts: "Alts", bossInfo: "Boss info",
  };

  // ───────────────────────── small helpers ─────────────────────────
  const str = v => (v == null ? "" : String(v).trim());
  const pad2 = n => String(n).padStart(2, "0");
  const cell = (rows, r, c) => { const row = rows && rows[r]; const v = row ? row[c] : ""; return v == null ? "" : v; };
  const isNum = v => typeof v === "number" && Number.isFinite(v);
  const isBool = v => typeof v === "boolean" || v === "TRUE" || v === "FALSE";
  const truthy = v => v === true || v === "TRUE";
  // names compared without accents / capitals / stray spaces ("Mikkøl" = "mikkol")
  const foldName = t => String(t == null ? "" : t).trim().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/ø/gi, "o").replace(/æ/gi, "ae").replace(/ß/g, "ss").replace(/ł/gi, "l").replace(/[đð]/gi, "d").toLowerCase();

  // ───────────────────────── dates and time zones ─────────────────────────
  // Spreadsheet serial (days since 1899-12-30) → wall-clock parts, exactly as written in the sheet.
  function serialToParts(serial) {
    const d = new Date(Math.round((serial - 25569) * DAY_MS / 1000) * 1000);
    return { y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds() };
  }
  const keyOf = p => `${p.y}-${pad2(p.mo)}-${pad2(p.d)}`;
  const keyFromDmy = (d, m, y) => `${y}-${pad2(m)}-${pad2(d)}`;
  const keyMs = key => Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10));
  const msKey = ms => new Date(ms).toISOString().slice(0, 10);
  const shiftKey = (key, days) => msKey(keyMs(key) + days * DAY_MS);
  const dowOfKey = key => new Date(keyMs(key)).getUTCDay(); // 0 = Sunday

  const dtfCache = {};
  function parts(utcMs, tz) {
    const f = dtfCache[tz] || (dtfCache[tz] = new Intl.DateTimeFormat("en-GB", {
      timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    }));
    const o = {};
    f.formatToParts(new Date(utcMs)).forEach(p => { o[p.type] = p.value; });
    return { y: +o.year, mo: +o.month, d: +o.day, h: +o.hour, mi: +o.minute, s: +o.second };
  }
  const dayKeyIn = (utcMs, tz) => keyOf(parts(utcMs, tz));
  function offsetMs(utcMs, tz) {
    const p = parts(utcMs, tz);
    return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - Math.floor(utcMs / 1000) * 1000;
  }
  // Wall-clock time in `tz` → real instant (handles daylight saving)
  function wallToUtc(p, tz) {
    const guess = Date.UTC(p.y, p.mo - 1, p.d, p.h || 0, p.mi || 0, p.s || 0);
    let utc = guess - offsetMs(guess, tz);
    const again = guess - offsetMs(utc, tz);
    return again === utc ? utc : again;
  }
  const serialToUtc = (serial, tz) => wallToUtc(serialToParts(serial), tz);
  // "23/12/2026 17:44:06" (anywhere in a text) → instant
  function parseStamp(text, tz) {
    const m = str(text).match(/(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
    if (!m) return null;
    return wallToUtc({ y: +m[3], mo: +m[2], d: +m[1], h: +(m[4] || 0), mi: +(m[5] || 0), s: +(m[6] || 0) }, tz);
  }
  // a date typed or formatted in a cell → yyyy-MM-dd
  function dateCellKey(v) {
    if (isNum(v)) return keyOf(serialToParts(v));
    const t = str(v);
    let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return keyFromDmy(m[3], m[2], m[1]);
    m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    return m ? keyFromDmy(m[1], m[2], m[3]) : null;
  }

  // ───────────────────────── labels → values ─────────────────────────
  function normClass(text) {
    const t = str(text).toLowerCase();
    return CLASSES.find(c => t.startsWith(c.toLowerCase())) || "";
  }
  function roleOf(text) {
    const t = str(text);
    if (/tank/i.test(t)) return "Tank";
    if (/heal/i.test(t)) return "Healer";
    if (/melee/i.test(t)) return "Melee";
    if (/range/i.test(t)) return "Ranged";
    return "";
  }
  // "🛡️ Tank" / "🕐 Late" / "❓ Tentative" / "🪑 Bench" / "❌ Absence"
  function statusOf(text) {
    const t = str(text);
    const role = roleOf(t);
    if (role) return { role, kind: "role", attending: true };
    if (/late/i.test(t)) return { role: "", kind: "late", attending: true };
    if (/bench/i.test(t)) return { role: "", kind: "bench", attending: true };
    if (/tentative/i.test(t)) return { role: "", kind: "tentative", attending: false };
    if (/absen/i.test(t)) return { role: "", kind: "absence", attending: false };
    return { role: "", kind: "unknown", attending: true };
  }
  function findRow(rows, test, from) {
    for (let r = from || 0; r < rows.length; r++) if (test(rows[r], r)) return r;
    return -1;
  }
  function refreshedStamp(rows, tz) {
    for (let r = 0; r < Math.min(rows.length, 4); r++) {
      for (let c = 0; c < (rows[r] || []).length; c++) {
        const m = str(rows[r][c]).match(/Last refreshed:\s*(.+)$/i);
        if (m) return { label: m[1].trim(), ms: parseStamp(m[1], tz) };
      }
    }
    return null;
  }

  // ───────────────────────── Monday / Wednesday tabs ─────────────────────────
  function parseNight(rows, key, tz) {
    if (!rows || !rows.length) return null;
    const title = str(cell(rows, 0, 0));
    const m = title.match(/^(.*?)\s+[—–-]\s+(.*?)\s+\((\d{1,2})\/(\d{1,2})\/(\d{4})\)\s*$/);
    if (!m) return null; // "No event found for this channel."
    const hdr = findRow(rows, row => str(row[2]) === "Name" && /status/i.test(str(row[4])));
    if (hdr < 0) return null;

    const missing = [];
    for (let r = hdr + 1; r < rows.length; r++) {
      const a = str(cell(rows, r, 0));
      if (!a || /everyone signed up/i.test(a)) break;
      missing.push(a);
    }
    const signedUp = [];
    for (let r = hdr + 1; r < rows.length; r++) {
      const name = str(cell(rows, r, 2));
      if (!name) break;
      const st = statusOf(cell(rows, r, 4));
      const at = cell(rows, r, 5);
      signedUp.push({ name, status: str(cell(rows, r, 4)), role: st.role, kind: st.kind, attending: st.attending, at: isNum(at) ? serialToUtc(at, tz) : null });
    }
    const counts = { attending: 0, absent: 0, none: missing.length };
    const roleCounts = { Tank: 0, Healer: 0, Melee: 0, Ranged: 0, Late: 0, Bench: 0 };
    signedUp.forEach(s => {
      if (s.attending) counts.attending++; else counts.absent++;
      if (s.role) roleCounts[s.role]++;
      else if (s.kind === "late") roleCounts.Late++;
      else if (s.kind === "bench") roleCounts.Bench++;
    });

    // Raid buffs: ✅ / ❌ per buff, as the sheet worked it out (the "Buffs covered" cell is not used: Sheets turns "7/10" into a date)
    const buffList = [];
    const bh = findRow(rows, row => str(row[7]) === "Buff" && str(row[8]) === "Class");
    if (bh >= 0) {
      for (let r = bh + 1; r < rows.length; r++) {
        const buff = str(cell(rows, r, 7));
        if (!buff || /^buffs covered/i.test(buff)) break;
        buffList.push({ buff, cls: str(cell(rows, r, 8)), ok: /✅/.test(str(cell(rows, r, 9))) });
      }
    }
    return {
      key,
      tab: str(m[1]),
      title: str(m[2]),
      dateKey: keyFromDmy(m[3], m[4], m[5]),
      refreshed: refreshedStamp(rows, tz),
      rosterSize: missing.length + signedUp.length,
      counts, roleCounts, missing, signedUp,
      buffs: { covered: buffList.filter(b => b.ok).length, total: buffList.length, list: buffList },
      groups: null,
    };
  }

  // ───────────────────────── "<Night> Groups" tabs ─────────────────────────
  // One table per boss: a bar row (boss name in A, "G1 0 · G2 0 …" summary in D), a header row, then one row per raider
  // with Class (B), Role (C) and checkboxes for Group 1–4 and Bench (D–H).
  function parseGroups(rows, tabName) {
    if (!rows || !rows.length) return null;
    const keys = ["g1", "g2", "g3", "g4", "bench"];
    const bosses = [];
    let cur = null;
    rows.forEach(row => {
      const a = str(row[0]);
      if (a && /^G1\s+\d+\s+·\s+G2/.test(str(row[3]))) {
        cur = { name: a, groups: { g1: [], g2: [], g3: [], g4: [], bench: [] }, unassigned: [], multiple: [] };
        bosses.push(cur);
        return;
      }
      if (!cur || !a || a === "Raider" || !isBool(row[3])) return;
      const p = { name: a, class: normClass(row[1]) || str(row[1]), role: str(row[2]) };
      const flags = [3, 4, 5, 6, 7].map(i => truthy(row[i]));
      const n = flags.filter(Boolean).length;
      if (!n) cur.unassigned.push(p);
      if (n > 1) cur.multiple.push(p);
      flags.forEach((on, i) => { if (on) cur.groups[keys[i]].push(p); });
    });
    if (!bosses.length) return null;
    const t = str(cell(rows, 0, 0)).match(/\((\d{1,2})\/(\d{1,2})\/(\d{4})\)/);
    return { tab: tabName, dateKey: t ? keyFromDmy(t[1], t[2], t[3]) : null, bosses };
  }

  // ───────────────────────── Attendance tab ─────────────────────────
  function parseAttendance(rows, tz) {
    if (!rows || !rows.length) return null;
    const hdr = findRow(rows, row => str(row[0]) === "Name" && /attended/i.test(str(row[1])));
    if (hdr < 0) return null;
    const events = []; // {col, key, night}
    for (let c = 4; c < (rows[hdr] || []).length; c++) {
      const m = str(rows[hdr][c]).match(/^([A-Za-z]{3})\w*\s+(\d{1,2})\/(\d{1,2})\/(\d{4})/);
      if (m) events.push({ col: c, key: keyFromDmy(m[2], m[3], m[4]), night: NIGHT_BY_ABBR[m[1].toLowerCase()] || "other" });
    }
    const people = [];
    for (let r = hdr + 1; r < rows.length; r++) {
      const name = str(cell(rows, r, 0));
      if (!name) break;
      people.push({ name, cells: events.map(e => (/✅/.test(str(cell(rows, r, e.col))) ? "1" : "0")).join("") });
    }
    const t = str(cell(rows, 0, 0)).match(/\((.+)\)/);
    return {
      refreshed: t ? { label: t[1], ms: parseStamp(t[1], tz) } : null,
      events: events.map(e => ({ key: e.key, night: e.night })),
      rows: people,
    };
  }

  // ───────────────────────── Calendar tab (per-night status and counts) ─────────────────────────
  function parseCalendarTab(rows, tz) {
    const byKey = {};
    if (!rows) return { byKey, refreshed: null };
    rows.forEach(row => {
      if (str(row[8]) !== "RAID") return;
      const key = dateCellKey(row[7]);
      if (!key) return;
      const hasCounts = isNum(row[3]);
      byKey[key] = {
        status: str(row[9]) || "NONE",
        title: str(row[2]),
        counts: hasCounts ? { attending: row[3], absent: isNum(row[4]) ? row[4] : 0, none: isNum(row[5]) ? row[5] : 0 } : null,
      };
    });
    return { byKey, refreshed: refreshedStamp(rows, tz) };
  }

  function parseSkip(rows) {
    const keys = new Set();
    const notes = {};
    (rows || []).slice(1).forEach(row => {
      const k = dateCellKey(row[0]);
      if (k) { keys.add(k); notes[k] = str(row[1]); }
    });
    return { keys, notes };
  }

  // ───────────────────────── Roster tab ─────────────────────────
  // Columns: A Name · (B Discord ID, never read) · C CharName · D Class · E Role · F Trial · G JoinDate · H Realm (optional).
  // The Realm column is found by its header ("Realm" / "Server"), otherwise column H is used.
  function parseRoster(rows) {
    const out = [];
    const head = ((rows || [])[0] || []).map(c => str(c).toLowerCase());
    let iRealm = head.findIndex(h => h === "realm" || h === "server");
    if (iRealm < 0) iRealm = 7;
    (rows || []).slice(1).forEach(row => {
      const name = str(row[0]);
      if (!name) return;
      out.push({
        name,
        charName: str(row[2]),
        class: normClass(row[3]),
        classText: str(row[3]),
        role: roleOf(row[4]),
        trial: /trial/i.test(str(row[5])),
        joined: dateCellKey(row[6]),
        realm: str(row[iRealm]),
        lastSignup: null,
        alts: [],
      });
    });
    return out;
  }

  // ───────────────────────── Alts tab ─────────────────────────
  // One row per alt: Raider (= the Raider name in column A of the Roster tab) | Character | Realm | Class | Spec | Role | Note.
  // Columns are found by their header, so a different order still works; without a header the order above is assumed.
  function parseAlts(rows) {
    const out = { found: false, list: [], ignored: 0 };
    if (!rows || !rows.length) return out;
    out.found = true;
    const labels = {
      raider: ["raider", "owner", "player"], name: ["character", "name", "alt"], realm: ["realm", "server"],
      class: ["class"], spec: ["spec", "specialisation", "specialization"], role: ["role"], note: ["note", "notes", "comment"],
    };
    const idx = { raider: 0, name: 1, realm: 2, class: 3, spec: 4, role: 5, note: 6 };
    let hdr = findRow(rows, row => (row || []).some(c => str(c).toLowerCase() === "raider") && (row || []).some(c => labels.name.indexOf(str(c).toLowerCase()) >= 0));
    if (hdr >= 0) {
      Object.keys(labels).forEach(k => {
        const i = rows[hdr].findIndex(c => labels[k].indexOf(str(c).toLowerCase()) >= 0);
        if (i >= 0) idx[k] = i;
      });
    } else hdr = 0; // no recognisable header: the first row is taken as the header
    for (let r = hdr + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      const raider = str(row[idx.raider]), name = str(row[idx.name]);
      if (!raider && !name) continue; // empty row
      if (!name) { out.ignored++; continue; } // a raider without a character name
      out.list.push({
        raider, name,
        realm: str(row[idx.realm]),
        class: normClass(row[idx.class]), classText: str(row[idx.class]),
        spec: str(row[idx.spec]),
        role: roleOf(row[idx.role]), roleText: str(row[idx.role]),
        note: str(row[idx.note]),
      });
    }
    return out;
  }

  // ───────────────────────── Boss progress + WCL data tabs ─────────────────────────
  function parseKillCell(v) {
    const t = str(v);
    if (!t || /^[—–-]$/.test(t)) return { state: "none" };
    const pulls = (t.match(/(\d+)\s+pulls?/i) || [])[1];
    const d = t.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    const best = t.match(/best\s+([\d.,]+)\s*%/i);
    if (/✅/.test(t)) return { state: "killed", date: d ? keyFromDmy(d[1], d[2], d[3]) : null, pulls: pulls ? +pulls : null };
    if (best) return { state: "progress", best: parseFloat(best[1].replace(",", ".")), pulls: pulls ? +pulls : null };
    return { state: "none" };
  }
  function parseBossProgress(rows) {
    if (!rows || !rows.length) return null;
    const tiers = [];
    let cur = null;
    rows.forEach(row => {
      const a = str(row[0]);
      const h = a.match(/^(.*?)\s{2,}N\s+(\d+)\/(\d+)\s*·\s*H\s+(\d+)\/(\d+)\s*·\s*M\s+(\d+)\/(\d+)/);
      if (h) {
        cur = { name: h[1].trim(), tally: { normal: [+h[2], +h[3]], heroic: [+h[4], +h[5]], mythic: [+h[6], +h[7]] }, bosses: [] };
        tiers.push(cur);
        return;
      }
      if (!cur || !a || a === "Boss") return;
      const lp = dateCellKey(row[4]);
      cur.bosses.push({ name: a, normal: parseKillCell(row[1]), heroic: parseKillCell(row[2]), mythic: parseKillCell(row[3]), lastPull: lp });
    });
    if (!tiers.length) return null;
    return { note: str(cell(rows, 1, 0)).replace(/^Last refreshed:\s*/i, ""), tiers };
  }
  function parseReports(rows) {
    if (!rows || rows.length < 2) return [];
    const head = rows[0].map(str);
    const col = name => head.findIndex(h => h.toLowerCase() === name);
    const iCode = col("code"), iStart = col("report start"), iEnd = col("report end"), iEnc = col("encounter id"), iBoss = col("boss");
    const iDiff = col("difficulty"), iPulls = col("pulls"), iKills = col("kills");
    if ([iCode, iStart, iEnd, iPulls, iKills].some(i => i < 0)) return [];
    const byCode = {};
    rows.slice(1).forEach(row => {
      const code = str(row[iCode]);
      if (!code || !str(row[iBoss]) || !(+row[iEnc] > 0)) return;
      const rep = byCode[code] || (byCode[code] = { code, start: +row[iStart], end: +row[iEnd], pulls: 0, kills: 0, difficulty: 0 });
      rep.pulls += +row[iPulls] || 0;
      rep.kills += +row[iKills] || 0;
      rep.difficulty = Math.max(rep.difficulty, +row[iDiff] || 0);
    });
    return Object.values(byCode)
      .filter(r => Number.isFinite(r.start))
      .sort((a, b) => b.start - a.start)
      .map(r => ({ code: r.code, startTime: r.start, durationMs: Math.max(0, (r.end || r.start) - r.start), pulls: r.pulls, kills: r.kills, wipes: Math.max(0, r.pulls - r.kills), difficulty: r.difficulty }));
  }

  // Progression curves: per boss and difficulty, the best pull of every raid night (boss health left, lower = better)
  // from the WCL data tab (one row per report and boss). Key "Boss|difficulty" → [{ key, best, pulls, kills }] (oldest first)
  function parseCurves(rows, tz) {
    const out = {};
    if (!rows || rows.length < 2) return out;
    const head = rows[0].map(c => str(c).toLowerCase());
    const col = test => head.findIndex(test);
    const iStart = col(h => h === "report start"), iBoss = col(h => h === "boss"), iDiff = col(h => h === "difficulty");
    const iPulls = col(h => h === "pulls"), iKills = col(h => h === "kills"), iBest = col(h => h.startsWith("best %"));
    if ([iStart, iBoss, iDiff, iPulls, iKills].some(i => i < 0)) return out;
    rows.slice(1).forEach(row => {
      const boss = str(row[iBoss]), start = +row[iStart], diff = +row[iDiff] || 0, pulls = +row[iPulls] || 0, kills = +row[iKills] || 0;
      if (!boss || !Number.isFinite(start) || !pulls) return;
      const bestRaw = iBest >= 0 ? row[iBest] : "";
      const best = bestRaw === "" || bestRaw == null || !Number.isFinite(+bestRaw) ? null : +bestRaw;
      const id = `${boss}|${diff}`, key = dayKeyIn(start, tz);
      const list = out[id] || (out[id] = []);
      let night = list.find(n => n.key === key);
      if (!night) { night = { key, best: null, pulls: 0, kills: 0 }; list.push(night); }
      night.pulls += pulls; night.kills += kills;
      if (best !== null && (night.best === null || best < night.best)) night.best = best;
    });
    Object.values(out).forEach(list => list.sort((a, b) => (a.key < b.key ? -1 : 1)));
    return out;
  }

  // ───────────────────────── calendar (this week − 2 … + 4) ─────────────────────────
  // The Calendar tab is only refreshed when somebody runs it, so it is used for what it knows best (counts of past nights)
  // and everything that can be fresher comes from the hourly tabs: Skip dates, the Monday / Wednesday tabs and Attendance.
  function buildCalendar(ctx) {
    const { todayKey, skip, nights, tab, attendance, weeksBack, weeksAhead, tz } = ctx;
    // counts in the Calendar tab are final only for nights that were already over when the tab was last refreshed
    const tabFinalBefore = tab.refreshed && tab.refreshed.ms ? dayKeyIn(tab.refreshed.ms, tz) : "0000-00-00";
    const mondayKey = shiftKey(todayKey, -((dowOfKey(todayKey) + 6) % 7));
    const startKey = shiftKey(mondayKey, -weeksBack * 7);

    const attByKey = {};
    if (attendance) {
      attendance.events.forEach((e, i) => {
        const attended = attendance.rows.reduce((n, r) => n + (r.cells[i] === "1" ? 1 : 0), 0);
        attByKey[e.key + "|" + e.night] = attended;
      });
    }

    const weeks = [];
    for (let w = 0; w < weeksBack + 1 + weeksAhead; w++) {
      const wk = shiftKey(startKey, w * 7);
      const days = [];
      for (let d = 0; d < 7; d++) {
        const key = shiftKey(wk, d);
        const dow = dowOfKey(key);
        const isToday = key === todayKey, isPast = key < todayKey;
        const night = dow === 1 ? "monday" : dow === 3 ? "wednesday" : null;
        if (!night) { days.push({ key, dow, type: "OFF", isToday, isPast }); continue; }

        let status, title = "", counts = null, source = "";
        const live = nights[night];
        if (live && live.dateKey === key) {
          status = "POSTED"; title = live.title; counts = live.counts; source = "tab";
        } else if (tab.byKey[key] && !(isPast && key >= tabFinalBefore && attByKey[key + "|" + night] != null)) {
          status = tab.byKey[key].status; title = tab.byKey[key].title; counts = tab.byKey[key].counts; source = "calendar";
        } else if (attByKey[key + "|" + night] != null) {
          status = "POSTED"; title = (tab.byKey[key] && tab.byKey[key].title) || ""; counts = { attending: attByKey[key + "|" + night], absent: null, none: null }; source = "attendance";
        } else {
          status = isPast ? "NONE" : "PLANNED";
        }
        if (status === "PLANNED" && isPast) status = "NONE";
        if (status === "NONE" && !isPast) status = "PLANNED";
        days.push({ key, dow, type: "RAID", isToday, isPast, status, title, counts, skipped: skip.keys.has(key), note: skip.notes[key] || "", source });
      }
      weeks.push({ week: isoWeek(+wk.slice(0, 4), +wk.slice(5, 7), +wk.slice(8, 10)), start: wk, end: shiftKey(wk, 6), current: wk === mondayKey, days });
    }
    return { today: todayKey, weeks };
  }
  function isoWeek(y, m, d) {
    const date = new Date(Date.UTC(y, m - 1, d));
    const day = date.getUTCDay() || 7;
    date.setUTCDate(date.getUTCDate() + 4 - day);
    const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
    return Math.ceil(((date - yearStart) / DAY_MS + 1) / 7);
  }

  // ───────────────────────── everything together ─────────────────────────
  // options.tabNames: the names of the tabs as configured (config.js → tabs), because `tabs` is keyed by those names.
  function build(tabs, options) {
    const o = Object.assign({ now: Date.now(), tz: "Europe/Brussels", guildName: "", weeksBack: 2, weeksAhead: 4, countUpcomingNights: false }, options || {});
    const tz = o.tz;
    const N = Object.assign({}, DEFAULT_TAB_NAMES, o.tabNames || {});
    const warnings = [];
    const guard = (label, fn, fallback) => {
      try { return fn(); } catch (err) { warnings.push(`${label}: ${err.message}`); return fallback; }
    };
    const missing = o.missingTabs || [];
    const has = name => tabs[name] && tabs[name].length;

    const todayKey = dayKeyIn(o.now, tz);
    const skip = guard("Skip dates", () => parseSkip(tabs[N.skip]), { keys: new Set(), notes: {} });
    const roster = guard("Roster", () => parseRoster(tabs[N.roster]), []);

    const nights = {
      monday: guard("Monday", () => parseNight(tabs[N.monday], "monday", tz), null),
      wednesday: guard("Wednesday", () => parseNight(tabs[N.wednesday], "wednesday", tz), null),
    };
    nights.monday && (nights.monday.groups = guard("Monday Groups", () => parseGroups(tabs[N.mondayGroups], N.mondayGroups), null));
    nights.wednesday && (nights.wednesday.groups = guard("Wednesday Groups", () => parseGroups(tabs[N.wednesdayGroups], N.wednesdayGroups), null));
    Object.values(nights).forEach(n => { if (n) n.skipped = skip.keys.has(n.dateKey); });

    // attendance: the tab also counts nights that have not happened yet; those are left out here
    const att = guard("Attendance", () => parseAttendance(tabs[N.attendance], tz), null);
    let attendance = null;
    if (att) {
      const keep = att.events.map(e => o.countUpcomingNights || e.key < todayKey);
      const pick = s => s.split("").filter((_, i) => keep[i]).join("");
      attendance = {
        refreshed: att.refreshed,
        events: att.events.filter((_, i) => keep[i]),
        rows: att.rows.map(r => ({ name: r.name, cells: pick(r.cells) })),
        upcomingLeftOut: att.events.filter((_, i) => !keep[i]).map(e => e.key),
      };
    }

    if (!roster.length && attendance) attendance.rows.forEach(r => roster.push({ name: r.name, charName: "", class: "", classText: "", role: "", trial: false, joined: null, realm: "", lastSignup: null, alts: [] }));

    // alts: every alt is attached to the raider of the same name in the Roster tab; the rest are reported as orphans
    const altsTab = guard("Alts", () => parseAlts(tabs[N.alts]), { found: false, list: [], ignored: 0 });
    const owners = new Map();
    roster.forEach(r => { r.alts = []; const k = foldName(r.name); if (!owners.has(k)) owners.set(k, r); });
    const orphans = [];
    altsTab.list.forEach(a => { const owner = owners.get(foldName(a.raider)); if (owner) owner.alts.push(a); else orphans.push(a); });
    const alts = { found: altsTab.found, total: altsTab.list.length - orphans.length, orphans, ignored: altsTab.ignored };

    // last signup per raider (newest across both nights)
    const last = {};
    Object.values(nights).forEach(n => n && n.signedUp.forEach(s => { if (s.at && (!last[s.name] || s.at > last[s.name])) last[s.name] = s.at; }));
    roster.forEach(r => { r.lastSignup = last[r.name] || null; });

    const calTab = guard("Calendar", () => parseCalendarTab(tabs[N.calendar], tz), { byKey: {}, refreshed: null });
    const calendar = guard("Calendar", () => buildCalendar({ todayKey, skip, nights, tab: calTab, attendance, weeksBack: o.weeksBack, weeksAhead: o.weeksAhead, tz }), { today: todayKey, weeks: [] });

    const progress = guard("Boss progress", () => parseBossProgress(tabs[N.bossProgress]), null);
    const reports = guard("WCL data", () => parseReports(tabs[N.wcl]), []);
    const curves = guard("WCL data", () => parseCurves(tabs[N.wcl], tz), {});

    // newest refresh stamp of the hourly tabs
    const stamps = [nights.monday && nights.monday.refreshed, nights.wednesday && nights.wednesday.refreshed, attendance && attendance.refreshed].filter(s => s && s.ms);
    stamps.sort((a, b) => b.ms - a.ms);

    const buffSource = (nights.monday && nights.monday.buffs.list.length ? nights.monday : nights.wednesday && nights.wednesday.buffs.list.length ? nights.wednesday : null);
    return {
      timezone: tz,
      now: o.now,
      guild: { name: o.guildName },
      refreshed: stamps[0] || null,
      buffDefs: buffSource ? buffSource.buffs.list.map(b => ({ buff: b.buff, cls: b.cls })) : [],
      roster, alts, nights, calendar, attendance,
      skip: { dates: Array.from(skip.keys).sort(), notes: skip.notes },
      calendarTabRefreshed: calTab.refreshed,
      logs: { progress, reports, curves },
      // Boss info tab (optional): raw rows, parsed by js/bossinfo.js. found = the tab exists in the sheet.
      bossInfo: { found: Object.prototype.hasOwnProperty.call(tabs, N.bossInfo), rows: tabs[N.bossInfo] || [] },
      missingTabs: missing,
      warnings,
      tabsPresent: Object.keys(tabs).filter(has),
    };
  }

  return {
    build, CLASSES, ROLE_KEYS, DEFAULT_TAB_NAMES,
    parseNight, parseGroups, parseAttendance, parseCalendarTab, parseSkip, parseRoster, parseAlts, parseBossProgress, parseKillCell, parseReports, parseCurves, buildCalendar,
    serialToParts, serialToUtc, wallToUtc, parseStamp, dayKeyIn, dateCellKey, keyMs, shiftKey, dowOfKey, isoWeek, normClass, roleOf, statusOf, foldName,
  };
});
