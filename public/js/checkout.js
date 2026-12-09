// Checkout page: hold timer, payment tabs, card formatting, Razorpay popup.
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };

  // ----- Hold countdown -----
  var hold = $("ckHold");
  if (hold) {
    var total = 15 * 60 * 1000, ms = Number(hold.dataset.ms) || 0, end = Date.now() + ms;
    var t = $("ckTimer"), fill = $("ckBarFill");
    var tick = function () {
      var left = Math.max(0, end - Date.now());
      var m = Math.floor(left / 60000), s = Math.floor(left % 60000 / 1000);
      t.textContent = String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
      fill.style.width = Math.min(100, left / total * 100) + "%";
      hold.classList.toggle("low", left < 3 * 60 * 1000);
      if (left <= 0) { clearInterval(iv); alert("Your hold on these dates has expired. Please choose your dates again."); location.href = hold.dataset.back; }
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
    form.addEventListener("submit", function () { pay.disabled = true; pay.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Processing payment…'; });
    window.addEventListener("pageshow", function () { pay.disabled = false; pay.innerHTML = '<i class="fa-solid fa-lock"></i> ' + pay.dataset.label; });
    pay.dataset.label = pay.textContent.trim();
  }

  // ----- Razorpay -----
  var rz = $("ckRzp");
  if (rz && window.Razorpay) {
    var err = $("ckRzpErr");
    var show = function (m) { err.hidden = !m; err.textContent = m || ""; };
    rz.addEventListener("click", function () {
      show("");
      var opts = {
        key: rz.dataset.key, order_id: rz.dataset.order, amount: Number(rz.dataset.amount), currency: "INR",
        name: "Stayora", description: "Booking " + rz.dataset.code, theme: { color: "#ff385c" },
        prefill: { name: rz.dataset.name, email: rz.dataset.email },
        handler: function (res) {
          rz.disabled = true; rz.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Confirming…';
          fetch(rz.dataset.verify, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(res) })
            .then(function (r) { return r.json(); })
            .then(function (j) { if (j.ok) location.href = j.redirect; else { show(j.message || "We couldn't confirm the payment."); rz.disabled = false; } })
            .catch(function () { show("Network problem. If money was deducted, your booking will be confirmed automatically."); rz.disabled = false; });
        },
        modal: { ondismiss: function () { rz.disabled = false; } }
      };
      var inst = new window.Razorpay(opts);
      inst.on("payment.failed", function (r) { show((r.error && r.error.description) || "Payment failed. Please try again."); });
      inst.open();
    });
  }
})();
