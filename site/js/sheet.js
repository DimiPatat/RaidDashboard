/* Raid dashboard — reads the Google Sheet. Read only: this file only ever sends GET requests.
 *
 * Uses the Google Sheets API (v4, values:batchGet) with a browser API key. The spreadsheet has to be shared as
 * "Anyone with the link → Viewer". One request fetches all tabs the dashboard shows, the add-ons included
 * (js/bosses.js and js/bossinfo.js read nothing themselves).
 *
 * The Discord ID columns (Roster column B, column J of the Groups tabs) are never requested.
 */
(function (root) {
  "use strict";

  // [tab key, column span, optional]. Roster is read as two spans so that column B (Discord ID) is skipped.
  // An optional tab (Alts) may be missing: the dashboard then simply has no alts and shows no warning.
  const SPANS = [
    ["monday", "A:J"], ["wednesday", "A:J"], ["attendance", "A:AZ"], ["calendar", "A:J"], ["skip", "A:B"],
    ["mondayGroups", "A:I"], ["wednesdayGroups", "A:I"], ["bossProgress", "A:E"], ["wcl", "A:K"],
    ["roster", "A:A"], ["roster", "C:H"], ["alts", "A:G", true], ["bossInfo", "A:L", true],
  ];

  // Optional tabs that turned out not to exist. Google refuses a whole batch when one tab is missing, so these are left out
  // of the next reads (otherwise every refresh would cost a failed batch plus one request per tab). Reload the page after
  // adding such a tab to the sheet.
  const absent = new Set();

  const q = name => `'${String(name).replace(/'/g, "''")}'`;

  function fail(code, message, extra) {
    const e = new Error(message);
    e.code = code;
    Object.assign(e, extra || {});
    return e;
  }

  async function call(url) {
    let res;
    try {
      res = await fetch(url, { method: "GET", cache: "no-store" });
    } catch (err) {
      throw fail("network", "The request to Google could not be made (network error, or the browser blocked it).");
    }
    let body = null;
    try { body = await res.json(); } catch (err) { /* not JSON */ }
    if (!res.ok) {
      const g = (body && body.error) || {};
      throw fail("http", g.message || `Google answered HTTP ${res.status}`, { status: res.status, googleStatus: g.status || "", googleMessage: g.message || "" });
    }
    return body || {};
  }

  // Rows of two spans side by side → one grid: [A, "", C, D, E, F, G] (the empty cell stands for the skipped column B)
  function mergeRoster(a, c) {
    const n = Math.max(a.length, c.length);
    const out = [];
    for (let i = 0; i < n; i++) out.push([(a[i] && a[i][0]) != null ? a[i][0] : "", ""].concat(c[i] || []));
    return out;
  }

  /** @returns {Promise<{tabs: Object<string, any[][]>, missing: string[]}>}  keyed by the tab's real name */
  async function fetchTabs(cfg) {
    const base = (cfg.apiBase || "https://sheets.googleapis.com").replace(/\/+$/, "");
    const id = encodeURIComponent(cfg.sheetId);
    const common = `key=${encodeURIComponent(cfg.apiKey)}&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER&majorDimension=ROWS`;
    const wanted = SPANS
      .filter(([key, , optional]) => cfg.tabs[key] && !(optional && absent.has(cfg.tabs[key])))
      .map(([key, span, optional]) => ({ key, optional: !!optional, name: cfg.tabs[key], range: `${q(cfg.tabs[key])}!${span}` }));

    const assemble = (results) => {
      const tabs = {}, missing = [];
      const parts = {};
      wanted.forEach((w, i) => {
        const r = results[i];
        if (r === null) { if (w.optional) absent.add(w.name); else if (!missing.includes(w.name)) missing.push(w.name); return; }
        (parts[w.key] = parts[w.key] || []).push(r);
      });
      Object.keys(parts).forEach(key => {
        const name = cfg.tabs[key];
        tabs[name] = key === "roster" ? mergeRoster(parts[key][0] || [], parts[key][1] || []) : parts[key][0];
      });
      return { tabs, missing };
    };

    // 1. everything in one request
    const url = `${base}/v4/spreadsheets/${id}/values:batchGet?${common}&` + wanted.map(w => "ranges=" + encodeURIComponent(w.range)).join("&");
    try {
      const body = await call(url);
      const ranges = body.valueRanges || [];
      return assemble(wanted.map((w, i) => (ranges[i] && ranges[i].values) || []));
    } catch (err) {
      // 2. one tab has another name than configured (or does not exist) → Google refuses the whole batch. Ask for the tabs one by one.
      if (!(err.code === "http" && err.status === 400 && /parse range|unable to parse|not found/i.test(err.googleMessage || ""))) throw err;
    }

    const results = await Promise.all(wanted.map(async w => {
      try {
        const body = await call(`${base}/v4/spreadsheets/${id}/values/${encodeURIComponent(w.range)}?${common}`);
        return body.values || [];
      } catch (err) {
        if (err.code === "http" && err.status === 400) return null; // this tab does not exist
        throw err;
      }
    }));
    return assemble(results);
  }

  root.RaidSheet = { fetchTabs, SPANS };
})(typeof self !== "undefined" ? self : this);
