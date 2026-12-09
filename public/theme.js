// Applies the visitor's colour theme before first paint (a classic script in <head>, so no flash of
// the wrong theme; the strict CSP allows it because it is same-origin, not inline). The choice is
// "dark" (default), "light" or "system" (follow the OS), kept in localStorage on this device only.
// app.js owns the picker; this file only reads the saved value.
(function () {
  var t = "dark";
  try { var v = localStorage.getItem("oa-theme"); if (v === "light" || v === "system" || v === "dark") t = v; } catch (e) { /* storage blocked */ }
  var root = document.documentElement;
  root.setAttribute("data-theme", t);
  var dark = t === "dark" || (t === "system" && !(window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches));
  var metas = document.querySelectorAll('meta[name="theme-color"]');
  for (var i = 0; i < metas.length; i++) metas[i].setAttribute("content", dark ? "#0d1017" : "#ffffff");
})();
