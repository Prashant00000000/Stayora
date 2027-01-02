// Listing page par booking widget: date range calendar (booked dates cut ke dikhti hain), live price, "kitni raatein khaali hain".
(function () {
  "use strict";
  var T = window.stayoraT || function (s) { return s; };
  var root = document.getElementById("bw");
  // Form na ho (apni / demo / suspended listing) to kuch nahi karna
  if (!root || !document.getElementById("bwForm") || !window.flatpickr) return;
  var $ = function (id) { return document.getElementById(id); };

  var LID = root.dataset.id, AUTH = root.dataset.auth === "1", NEED_VERIFY = root.dataset.verify === "1";
  // Button ka text: login nahi -> login, email verify nahi -> verify, warna Reserve
  var readyText = function () { return !AUTH ? T("Log in to reserve") : NEED_VERIFY ? T("Verify email to reserve") : T("Reserve"); };
  var inr = function (n) { return "₹" + Math.round(n).toLocaleString("en-IN"); };
  var ISO = function (d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  var LOC = window.stayoraLoc || "en-IN";
  if (window.stayoraCal) window.stayoraCal();

  var form = $("bwForm"), go = $("bwGo"), goTxt = $("bwGoTxt"), msg = $("bwMsg"), slots = $("bwSlots"), brk = $("bwBreak");
  var inEl = $("bwIn"), outEl = $("bwOut"), inTxt = $("bwInTxt"), outTxt = $("bwOutTxt"), guests = $("bwGuests"), pick = $("bwDates");
  var booked = {}, ready = false, quoteSeq = 0, fp = null, valid = false;
  var coupon = $("bwCoupon"), couponGo = $("bwCouponGo"), couponMsg = $("bwCouponMsg");
  function couponSay(text, ok) { couponMsg.hidden = !text; couponMsg.textContent = text || ""; couponMsg.className = "bw-coupon-msg" + (ok ? " ok" : " bad"); }
  function row(id, show) { $(id).hidden = !show; }
  var couponBad = false;   // galat coupon ke saath Reserve nahi (server bhi mana karta)

  function say(text, ok) { msg.hidden = !text; msg.textContent = text || ""; msg.className = "bw-msg" + (ok ? " ok" : ""); }
  // Dates booked: sorry + unhi dates ke liye milti-julti khaali jagahon ka link
  function sayTaken(text) {
    say(text, false);
    var a = document.createElement("a");
    a.href = "/listings/" + encodeURIComponent(LID) + "?checkIn=" + inEl.value + "&checkOut=" + outEl.value + "#similar";
    a.textContent = " " + T("See similar places free on these dates");
    msg.appendChild(a);
  }
  function setBtn(enabled, text) { go.disabled = !enabled; goTxt.textContent = text; }
  function reset() { valid = false; brk.hidden = true; setBtn(false, T("Select dates")); }

  // Raat-wise check: check-in se checkout se PEHLE tak koi raat booked na ho (checkout wala din free hota hai)
  function rangeFree(start, end) {
    for (var d = new Date(start); d < end; d.setDate(d.getDate() + 1)) { if (booked[ISO(d)]) return false; }
    return true;
  }

  function freeNightsIn(year, month, today) {
    var n = 0, last = new Date(year, month + 1, 0).getDate();
    for (var day = 1; day <= last; day++) {
      var d = new Date(year, month, day);
      if (ISO(d) < today) continue;
      if (!booked[ISO(d)]) n++;
    }
    return n;
  }

  function updateSlots(inst, today) {
    if (!ready) return;
    var y = inst.currentYear, m = inst.currentMonth, left = freeNightsIn(y, m, today);
    var upto = new Date(y, m + 1, 0).getDate();
    var month = new Date(y, m, 1).toLocaleDateString(LOC, { month: "long" });
    slots.innerHTML = left === 0
      ? '<i class="fa-solid fa-circle-xmark"></i> ' + T("Fully booked in {month}", { month: month }) + (document.getElementById("similar") ? ' · <a href="#similar">' + T("see similar places") + "</a>" : "")
      : '<i class="fa-solid fa-circle-check"></i> ' + T("{n} of {all} nights open in {month}", { n: left, all: upto, month: month });
    slots.className = "bw-slots " + (left === 0 ? "bad" : left <= 5 ? "low" : "ok");
  }

  function quote() {
    if (!outEl.value || !inEl.value) return;
    var my = ++quoteSeq;
    setBtn(false, T("Checking…"));
    var code = (coupon.value || "").trim();
    fetch("/listings/" + encodeURIComponent(LID) + "/quote?checkIn=" + inEl.value + "&checkOut=" + outEl.value + "&guests=" + guests.value + (code ? "&coupon=" + encodeURIComponent(code) : ""), { credentials: "same-origin", headers: { Accept: "application/json" } })
      .then(function (r) { return r.json(); })
      .then(function (q) {
        if (my !== quoteSeq) return;
        if (!q.ok) { say(q.message, false); reset(); return; }
        if (!q.available) { sayTaken(T("Sorry, those dates just got booked. Pick other dates, or:")); reset(); return; }
        say("");
        var nn = function (k) { return k > 1 ? T("{n} nights", { n: k }) : T("1 night"); };
        var wd = q.weekdayNights, wk = q.weekendNights || 0;
        // Sirf weekend raatein hon to pehli line weekend ki
        if (wk && !wd) { $("bwCalc").textContent = inr(q.weekendPrice) + " × " + nn(wk) + " " + T("(weekend)"); $("bwBase").textContent = inr(q.weekendPrice * wk); row("bwWkRow", false); }
        else {
          $("bwCalc").textContent = inr(q.pricePerNight) + " × " + nn(wk ? wd : q.nights);
          $("bwBase").textContent = inr(q.pricePerNight * (wk ? wd : q.nights));
          row("bwWkRow", !!wk);
          if (wk) { $("bwWkCalc").textContent = inr(q.weekendPrice) + " × " + nn(wk) + " " + T("(weekend)"); $("bwWk").textContent = inr(q.weekendPrice * wk); }
        }
        row("bwLenRow", q.lengthDiscount > 0);
        if (q.lengthDiscount > 0) { $("bwLenL").textContent = T("Long stay discount") + " (" + Math.round(q.lengthDiscountRate * 100) + "%)"; $("bwLen").textContent = "−" + inr(q.lengthDiscount); }
        $("bwFee").textContent = inr(q.serviceFee);
        $("bwTaxL").textContent = "GST (" + Math.round(q.taxRate * 100) + "%)"; $("bwTax").textContent = inr(q.tax);
        row("bwCpRow", q.couponDiscount > 0);
        if (q.couponDiscount > 0) { $("bwCpL").textContent = T("Coupon") + " " + q.couponCode; $("bwCp").textContent = "−" + inr(q.couponDiscount); }
        couponBad = !!(code && q.couponError);
        if (code) couponSay(q.couponError || (q.couponDiscount > 0 ? T("Coupon applied. You save {n}.", { n: inr(q.couponDiscount) }) : ""), !q.couponError);
        else couponSay("");
        $("bwTotal").textContent = inr(q.total);
        brk.hidden = false; valid = true;
        setBtn(true, readyText());
      })
      .catch(function () { if (my === quoteSeq) { say(T("Couldn't check the price. Please try again."), false); reset(); } });
  }

  function onPick(sel) {
    reset(); say("");
    if (sel.length === 0) { inEl.value = outEl.value = ""; inTxt.textContent = outTxt.textContent = T("Add date"); return; }
    var a = sel[0], b = sel[1];
    inEl.value = ISO(a); inTxt.textContent = a.toLocaleDateString(LOC, { day: "numeric", month: "short" });
    if (!b) { outEl.value = ""; outTxt.textContent = T("Add date"); return; }
    outEl.value = ISO(b); outTxt.textContent = b.toLocaleDateString(LOC, { day: "numeric", month: "short" });
    if (!rangeFree(a, b)) { sayTaken(T("Sorry, some nights in this range are already booked. Pick other dates, or:")); return; }
    quote();
  }

  function init(data) {
    (data.unavailable || []).forEach(function (d) { booked[d] = 1; });
    ready = true;
    fp = flatpickr($("bwRange"), {
      mode: "range", minDate: data.today, maxDate: data.maxDate, showMonths: window.innerWidth > 760 ? 2 : 1,
      dateFormat: "Y-m-d", disableMobile: true, positionElement: pick, static: false, animate: true,
      onReady: function (sel, str, inst) { updateSlots(inst, data.today); },
      onMonthChange: function (sel, str, inst) { updateSlots(inst, data.today); },
      onYearChange: function (sel, str, inst) { updateSlots(inst, data.today); },
      onDayCreate: function (a, b, inst, el) {
        var d = el.dateObj; if (!d) return;
        if (booked[ISO(d)]) { el.classList.add("bw-booked"); el.title = T("Booked"); }
      },
      onChange: function (sel) { onPick(sel); }
    });
    pick.addEventListener("click", function () { fp.open(); });
    // Coming from a search with dates (or back from the login page): fill them in. Dates that are taken are left out,
    // the page already says so above.
    var asked = new URLSearchParams(location.search), a = asked.get("checkIn"), b = asked.get("checkOut"), g = asked.get("guests");
    if (/^\d+$/.test(g || "") && guests.querySelector('option[value="' + g + '"]')) guests.value = g;
    if (!/^\d{4}-\d\d-\d\d$/.test(a || "") || !/^\d{4}-\d\d-\d\d$/.test(b || "") || a >= b || a < data.today || a > data.maxDate) return;
    var from = fp.parseDate(a, "Y-m-d"), to = fp.parseDate(b, "Y-m-d");
    if (from && to && rangeFree(from, to)) fp.setDate([from, to], true);
  }

  fetch("/listings/" + encodeURIComponent(LID) + "/availability", { credentials: "same-origin", headers: { Accept: "application/json" } })
    .then(function (r) { if (!r.ok) throw 0; return r.json(); })
    .then(init)
    .catch(function () { say(T("Couldn't load the calendar. Please refresh the page."), false); });

  // "Ask the host" takes the chosen dates along
  var ask = $("bwAsk");
  if (ask) ask.addEventListener("click", function () { ask.href = "/listings/" + encodeURIComponent(LID) + "/ask?guests=" + guests.value + (inEl.value && outEl.value ? "&checkIn=" + inEl.value + "&checkOut=" + outEl.value : ""); });

  guests.addEventListener("change", function () { if (inEl.value && outEl.value) quote(); });
  function applyCoupon() {
    coupon.value = (coupon.value || "").toUpperCase().replace(/\s+/g, "");
    if (!coupon.value) couponBad = false;
    if (inEl.value && outEl.value) quote();
    else couponSay(coupon.value ? T("Choose your dates to see the discount.") : "", true);
  }
  couponGo.addEventListener("click", applyCoupon);
  coupon.addEventListener("input", function () { if (!coupon.value.trim()) { couponBad = false; couponSay(""); } });
  coupon.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); applyCoupon(); } });

  form.addEventListener("submit", function (e) {
    if (!AUTH) { e.preventDefault(); location.href = "/login?next=" + encodeURIComponent(location.pathname + (inEl.value && outEl.value ? "?checkIn=" + inEl.value + "&checkOut=" + outEl.value + "&guests=" + guests.value : "")); return; }
    if (NEED_VERIFY) { e.preventDefault(); location.href = "/profile#verify"; return; }
    if (!valid) { e.preventDefault(); say(T("Please choose your dates first."), false); return; }
    if (couponBad) { e.preventDefault(); coupon.focus(); couponSay(T("Fix or remove the coupon code first."), false); return; }
    go.disabled = true; goTxt.textContent = T("Holding your dates…");
  });
  window.addEventListener("pageshow", function () { if (valid) setBtn(true, readyText()); });
})();
