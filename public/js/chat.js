// Booking page par guest <-> host chat. Har 8 second (tab khula ho to) naye messages laata hai.
(function () {
  "use strict";
  var T = window.stayoraT || function (s) { return s; };
  var box = document.getElementById("chat");
  if (!box) return;
  var url = box.dataset.url, thread = document.getElementById("chatThread"), empty = document.getElementById("chatEmpty");
  var form = document.getElementById("chatForm"), input = document.getElementById("chatBody"), send = document.getElementById("chatSend");
  var lastId = "", seen = {}, busy = false;

  function when(iso) {
    var d = new Date(iso);
    return d.toLocaleString(window.stayoraLoc || "en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  }
  function add(m) {
    if (seen[m.id]) return;
    seen[m.id] = 1; lastId = m.id;
    if (empty) { empty.remove(); empty = null; }
    var row = document.createElement("div");
    row.className = "bd-msg" + (m.mine ? " mine" : "");
    var p = document.createElement("p"); p.textContent = m.body;          // textContent: HTML kabhi nahi chalega
    var t = document.createElement("small"); t.textContent = when(m.at);
    row.appendChild(p); row.appendChild(t);
    thread.appendChild(row);
  }
  function scroll() { thread.scrollTop = thread.scrollHeight; }

  function load() {
    if (busy || document.hidden) return;
    busy = true;
    fetch(url + (lastId ? "?after=" + encodeURIComponent(lastId) : ""), { credentials: "same-origin", headers: { Accept: "application/json", "X-Requested-With": "fetch" } })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j.ok) return;
        var before = thread.children.length;
        (j.messages || []).forEach(add);
        if (empty) empty.textContent = T("No messages yet. Say hello!");
        if (thread.children.length !== before) scroll();
      })
      .catch(function () { /* agli baar */ })
      .then(function () { busy = false; });
  }
  load();
  setInterval(load, 8000);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) load(); });

  if (!form) return;
  input.addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); form.requestSubmit ? form.requestSubmit() : form.submit(); } });
  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var body = input.value.trim();
    if (!body) return;
    send.disabled = true;
    fetch(url, {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json", "X-Requested-With": "fetch" },
      body: "body=" + encodeURIComponent(body)
    })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j.ok) { window.stayoraTell(j.message || T("Couldn't send the message.")); return; }
        input.value = ""; add(j.message); scroll();
      })
      .catch(function () { window.stayoraTell(T("Network problem. Please try again.")); })
      .then(function () { send.disabled = false; input.focus(); });
  });
})();
