// Support pages: ready jawab (canned) ek click mein textarea mein, "sab tick karo", aur bulk bhejne se pehle poochna.
(function () {
    document.querySelectorAll("[data-canned]").forEach(function (btn) {
        btn.addEventListener("click", function () {
            var box = btn.closest("form").querySelector("textarea[name=body]");
            if (!box) return;
            var ready = btn.getAttribute("data-canned"), typed = box.value.trim();
            box.value = typed && typed !== ready && !document.querySelector('[data-canned="' + (window.CSS && CSS.escape ? CSS.escape(typed) : "") + '"]') ? typed + "\n\n" + ready : ready;   // never throw away what was typed
            box.focus();
        });
    });
    var all = document.getElementById("spAll");
    if (all) all.addEventListener("change", function () {
        document.querySelectorAll("#spBulk input[name=ids]").forEach(function (c) { c.checked = all.checked; });
    });
    var bulk = document.getElementById("spBulk");
    if (bulk) {
        var action = bulk.querySelector("[name=action]"), send = bulk.querySelector(".sp-many button[type=submit]"), text = document.getElementById("spBody");
        var paint = function () {
            var v = action.value, quiet = v === "close" || v === "delete";
            send.lastElementChild.textContent = v === "close" ? "Close" : v === "delete" ? "Delete" : "Send";
            text.disabled = quiet; text.placeholder = quiet ? "No message is sent" : "Reply that everyone will get";
        };
        action.addEventListener("change", paint); window.addEventListener("pageshow", paint); paint();
        bulk.addEventListener("submit", function (e) {
            var all = bulk.querySelector("[name=scope]").value === "all", ticked = bulk.querySelectorAll("input[name=ids]:checked").length, v = action.value;
            if (!all && !ticked) { e.preventDefault(); window.alert("Tick at least one request first."); return; }
            var n = all ? bulk.querySelector("[name=scope] option[value=all]").textContent.trim() : ticked + (ticked === 1 ? " ticked request" : " ticked requests");
            var ask = v === "delete" ? "Delete " + n + " forever? This can't be undone." : v === "close" ? "Close " + n + " without a reply?" : "Send to " + n + "?";
            if (!window.confirm(ask)) e.preventDefault();
        });
    }
})();

// Confirm before important actions, and show that a form is sending (no double submit)
(function () {
    document.querySelectorAll("button[data-confirm]").forEach(function (b) {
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
    var url = box.getAttribute("data-url"), lastAt = box.getAttribute("data-last") || "", done = !!box.getAttribute("data-done"), busy = false;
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
                // By time, not by number: a long conversation keeps only its newest 60 messages
                j.messages.filter(function (m) { return m.at > lastAt; }).forEach(function (m) { add(m); lastAt = m.at; });
                var draft = document.querySelector(".sp-reply textarea");
                if (!!j.done !== done && !(draft && draft.value.trim())) location.reload();   // finished or reopened: show the right buttons (not while typing)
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
