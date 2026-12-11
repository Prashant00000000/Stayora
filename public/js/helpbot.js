// Smart Help chat box (/support): sawaal server ko bhejo, jawab + buttons dikhao. Free, bina AI.
// Server ka text hamesha textContent se lagta hai (innerHTML nahi), taaki koi HTML/script inject na ho.
(function () {
  "use strict";
  var form = document.getElementById("hbForm");
  if (!form) return;
  var log = document.getElementById("hbLog"), q = document.getElementById("hbQ"), chips = document.getElementById("hbChips");
  var busy = false;

  function bubble(who, lines, actions) {
    var box = document.createElement("div");
    box.className = "hb-msg " + who;
    (lines || []).forEach(function (t) { var p = document.createElement("p"); p.textContent = t; box.appendChild(p); });
    if (actions && actions.length) {
      var row = document.createElement("div");
      row.className = "hb-acts";
      actions.forEach(function (a) {
        if (typeof a.href !== "string" || a.href.charAt(0) !== "/" || a.href.charAt(1) === "/") return;   // sirf apni site ke links
        var l = document.createElement("a");
        l.className = "sx-btn sx-btn-ghost"; l.href = a.href; l.textContent = a.label;
        row.appendChild(l);
      });
      box.appendChild(row);
    }
    log.appendChild(box);
    log.scrollTop = log.scrollHeight;
    return box;
  }

  function ask(payload, shown) {
    if (busy) return;
    busy = true;
    bubble("me", [shown]);
    var wait = bubble("bot", ["…"]);
    var body = new URLSearchParams(payload);
    fetch("/help/ask", { method: "POST", credentials: "same-origin", headers: { "x-requested-with": "fetch", accept: "application/json", "content-type": "application/x-www-form-urlencoded" }, body: body })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        wait.remove();
        if (!d.ok) { bubble("bot", [d.message || "Something went wrong. Please try again."]); return; }
        var acts = (d.actions || []).slice();
        if (d.intent) acts.push({ label: "Still not solved? Request a call", href: "/support#callback" });
        bubble("bot", d.lines, acts);
      })
      .catch(function () { wait.remove(); bubble("bot", ["I couldn't reach the server. Check your internet and try again."]); })
      .then(function () { busy = false; });
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var text = (q.value || "").trim();
    if (!text) { q.focus(); return; }
    q.value = "";
    ask({ q: text }, text);
  });
  chips.addEventListener("click", function (e) {
    var b = e.target.closest("[data-intent]");
    if (b) ask({ intent: b.getAttribute("data-intent") }, b.textContent);
  });
})();
