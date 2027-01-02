// Payouts page: shows the fields for UPI or for a bank account (without this script both are there, and the server takes the chosen one)
(function () {
  "use strict";
  var form = document.querySelector("[data-payout-form]");
  if (!form) return;
  function show() {
    var kind = form.querySelector("[name=method]:checked");
    form.querySelectorAll("fieldset[data-for]").forEach(function (f) {
      var on = !!kind && f.getAttribute("data-for") === kind.value;
      f.hidden = f.disabled = !on;
      f.querySelectorAll("input").forEach(function (i) { i.required = on; });
    });
  }
  form.addEventListener("change", show);
  show();
})();
