/* Runs in <head>, before anything is drawn: loads the theme stylesheet chosen in config.js (theme), so a tier change
 * never shows the old theme first. document.write is used on purpose: a stylesheet written while the page is being
 * parsed holds back the first paint until it is loaded; one added later with JavaScript does not.
 * Read only, nothing from the sheet: only the theme folder name from config.js (letters, digits, "-" and "_"). */
(function () {
  "use strict";
  var C = window.DASHBOARD_CONFIG || {};
  var theme = /^[\w-]+$/.test(C.theme || "") ? C.theme : "venomous-abyss";
  var m = document.querySelector('meta[name="build"]');
  var v = m && /^[\w.-]+$/.test(m.content) && !/^__/.test(m.content) ? "?v=" + m.content : "";
  document.write('<link rel="stylesheet" id="theme-css" href="themes/' + theme + '/theme.css' + v + '">');
})();
