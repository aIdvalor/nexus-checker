/* Tooltips: hover, focus and tap. aria-describedby points at a role="tooltip" element.
   Escape closes, ~150ms fade (instant under reduced motion). No network, no storage. */
(function () {
  "use strict";
  var open = null, openTip = null;
  function place(btn, tip) {
    var r = btn.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight, m = 12;
    var x = Math.min(Math.max(m, r.left + r.width / 2 - w / 2), window.innerWidth - w - m);
    var y = r.top - h - 10; if (y < m) y = r.bottom + 10;
    tip.style.left = Math.round(x) + "px"; tip.style.top = Math.round(y) + "px";
  }
  function show(btn) {
    var tip = document.getElementById(btn.getAttribute("data-tip")); if (!tip) return;
    if (open && open !== btn) hide();
    open = btn; openTip = tip; tip.classList.add("on"); place(btn, tip);
  }
  function hide() { if (openTip) openTip.classList.remove("on"); open = openTip = null; }
  function term(t) { return t && t.closest ? t.closest(".term[data-tip]") : null; }
  document.addEventListener("mouseover", function (e) { var b = term(e.target); if (b) show(b); });
  document.addEventListener("mouseout", function (e) { var b = term(e.target); if (b && b !== document.activeElement && !(e.relatedTarget && b.contains(e.relatedTarget))) hide(); });
  document.addEventListener("focusin", function (e) { var b = term(e.target); if (b) show(b); });
  document.addEventListener("focusout", function (e) { if (term(e.target)) hide(); });
  document.addEventListener("click", function (e) {
    var b = term(e.target);
    if (b) { if (open === b && openTip.classList.contains("on") && e.detail === 0) hide(); else show(b); } else hide();
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && open) { var b = open; hide(); b.focus(); } });
  window.addEventListener("scroll", hide, { passive: true });
  window.addEventListener("resize", hide);
})();
