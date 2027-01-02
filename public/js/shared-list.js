// Shared list: copy the invite link, or open the phone's own share sheet.
(function () {
  "use strict";
  var b = document.getElementById("slCopy"), i = document.getElementById("slLink");
  if (!b) return;
  b.addEventListener("click", function () {
    if (navigator.share && window.matchMedia("(pointer: coarse)").matches) { navigator.share({ title: b.dataset.title, url: i.value }).catch(function () { }); return; }
    i.select();
    (navigator.clipboard ? navigator.clipboard.writeText(i.value) : Promise.reject()).catch(function () { document.execCommand("copy"); }).then(function () {
      var s = b.querySelector("span"), old = s.textContent; s.textContent = b.dataset.done; setTimeout(function () { s.textContent = old; }, 2200);
    });
  });
})();
