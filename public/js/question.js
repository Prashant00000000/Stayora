// "Ask the host" page: a press on a common question writes it into the box.
(function () {
  "use strict";
  var box = document.getElementById("qaBody");
  if (!box) return;
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-idea]"); if (!b) return;
    var idea = b.dataset.idea, now = box.value.trim();
    if (now.indexOf(idea) < 0 && now.length + idea.length < 999) box.value = now ? now + " " + idea : idea;
    box.focus();
  });
  var inn = document.querySelector("[name=checkIn]"), out = document.querySelector("[name=checkOut]");
  inn.addEventListener("change", function () { if (inn.value) { out.min = inn.value; if (out.value && out.value <= inn.value) out.value = ""; } });
})();
