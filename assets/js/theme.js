// Theme toggle in the footer: auto (follows the system) → light → dark → auto.
// The choice is remembered in this browser; the early script in <head> applies it
// before the page paints, so there is no flash of the wrong theme.
(function () {
  var btn = document.querySelector("[data-theme-toggle]");
  if (!btn) return;
  var order = ["auto", "light", "dark"];
  function current() {
    try { return localStorage.getItem("theme") || "auto"; } catch (e) { return "auto"; }
  }
  function apply(t) {
    if (t === "auto") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = t;
    try { if (t === "auto") localStorage.removeItem("theme"); else localStorage.setItem("theme", t); } catch (e) {}
    btn.textContent = "Theme: " + t;
  }
  btn.textContent = "Theme: " + current();
  btn.addEventListener("click", function () {
    apply(order[(order.indexOf(current()) + 1) % order.length]);
  });
})();
