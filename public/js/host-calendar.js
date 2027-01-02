// Host calendar: two taps pick the nights to close (first and last), the form below sends them.
(function () {
  "use strict";
  var list = document.getElementById("calListing"), form = document.getElementById("calClose");
  if (!form) return;
  list.addEventListener("change", function () { list.form.submit(); });
  var from = form.elements.from, to = form.elements.to, days = document.querySelectorAll("[data-night]");
  function paint() {
    days.forEach(function (d) {
      var n = d.dataset.night, on = !!from.value && n >= from.value && n <= (to.value || from.value);
      d.classList.toggle("on", on); d.setAttribute("aria-pressed", String(on));
    });
    form.classList.toggle("ready", !!(from.value && to.value));
  }
  document.getElementById("calGrid").addEventListener("click", function (e) {
    var d = e.target.closest("[data-night]"); if (!d) return;
    var n = d.dataset.night;
    if (from.value && from.value === to.value && n > from.value) to.value = n;             // second tap: the last night
    else if (from.value === n && to.value === n) from.value = to.value = "";               // same night again: clear
    else from.value = to.value = n;
    paint();
  });
  from.addEventListener("change", function () { to.min = from.value; if (!to.value || to.value < from.value) to.value = from.value; paint(); });
  to.addEventListener("change", paint);
  paint();
})();
