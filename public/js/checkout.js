// Checkout page: hold timer, payment tabs, card formatting, Razorpay popup.
(function () {
  "use strict";
  var T = window.stayoraT || function (s) { return s; };
  var $ = function (id) { return document.getElementById(id); };

  // ----- Hold countdown -----
  var hold = $("ckHold");
  if (hold) {
    var total = 15 * 60 * 1000, ms = Number(hold.dataset.ms) || 0, end = Date.now() + ms;
    var clock = $("ckTimer"), fill = $("ckBarFill");
    var tick = function () {
      var left = Math.max(0, end - Date.now());
      var m = Math.floor(left / 60000), s = Math.floor(left % 60000 / 1000);
      clock.textContent = String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
      fill.style.width = Math.min(100, left / total * 100) + "%";
      hold.classList.toggle("low", left < 3 * 60 * 1000);
      if (left <= 0) { clearInterval(iv); window.stayoraTell(T("Your hold on these dates has expired. Please choose your dates again.")).then(function () { location.href = hold.dataset.back; }); }
    };
    var iv = setInterval(tick, 1000); tick();
  }

  // ----- Sandbox form -----
  var form = $("ckForm");
  if (form) {
    var method = $("ckMethod");
    var tabs = form.querySelectorAll(".ck-tabs button"), panes = form.querySelectorAll(".ck-pane");
    tabs.forEach(function (b) {
      b.addEventListener("click", function () {
        method.value = b.dataset.m;
        tabs.forEach(function (x) { x.classList.toggle("on", x === b); });
        panes.forEach(function (p) { p.classList.toggle("on", p.dataset.pane === b.dataset.m); });
      });
    });

    var num = $("ckNum"), exp = $("ckExp"), cvv = $("ckCvv");
    var brandOf = function (n) {
      if (/^4/.test(n)) return "visa";
      if (/^(5[1-5]|2(2[2-9][1-9]|2[3-9]\d|[3-6]\d\d|7[01]\d|720))/.test(n)) return "mastercard";
      if (/^3[47]/.test(n)) return "amex";
      if (/^(60|65|81|82|508)/.test(n)) return "rupay";
      return "";
    };
    num.addEventListener("input", function () {
      var d = num.value.replace(/\D/g, "").slice(0, 19), b = brandOf(d);
      num.value = (b === "amex" ? d.replace(/^(\d{0,4})(\d{0,6})(\d{0,5}).*/, function (_, a, c, e) { return [a, c, e].filter(Boolean).join(" "); }) : d.replace(/(\d{4})(?=\d)/g, "$1 "));
      cvv.maxLength = b === "amex" ? 4 : 3;
      form.querySelectorAll(".ck-brands span").forEach(function (s) { s.classList.toggle("on", s.dataset.b === b); });
    });
    exp.addEventListener("input", function () {
      var d = exp.value.replace(/\D/g, "").slice(0, 4);
      if (d.length >= 3) d = d.slice(0, 2) + "/" + d.slice(2);
      exp.value = d;
    });
    cvv.addEventListener("input", function () { cvv.value = cvv.value.replace(/\D/g, ""); });

    var pay = $("ckPay");
    form.addEventListener("submit", function () { pay.disabled = true; pay.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> ' + T("Processing payment…"); });
    window.addEventListener("pageshow", function () { pay.disabled = false; pay.innerHTML = '<i class="fa-solid fa-lock"></i> ' + pay.dataset.label; });
    pay.dataset.label = pay.textContent.trim();
  }

  // ----- Razorpay -----
  var rz = $("ckRzp");
  if (rz && window.Razorpay) {
    var err = $("ckRzpErr");
    var show = function (m) { err.hidden = !m; err.textContent = m || ""; };
    var label = rz.innerHTML;
    var reset = function () { rz.disabled = false; rz.innerHTML = label; delete rz.dataset.confirming; };
    // Razorpay shows the chosen method first (its "config.display" blocks); the other methods stay below it
    var NAMES = { upi: "UPI", card: "Cards", netbanking: "Netbanking", wallet: "Wallets" };
    var displayFor = function (m) {
      if (!NAMES[m]) return undefined;
      return { display: { blocks: { chosen: { name: "Pay with " + NAMES[m], instruments: [{ method: m }] } }, sequence: ["block.chosen"], preferences: { show_default_blocks: true } } };
    };
    var chosen = null;
    var open = function () {
      if (rz.disabled) return;
      show("");
      rz.disabled = true; rz.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> ' + T("Opening secure checkout…");
      var opts = {
        key: rz.dataset.key, order_id: rz.dataset.order, amount: Number(rz.dataset.amount), currency: "INR",
        name: "Stayora", description: "Booking " + rz.dataset.code, theme: { color: "#ff385c" },
        prefill: { name: rz.dataset.name, email: rz.dataset.email },
        handler: function (res) {
          rz.disabled = true; rz.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> ' + T("Confirming…"); rz.dataset.confirming = "1";
          fetch(rz.dataset.verify, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(res) })
            .then(function (r) { return r.json(); })
            .then(function (j) { if (j.ok) location.href = j.redirect; else { show(j.message || T("We couldn't confirm the payment. If money was deducted, it will be confirmed or refunded automatically.")); reset(); } })
            .catch(function () { show(rz.dataset.move ? T("Network problem while confirming. If money was deducted, your dates will be changed automatically, or the money refunded. Please check My trips in a minute instead of paying again.")
              : T("Network problem while confirming. If money was deducted, your booking will be confirmed automatically, or the money refunded. Please check My trips in a minute instead of paying again.")); reset(); });
        },
        modal: { ondismiss: function () { if (!rz.dataset.confirming) { reset(); if (!err.textContent) show(T("Payment cancelled. No money was taken. You can try again while your dates are held.")); } } }
      };
      var cfg = displayFor(chosen);
      if (cfg) opts.config = cfg;
      try {
        var inst = new window.Razorpay(opts);
        // The bank said no. The guest can try again in the same window; the server is told by Razorpay's webhook.
        inst.on("payment.failed", function (r) { show(((r.error && r.error.description) || T("Payment failed.")) + " " + (rz.dataset.move ? T("Your booking keeps its old dates.") : T("No booking was confirmed.")) + " " + T("You can try again with another method.")); });
        inst.open();
        rz.innerHTML = label;
      } catch (e) { show(T("The payment window could not open. Please check your connection and try again.")); reset(); }
    };
    rz.addEventListener("click", open);
    // Method tiles: pick one and the Razorpay window opens on it
    document.querySelectorAll(".pm-m[data-method]").forEach(function (b) {
      b.addEventListener("click", function () {
        chosen = b.dataset.method;
        document.querySelectorAll(".pm-m[data-method]").forEach(function (x) { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
        open();
      });
    });
  } else if (rz) {
    // Razorpay's script did not load (offline or blocked by an extension)
    var noScript = function () { var e = $("ckRzpErr"); e.hidden = false; e.textContent = T("The secure payment window could not load. Check your internet connection or turn off ad blockers for this page, then reload."); };
    rz.addEventListener("click", noScript);
    document.querySelectorAll(".pm-m[data-method]").forEach(function (b) { b.addEventListener("click", noScript); });
  }
})();
