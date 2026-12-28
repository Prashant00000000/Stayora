// "Change dates" page: ready-made dates, a calendar (taken nights are crossed out), and a server check before the button works.
(function () {
  "use strict";
  var root = document.getElementById("cd");
  if (!root) return;
  var $ = function (id) { return document.getElementById(id); }, D = root.dataset;
  var taken = {}; JSON.parse(D.taken || "[]").forEach(function (d) { taken[d] = 1; });
  var ISO = function (d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  var nice = function (s) { return new Date(s + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }); };
  var msg = $("cdMsg"), go = $("cdGo"), goTxt = $("cdGoTxt"), cal = $("cdCal"), fits = document.querySelectorAll(".cd-fit"), seq = 0, fp = null, ok = false;

  function say(text, cls) { msg.hidden = !text; msg.textContent = text || ""; msg.className = "cd-msg " + (cls || ""); }
  function button(on, text) { ok = on; go.disabled = !on; goTxt.textContent = text; }
  function show(a, b) {
    var k = a && b ? Math.round((new Date(b) - new Date(a)) / 864e5) : 0;
    $("cdNew").firstChild.nodeValue = a ? (b ? nice(a) + " to " + nice(b) : nice(a) + " to …") : "Pick dates";
    $("cdNights").textContent = k ? k + " night" + (k > 1 ? "s" : "") : "";
    fits.forEach(function (f) { f.setAttribute("aria-pressed", String(f.dataset.in === a && f.dataset.out === b)); });
  }
  function pick(a, b) {
    var my = ++seq;
    $("cdIn").value = a || ""; $("cdOut").value = b || ""; show(a, b); say("");
    if (!a || !b) { button(false, a ? "Pick your checkout" : "Pick new dates"); return; }
    button(false, "Checking…");
    fetch(D.url + "?checkIn=" + a + "&checkOut=" + b, { credentials: "same-origin", headers: { Accept: "application/json" } })
      .then(function (r) { return r.json(); })
      .then(function (q) {
        if (my !== seq) return;
        say(q.message || "Please try again.", !q.ok ? "bad" : q.warn ? "warn" : "ok");
        button(!!q.ok, q.ok ? "Change dates" : "Pick other dates");
      })
      .catch(function () { if (my === seq) { say("Couldn't check these dates. Please try again.", "bad"); button(false, "Pick new dates"); } });
  }
  fits.forEach(function (f) {
    f.addEventListener("click", function () {
      if (fp) { fp.setDate([f.dataset.in, f.dataset.out], false); fp.jumpToDate(f.dataset.in); }
      pick(f.dataset.in, f.dataset.out);
    });
  });

  // Two months side by side where they fit, one on a phone
  function months() { return cal.clientWidth >= 600 ? 2 : 1; }
  if (window.flatpickr) {
    fp = window.flatpickr($("cdRange"), {
      mode: "range", inline: true, minDate: D.today, maxDate: D.max, showMonths: months(), dateFormat: "Y-m-d", disableMobile: true,
      onDayCreate: function (a, b, inst, el) {
        if (!el.dateObj) return;
        var d = ISO(el.dateObj);
        if (taken[d]) { el.classList.add("bw-booked"); el.title = "Booked"; }
        else if (d >= D.in && d < D.out) { el.classList.add("cd-cur"); el.title = "Your dates now"; }
      },
      onChange: function (sel) { pick(sel[0] && ISO(sel[0]), sel[1] && ISO(sel[1])); }
    });
    fp.jumpToDate(D.in);
    window.addEventListener("resize", function () {
      var m = months();
      if (m === fp.config.showMonths) return;
      fp.set("showMonths", m); fp.calendarContainer.classList.toggle("multiMonth", m > 1);
    });
  } else say("Couldn't load the calendar. Please refresh the page.", "bad");

  $("cdForm").addEventListener("submit", function (e) { if (!ok) { e.preventDefault(); say("Please choose your new dates first.", "bad"); } });
})();
