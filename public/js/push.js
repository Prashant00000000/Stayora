// "Notifications on this device" (views/includes/push-card.ejs). The browser asks for permission only after a press.
(function () {
  "use strict";
  var box = document.querySelector("[data-push]");
  if (!box) return;
  var D = box.dataset, text = box.querySelector("[data-push-text]"), on = box.querySelector("[data-push-on]"), off = box.querySelector("[data-push-off]"), test = box.querySelector("[data-push-test]");
  var works = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

  function post(url, body) {
    return fetch(url, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", Accept: "application/json", "X-Requested-With": "fetch" }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { if (!j.ok) throw new Error(j.message || ""); return j; }); });
  }
  function current() { return navigator.serviceWorker.ready.then(function (reg) { return reg.pushManager.getSubscription(); }); }
  function show(state, say) {
    box.hidden = false; box.dataset.state = state;
    text.textContent = say || D[state === "on" ? "on" : state === "blocked" ? "blocked" : state === "none" ? "none" : "off"];
    on.hidden = state !== "off"; off.hidden = test.hidden = state !== "on";
    on.disabled = off.disabled = test.disabled = false;
  }
  function busy() { on.disabled = off.disabled = test.disabled = true; text.textContent = D.wait; }
  function failed(e) { look(e && e.message ? e.message : D.failed); }
  function look(say) {
    if (!works) { show("none"); return; }
    if (Notification.permission === "denied") { show("blocked"); return; }
    current().then(function (s) { return s && Notification.permission === "granted" ? post("/push/state", { endpoint: s.endpoint }) : { on: false }; })
      .then(function (j) { show(j.on ? "on" : "off", say); }, function () { show("off", say); });
  }
  function bytes(b64) { var s = atob(b64.replace(/-/g, "+").replace(/_/g, "/")), a = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; }

  on.addEventListener("click", function () {
    busy();
    Notification.requestPermission().then(function (p) {
      if (p !== "granted") { show(p === "denied" ? "blocked" : "off"); return; }
      return Promise.all([navigator.serviceWorker.ready, fetch("/push/key", { credentials: "same-origin", headers: { Accept: "application/json", "X-Requested-With": "fetch" } }).then(function (r) { return r.json(); })])
        .then(function (x) {
          if (!x[1].key) throw new Error(D.failed);
          var opts = { userVisibleOnly: true, applicationServerKey: bytes(x[1].key) }, pm = x[0].pushManager;
          // A subscription made with another key can't be used: take it away and ask again
          return pm.subscribe(opts).catch(function () { return pm.getSubscription().then(function (s) { return s ? s.unsubscribe() : null; }).then(function () { return pm.subscribe(opts); }); });
        })
        .then(function (s) { return post("/push/subscribe", s.toJSON()); })
        .then(function () { show("on"); });
    }).catch(failed);
  });
  off.addEventListener("click", function () {
    busy();
    current().then(function (s) { if (!s) return; return post("/push/unsubscribe", { endpoint: s.endpoint }).then(function () { return s.unsubscribe(); }); }).then(function () { show("off"); }).catch(failed);
  });
  test.addEventListener("click", function () {
    busy();
    current().then(function (s) { return post("/push/test", { endpoint: s ? s.endpoint : "" }); }).then(function () { show("on", D.sent); }).catch(failed);
  });
  look();
})();
