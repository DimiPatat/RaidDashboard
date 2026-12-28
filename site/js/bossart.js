/* Boss portraits — shared by js/bosses.js (boss buttons on the Groups page) and js/bossinfo.js (boss info card).
 *
 * Which picture a boss gets (first match wins):
 *   1. config.js  →  bossImages: { "Boss name as in the sheet": "img/bosses/file.jpg" }
 *   2. the built-in table below (the bosses of The Venomous Abyss, official names and common spellings)
 * Only these files are ever requested, so a boss without a picture costs no failed (404) request: it gets a round badge
 * with its first letter. For a new tier, add the files to img/bosses/ and list them in bossImages in config.js.
 * The portraits in img/bosses/ are AI-generated illustrations: Visual in this file was generated with Microsoft Copilot.
 */
(function () {
  "use strict";

  const C = window.DASHBOARD_CONFIG || {};
  const DIR = "img/bosses/";

  // "Nek’zali the Soulcoiler" → "nekzali the soulcoiler"   (case, accents, apostrophes and punctuation do not matter)
  const fold = t => String(t == null ? "" : t).normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/['’`´]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

  const BUILTIN = [
    [/\bnekzali\b|\bsoulcoiler\b/, "nekzali.jpg"],
    [/\bentombed\b|\bsentinels?\b/, "entombed-sentinels.jpg"],
    [/\bexplorers?\b/, "lost-explorers.jpg"],
    [/\bvashnik\b/, "vashnik.jpg"],
    [/\bsszorak\b/, "sszorak.jpg"],
    [/\btwin ?fangs?\b|\bvexhul\b|\bithraz\b/, "twin-fangs.jpg"],
    [/\bcoiled alt[ae]r\b|\bzuljan\b|\bmalacrass\b/, "coiled-altar.jpg"],
    [/\bula ?tek\b/, "ulatek.jpg"],
    [/\bnymrissa\b|\bwavecaller\b/, "nymrissa.jpg"],
    [/\bkith ?ix\b/, "kithix.jpg"],
  ];

  const overrides = new Map(Object.keys(C.bossImages || {}).map(k => [fold(k), String(C.bossImages[k])]));
  const failed = new Set(); // pictures that did not load: not requested again during this visit

  function pictureFor(name) {
    const key = fold(name);
    if (!key) return null;
    let src = overrides.get(key);
    if (!src) { const hit = BUILTIN.find(([re]) => re.test(key)); if (hit) src = DIR + hit[1]; }
    if (!src) return null; // unknown boss: letter badge, no request
    return failed.has(src) ? null : src;
  }

  const initial = name => (String(name == null ? "" : name).trim().replace(/^the\s+/i, "").charAt(0) || "?").toUpperCase();

  // A portrait element: <tag class="cls"><img></tag>, or the letter badge (class "fallback") when there is no picture.
  function portrait(name, opts) {
    const o = Object.assign({ tag: "span", cls: "", size: 68 }, opts || {});
    const frame = document.createElement(o.tag);
    frame.className = o.cls;
    const badge = () => { frame.textContent = initial(name); frame.classList.add("fallback"); };
    const src = pictureFor(name);
    if (!src) { badge(); return frame; }
    const img = new Image();
    img.alt = ""; img.decoding = "async"; img.width = img.height = o.size;
    img.addEventListener("error", () => { failed.add(src); img.remove(); badge(); });
    img.src = src;
    frame.appendChild(img);
    return frame;
  }

  window.RaidBossArt = { fold, pictureFor, portrait, initial };
})();
