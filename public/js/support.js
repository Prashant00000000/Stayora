// Support pages: ready jawab (canned) ek click mein textarea mein, "sab tick karo", aur bulk bhejne se pehle poochna.
(function () {
    document.querySelectorAll("[data-canned]").forEach(function (btn) {
        btn.addEventListener("click", function () {
            var box = btn.closest("form").querySelector("textarea[name=body]");
            if (!box) return;
            box.value = btn.getAttribute("data-canned");
            box.focus();
        });
    });
    var all = document.getElementById("spAll");
    if (all) all.addEventListener("change", function () {
        document.querySelectorAll("#spBulk input[name=ids]").forEach(function (c) { c.checked = all.checked; });
    });
    var bulk = document.getElementById("spBulk");
    if (bulk) bulk.addEventListener("submit", function (e) {
        var scope = bulk.querySelector("[name=scope]").value;
        var n = scope === "all" ? bulk.querySelector("[name=scope] option[value=all]").textContent.trim() : bulk.querySelectorAll("input[name=ids]:checked").length + " ticked request(s)";
        if (!window.confirm("Send to " + n + "?")) e.preventDefault();
    });
})();
