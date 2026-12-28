/* Boss portraits on the boss buttons of the Groups page.
 *
 * Add-on: app.js calls it after every redraw (RaidApp.onRender). It puts a round portrait (js/bossart.js) in front of
 * the name of every boss button (data-act="boss"). Only the look of those buttons changes; the click still selects the
 * boss exactly as before. Nothing is requested except the portrait images in img/bosses/.
 */
(function () {
  "use strict";

  function decorate(btn) {
    btn.dataset.bp = "1"; // marks the button as done
    const name = btn.textContent.trim();
    const frame = window.RaidBossArt.portrait(name, { cls: "bp", size: 68 });
    frame.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.className = "bn";
    label.textContent = name;
    btn.textContent = "";
    btn.append(frame, label);
    btn.classList.add("boss-card");
    btn.title = name;
    btn.setAttribute("aria-pressed", String(btn.classList.contains("on")));
  }

  function decorateAll() {
    document.querySelectorAll('#page .tabs .tab[data-act="boss"]:not([data-bp])').forEach(decorate);
  }

  if (window.RaidApp && window.RaidBossArt) window.RaidApp.onRender(decorateAll);
  else console.error("bosses.js: load it after js/bossart.js and js/app.js");
})();
