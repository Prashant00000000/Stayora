// Dates in the search (home page and search page): one button, a calendar for check-in and checkout.
// The calendar library is loaded only when someone is about to use it, so the pages stay as fast as before.
(function () {
  "use strict";
  var CDN = "https://cdn.jsdelivr.net/npm/flatpickr@4.6.13/dist/flatpickr.min", loading = null;
  function load() {
    if (window.flatpickr) return Promise.resolve();
    if (loading) return loading;
    loading = new Promise(function (ok, bad) {
      var css = document.createElement("link"), js = document.createElement("script"), left = 2;
      var done = function () { if (!--left) ok(); };
      css.rel = "stylesheet"; css.href = CDN + ".css"; js.src = CDN + ".js";
      css.onload = js.onload = done;
      css.onerror = js.onerror = function () { css.remove(); js.remove(); loading = null; bad(new Error("calendar")); };
      document.head.appendChild(css); document.head.appendChild(js);
    });
    return loading;
  }
  var iso = function (d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  var local = function (s) { var p = s.split("-").map(Number); return new Date(p[0], p[1] - 1, p[2]); };
  var lang = document.documentElement.lang === "hi" ? "hi-IN" : "en-IN";
  var show = function (d) { return d.toLocaleDateString(lang, { day: "numeric", month: "short" }); };

  document.querySelectorAll("[data-when]").forEach(function (box) {
    var btn = box.querySelector("button"), txt = box.querySelector("[data-when-text]"), a = box.querySelector("[name=checkIn]"), b = box.querySelector("[name=checkOut]");
    var fp = null, say = box.dataset, form = box.closest("form");

    function paint() {
      var from = a.value && local(a.value), to = b.value && local(b.value);
      txt.textContent = !from ? say.empty : show(from) + " " + say.to + " " + (to ? show(to) : "…");
      box.classList.toggle("has-dates", !!(from && to));
      a.disabled = b.disabled = !(from && to);       // half a choice, or none, stays out of the address
    }
    function pick(sel, str, inst) {
      if (sel.length === 2 && iso(sel[0]) === iso(sel[1])) { inst.setDate([sel[0]], false); sel = [sel[0]]; }   // the same day twice is no stay
      a.value = sel[0] ? iso(sel[0]) : ""; b.value = sel[1] ? iso(sel[1]) : "";
      paint();
    }
    function open() {
      btn.setAttribute("aria-busy", "true");
      load().then(function () {
        if (!fp) {
          if (window.stayoraCal) window.stayoraCal();
          fp = window.flatpickr(box.querySelector("[data-when-input]"), {
            mode: "range", minDate: say.today, maxDate: say.max, dateFormat: "Y-m-d", disableMobile: true, positionElement: btn,
            showMonths: window.innerWidth > 760 ? 2 : 1, defaultDate: a.value && b.value ? [a.value, b.value] : null, onChange: pick,
            onReady: function (s, str, inst) {
              var foot = document.createElement("div"), clear = document.createElement("button");
              foot.className = "wh-foot"; clear.type = "button"; clear.className = "wh-clear"; clear.textContent = say.clear;
              clear.addEventListener("click", function () { inst.clear(); inst.close(); btn.focus(); });
              foot.appendChild(clear); inst.calendarContainer.appendChild(foot);
            }
          });
        }
        fp.open();
      }).catch(function () { txt.textContent = say.error; }).then(function () { btn.removeAttribute("aria-busy"); });
    }
    btn.addEventListener("click", open);
    btn.addEventListener("pointerenter", function () { load().catch(function () { }); }, { once: true });
    if (form) form.addEventListener("submit", paint);
    paint();
  });
})();
