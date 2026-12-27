// Refunds, payments and admin payments: show that a button is working ("are you sure?" is in ask.js)
// (and stop double clicks) while the request runs
(function () {
    document.querySelectorAll("form[data-busy]").forEach(function (f) {
        f.addEventListener("submit", function () {
            var b = f.querySelector("button[type=submit]");
            if (!b) return;
            if (b.disabled) return;
            setTimeout(function () { b.disabled = true; b.textContent = f.getAttribute("data-busy"); }, 0);
        });
    });
})();
