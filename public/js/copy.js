// Copy buttons: the address, door code and WiFi password on a booking page (views/includes/copy.ejs)
(function () {
  "use strict";
  if (!navigator.clipboard) return;   // an old browser: the text can still be selected by hand
  document.querySelectorAll("[data-copy]").forEach(function (b) {
    var s = b.querySelector("span"), text = s.textContent, timer;
    b.hidden = false;
    b.addEventListener("click", function () {
      navigator.clipboard.writeText(b.dataset.copy).then(function () {
        s.textContent = b.dataset.done;
        clearTimeout(timer);
        timer = setTimeout(function () { s.textContent = text; }, 2200);
      }, function () { });
    });
  });
})();
