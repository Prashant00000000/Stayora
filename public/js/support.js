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

// Confirm before important actions, and show that a form is sending (no double submit)
(function () {
    document.querySelectorAll("button[data-confirm]").forEach(function (b) {
        if (b.closest("#spBulk")) return;   // the bulk form asks above
        b.addEventListener("click", function (e) { if (!window.confirm(b.getAttribute("data-confirm"))) e.preventDefault(); });
    });
    document.querySelectorAll("form[data-busy]").forEach(function (f) {
        f.addEventListener("submit", function () {
            var b = f.querySelector("button[type=submit]");
            if (b) setTimeout(function () { b.disabled = true; b.textContent = f.getAttribute("data-busy"); }, 0);
        });
    });
})();

// Live conversation: while the page is open and visible, ask for new messages every 8 seconds
(function () {
    var box = document.getElementById("spLive");
    if (!box || !window.fetch) return;
    var url = box.getAttribute("data-url"), count = Number(box.getAttribute("data-count")) || 0, busy = false;
    var thread = document.getElementById("spThread");
    function fmt(iso) {
        try { return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }); } catch (e) { return ""; }
    }
    function add(m) {
        var d = document.createElement("div");
        d.className = "sp-msg " + (m.system ? "sp-system" : m.from === "admin" ? "sp-admin" : "sp-user") + " sp-new";
        var h = document.createElement("div"); h.className = "sp-msg-h";
        var b = document.createElement("b"); b.textContent = m.name;
        var s = document.createElement("small"); s.textContent = fmt(m.at);
        h.appendChild(b); h.appendChild(s); d.appendChild(h);
        var p = document.createElement("p"); p.textContent = m.body; d.appendChild(p);
        if (m.attachment && /^(https:\/\/|\/uploads\/)/.test(m.attachment)) {
            var a = document.createElement("a"); a.className = "sp-attach"; a.href = m.attachment; a.target = "_blank"; a.rel = "noopener noreferrer";
            var img = document.createElement("img"); img.src = m.attachment; img.alt = "Screenshot"; img.loading = "lazy"; a.appendChild(img); d.appendChild(a);
        }
        thread.appendChild(d);
    }
    function tick() {
        if (busy || document.hidden) return;
        busy = true;
        fetch(url, { headers: { "x-requested-with": "fetch", accept: "application/json" }, credentials: "same-origin" })
            .then(function (r) { return r.ok ? r.json() : null; })
            .then(function (j) {
                if (!j || !j.ok) return;
                var st = document.getElementById("spStatus");
                if (st && st.textContent !== j.label) { st.textContent = j.label; st.className = "chip " + j.tone; }
                var pr = document.getElementById("spPresence");
                if (pr) {
                    pr.className = "sp-presence " + (j.online ? "on" : "off");
                    pr.lastElementChild.textContent = j.online ? "Our support team is online. New replies appear here automatically." : "Our support team is currently unavailable. Leave us a message and we will get back to you.";
                }
                if (j.count > count) {
                    var fresh = j.messages.slice(Math.max(0, j.messages.length - (j.count - count)));
                    fresh.forEach(add);
                    count = j.count;
                    if (/resolved|closed/.test(j.status)) location.reload();   // show the reopen form
                }
                var seen = document.getElementById("spSeen"), last = j.messages[j.messages.length - 1];
                if (seen && last && last.from === "user") seen.textContent = j.seenByStayora && j.seenByStayora >= last.at ? "Seen by Stayora" : "Sent";
            })
            .catch(function () { })
            .then(function () { busy = false; });
    }
    setInterval(tick, 8000);
    document.addEventListener("visibilitychange", tick);
})();

// "What do you need help with?" chips fill in the problem type
(function () {
    var sel = document.getElementById("spCategory");
    if (!sel) return;
    document.querySelectorAll("[data-pick]").forEach(function (b) {
        b.addEventListener("click", function () {
            sel.value = b.getAttribute("data-pick");
            var subj = document.querySelector(".sp-form input[name=subject]");
            if (subj && !subj.value) subj.value = b.textContent.trim();
            (document.querySelector(".sp-form textarea[name=body]") || sel).focus();
        });
    });
})();
