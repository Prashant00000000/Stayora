// Refunds, payments and admin payments: ask before risky buttons, and show that a button is working
// (and stop double clicks) while the request runs
(function () {
    document.querySelectorAll("button[data-confirm]").forEach(function (b) {
        b.addEventListener("click", function (e) { if (!window.confirm(b.getAttribute("data-confirm"))) e.preventDefault(); });
    });
    document.querySelectorAll("form[data-busy]").forEach(function (f) {
        f.addEventListener("submit", function () {
            var b = f.querySelector("button[type=submit]");
            if (!b) return;
            if (b.disabled) return;
            setTimeout(function () { b.disabled = true; b.textContent = f.getAttribute("data-busy"); }, 0);
        });
    });
})();
