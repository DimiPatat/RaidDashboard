/* Boss portraits for the boss buttons on the Groups page.
 *
 * Add-on: it does not change app.js. It watches the page and, whenever the boss buttons (data-act="boss") appear,
 * puts a round portrait of the boss in front of the name. Only the look of those buttons changes; the click still
 * selects the boss exactly as before. Nothing is requested except the portrait images in img/bosses/.
 *
 * Which picture a boss gets (first match wins):
 *   1. config.js  →  bossImages: { "Boss name as in the Bosses tab": "img/bosses/file.jpg" }
 *   2. the built-in table below (the eight bosses of The Venomous Abyss, official names and common spellings)
 *   3. img/bosses/<name>.jpg  (lower case, accents and punctuation removed, spaces → "-"), e.g. "Kith'ix" → img/bosses/kithix.jpg
 * Without a picture (or if it cannot be loaded) the button shows the first letter of the boss in a round badge.
 *
 * The portraits in img/bosses/ are AI-generated illustrations: Visual in this file was generated with Microsoft Copilot.
 */
(function () {
  "use strict";

  const CFG = window.DASHBOARD_CONFIG || {};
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
  ];

  const overrides = new Map(Object.keys(CFG.bossImages || {}).map(k => [fold(k), String(CFG.bossImages[k])]));
  const failed = new Set(); // pictures that did not load: not requested again during this visit

  function pictureFor(name) {
    const key = fold(name);
    if (!key) return null;
    let src = overrides.get(key);
    if (!src) { const hit = BUILTIN.find(([re]) => re.test(key)); if (hit) src = DIR + hit[1]; }
    if (!src) src = DIR + key.replace(/ /g, "-") + ".jpg";
    return failed.has(src) ? null : src;
  }

  function badge(frame, name) {
    frame.classList.add("fallback");
    frame.textContent = (String(name).trim().charAt(0) || "?").toUpperCase();
  }

  function decorate(btn) {
    btn.dataset.bp = "1"; // marks the button as done, so scanning again never changes it twice
    const name = btn.textContent.trim();
    const src = pictureFor(name);

    const frame = document.createElement("span");
    frame.className = "bp";
    frame.setAttribute("aria-hidden", "true");
    if (src) {
      const img = new Image();
      img.alt = "";
      img.decoding = "async";
      img.width = img.height = 68;
      img.addEventListener("error", () => { failed.add(src); img.remove(); badge(frame, name); });
      img.src = src;
      frame.appendChild(img);
    } else badge(frame, name);

    const label = document.createElement("span");
    label.className = "bn";
    label.textContent = name;

    btn.textContent = "";
    btn.append(frame, label);
    btn.classList.add("boss-card");
    btn.title = name;
    btn.setAttribute("aria-pressed", String(btn.classList.contains("on")));
  }

  function scan() {
    document.querySelectorAll('.tabs .tab[data-act="boss"]:not([data-bp])').forEach(decorate);
  }

  function start() {
    scan();
    // the dashboard redraws the page after every click and every reload: decorate the new buttons right away (before they are painted)
    new MutationObserver(scan).observe(document.body, { childList: true, subtree: true });
  }
  if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
})();
