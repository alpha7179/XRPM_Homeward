/* Deploy layer (portrait <-> landscape toggle). Maintained by hand now; scripts/sync-game.mjs no longer regenerates it. */
/* Deploy layer: portrait <-> landscape toggle.
   The toggle only flips html.dm-wide (and remembers the choice); the game itself (v7) reacts to that class in fit() and, in landscape,
   widens its canvas and draws the world past both edges of the authored 180px scene. */
(function () {
  var doc = document, html = doc.documentElement, KEY = "sea-scent-wide";
  var wide = false;
  try { wide = localStorage.getItem(KEY) === "1"; } catch (e) {}

  function renderButtons() {
    doc.querySelectorAll(".dm-layout").forEach(function (b) {
      b.classList.toggle("on", wide); b.setAttribute("aria-pressed", String(wide));
      b.title = wide ? "세로 화면으로 보기" : "가로 화면으로 보기";
      b.querySelector(".dm-ico-wide").toggleAttribute("hidden", wide);
      b.querySelector(".dm-ico-tall").toggleAttribute("hidden", !wide);
    });
  }
  function apply() {
    html.classList.toggle("dm-wide", wide);
    renderButtons();
    window.dispatchEvent(new Event("resize"));      // the game re-fits its canvas and world width
  }

  doc.addEventListener("click", function (e) {
    var t = e.target && e.target.closest && e.target.closest(".dm-layout");
    if (!t) return;
    e.stopPropagation();
    wide = !wide;
    try { localStorage.setItem(KEY, wide ? "1" : "0"); } catch (err) {}
    apply();
  }, true);
  apply();
})();
