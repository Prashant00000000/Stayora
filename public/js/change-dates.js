// "Change dates" page: ready-made dates, a calendar (taken nights are crossed out), and a server check before the button works.
// The server says what the new dates cost; the form sends that difference back, so nobody pays a price they haven't seen.
(function () {
  "use strict";
  var root = document.getElementById("cd");
  if (!root) return;
  var $ = function (id) { return document.getElementById(id); }, D = root.dataset, T = JSON.parse(D.say), paid = Number(D.paid) || 0;
  var taken = {}; JSON.parse(D.taken || "[]").forEach(function (d) { taken[d] = 1; });
  var ISO = function (d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  var nice = function (s) { return new Date(s + "T00:00:00").toLocaleDateString(T.loc, { day: "numeric", month: "short", year: "numeric" }); };
  var inr = function (n) { return "₹" + Number(n).toLocaleString("en-IN"); };
  var put = function (text, v) { return text.replace(/\{(\w+)\}/g, function (m, k) { return v[k] === undefined ? m : v[k]; }); };
  var msg = $("cdMsg"), go = $("cdGo"), goTxt = $("cdGoTxt"), cal = $("cdCal"), fits = document.querySelectorAll(".cd-fit"), seq = 0, fp = null, ok = false;

  function say(text, cls) { msg.hidden = !text; msg.textContent = text || ""; msg.className = "cd-msg " + (cls || ""); }
  function button(on, text) { ok = on; go.disabled = !on; goTxt.textContent = text; }
  function show(a, b) {
    var k = a && b ? Math.round((new Date(b) - new Date(a)) / 864e5) : 0;
    $("cdNew").firstChild.nodeValue = a ? put(T.range, { a: nice(a), b: b ? nice(b) : "…" }) : T.pick;
    $("cdNights").textContent = k ? (k === 1 ? T.one : put(T.more, { n: k })) : "";
    fits.forEach(function (f) { f.setAttribute("aria-pressed", String(f.dataset.in === a && f.dataset.out === b)); });
  }
  // The difference: to pay, or what comes back. Without an answer from the server: nothing.
  function money(q) {
    var d = q ? q.diff : 0;
    $("cdDiff").value = d;
    $("cdMoney").className = d > 0 ? "pay" : d < 0 ? "back" : "";
    $("cdPayLabel").textContent = d < 0 ? T.toGet : T.toPay;
    $("cdPay").textContent = inr(Math.abs(d));
    $("cdPayNote").textContent = d ? put(T.total, { a: inr(q.total), b: inr(paid) }) : put(T.paid, { n: inr(paid) });
  }
  function pick(a, b) {
    var my = ++seq;
    $("cdIn").value = a || ""; $("cdOut").value = b || ""; show(a, b); say(""); money(null);
    if (!a || !b) { button(false, a ? T.pickOut : T.pickNew); return; }
    button(false, T.checking);
    fetch(D.url + "?checkIn=" + a + "&checkOut=" + b, { credentials: "same-origin", headers: { Accept: "application/json" } })
      .then(function (r) { return r.json(); })
      .then(function (q) {
        if (my !== seq) return;
        say(q.message || T.again, !q.ok ? "bad" : q.warn ? "warn" : "ok");
        if (!q.ok) { button(false, T.other); return; }
        money(q);
        button(true, q.diff > 0 ? put(T.goPay, { n: inr(q.diff) }) : q.diff < 0 ? put(T.goBack, { n: inr(-q.diff) }) : T.go);
      })
      .catch(function () { if (my === seq) { say(T.fail, "bad"); button(false, T.pickNew); } });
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
    if (window.stayoraCal) window.stayoraCal();
    fp = window.flatpickr($("cdRange"), {
      mode: "range", inline: true, minDate: D.today, maxDate: D.max, showMonths: months(), dateFormat: "Y-m-d", disableMobile: true,
      onDayCreate: function (a, b, inst, el) {
        if (!el.dateObj) return;
        var d = ISO(el.dateObj);
        if (taken[d]) { el.classList.add("bw-booked"); el.title = T.booked; }
        else if (d >= D.in && d < D.out) { el.classList.add("cd-cur"); el.title = T.now; }
      },
      onChange: function (sel) { pick(sel[0] && ISO(sel[0]), sel[1] && ISO(sel[1])); }
    });
    fp.jumpToDate(D.in);
    window.addEventListener("resize", function () {
      var m = months();
      if (m === fp.config.showMonths) return;
      fp.set("showMonths", m); fp.calendarContainer.classList.toggle("multiMonth", m > 1);
    });
  } else say(T.noCal, "bad");

  $("cdForm").addEventListener("submit", function (e) { if (!ok) { e.preventDefault(); say(T.first, "bad"); } });
})();
