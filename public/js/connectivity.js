// Connection banner: tells the user when their internet is gone, when Stayora's server can't be reached
// (internet fine), and when things work again.
//
//   offline  the browser says there is no network (navigator.onLine false, "offline" event)
//   server   the browser is online but /healthz doesn't answer within 5 s (or answers with an error)
//   ok       /healthz answered
//
// /healthz is asked only when something suggests a problem: the "online" event, a request from one of our
// scripts to this site failing (or 502/503/504), a form sent while in a problem state, or a retry while the
// server is down (5 s, 10 s, 20 s, 40 s, then every 60 s, only while the tab is visible). Never while all is well.
//
// Forms: while offline (or while the server is down), sending a form is stopped before anything leaves the page,
// so what the user typed stays where it is and nothing is sent twice. Nothing is ever re-sent automatically:
// the user presses the button again when the banner says things work. Nothing is written to localStorage or
// sessionStorage. Payment pages are not touched (their own scripts handle errors).
(function () {
    "use strict";
    var T = window.stayoraT || function (s) { return s; };
    if (window.__stayoraConn) return;   // loaded twice: keep the first

    var HEALTH = "/healthz";
    var TIMEOUT_MS = 5000;
    var BACK_MS = 4000;                  // how long "back online" stays
    var RETRY_MS = [5000, 10000, 20000, 40000, 60000];
    var MSG = {
        offline: T("You're offline. Check your internet connection. Some Stayora features may be temporarily unavailable."),
        server: T("Stayora can't be reached right now. Your internet connection is working, and we'll keep checking."),
        back: T("You're back online! You can continue using Stayora."),
        serverBack: T("Stayora is reachable again. You can continue using Stayora."),
        heldOffline: T("You're offline, so this wasn't sent. Your entries are still here. Send it again when you're back online."),
        heldServer: T("Stayora can't be reached right now, so this wasn't sent. Your entries are still here. Try again in a moment.")
    };
    var ICON = { offline: "fa-wifi", server: "fa-server", ok: "fa-circle-check" };

    var state = "ok";
    var bar = null, textEl = null, iconEl = null, retryBtn = null;
    var hideTimer = 0, retryTimer = 0, retryN = 0, pending = null;
    var nativeFetch = window.fetch;

    function build() {
        if (bar) return;
        bar = document.createElement("div");
        bar.className = "sx-conn";
        bar.setAttribute("role", "status");
        bar.setAttribute("aria-live", "polite");
        bar.hidden = true;
        iconEl = document.createElement("i");
        iconEl.setAttribute("aria-hidden", "true");
        textEl = document.createElement("span");
        textEl.className = "sx-conn-text";
        retryBtn = document.createElement("button");
        retryBtn.type = "button";
        retryBtn.className = "sx-conn-retry";
        retryBtn.textContent = T("Try again");
        retryBtn.addEventListener("click", function () { check(); });   // only asks /healthz, never re-sends anything
        var close = document.createElement("button");
        close.type = "button";
        close.className = "sx-conn-close";
        close.setAttribute("aria-label", "Dismiss");
        close.innerHTML = "&times;";
        close.addEventListener("click", hide);
        bar.append(iconEl, textEl, retryBtn, close);
        document.body.appendChild(bar);
    }

    function show(text, kind) {
        if (!document.body) return;
        build();
        clearTimeout(hideTimer);
        bar.className = "sx-conn is-" + kind;
        iconEl.className = "fa-solid " + ICON[kind];
        textEl.textContent = text;
        retryBtn.hidden = kind !== "server";
        bar.hidden = false;
    }

    function hide() { clearTimeout(hideTimer); if (bar) bar.hidden = true; }

    // Only a change of state shows something: the same state again (repeated events) shows nothing new
    function set(next) {
        if (next === state) return;
        var prev = state;
        state = next;
        clearTimeout(retryTimer);
        if (next === "ok") {
            retryN = 0;
            show(prev === "offline" ? MSG.back : MSG.serverBack, "ok");
            hideTimer = setTimeout(hide, BACK_MS);
        } else {
            show(next === "offline" ? MSG.offline : MSG.server, next);
            if (next === "server") schedule();
        }
    }

    // One /healthz request at a time, with a timeout. true = Stayora answered.
    function ping() {
        if (pending) return pending;
        var ctl = typeof AbortController === "function" ? new AbortController() : null;
        var timer = setTimeout(function () { if (ctl) ctl.abort(); }, TIMEOUT_MS);
        pending = nativeFetch.call(window, HEALTH + "?t=" + Date.now(), { cache: "no-store", credentials: "omit", signal: ctl ? ctl.signal : undefined })
            .then(function (r) { return r.ok; }, function () { return false; })
            .then(function (ok) { clearTimeout(timer); pending = null; return ok; });
        return pending;
    }

    function check() {
        if (!navigator.onLine) { set("offline"); return Promise.resolve(false); }
        return ping().then(function (ok) {
            if (!navigator.onLine) { set("offline"); return false; }
            set(ok ? "ok" : "server");
            return ok;
        });
    }

    function schedule() {
        clearTimeout(retryTimer);
        if (state !== "server" || document.hidden) return;
        retryTimer = setTimeout(function () {
            retryN++;
            check().then(function () { if (state === "server") schedule(); });
        }, RETRY_MS[Math.min(retryN, RETRY_MS.length - 1)]);
    }

    // A request from our own scripts to this site failed: maybe the server is down. Check once.
    function suspect() { if (state === "ok" && !pending) check(); }

    if (typeof nativeFetch === "function") {
        window.fetch = function (input) {
            var p = nativeFetch.apply(window, arguments);
            try {
                var url = new URL(typeof input === "string" ? input : (input && input.url) || String(input), location.href);
                if (url.origin === location.origin && url.pathname !== HEALTH) {
                    p.then(function (r) { if (r.status === 502 || r.status === 503 || r.status === 504) suspect(); },
                        function (e) { if (!e || e.name !== "AbortError") suspect(); });
                }
            } catch (e) { /* only watching: the caller still gets its own result */ }
            return p;   // the caller's request is never changed or repeated
        };
    }

    // Runs before every other submit handler (capture on window). Stops the form from leaving the page.
    window.addEventListener("submit", function (e) {
        var offline = !navigator.onLine;
        if (!offline && state !== "server") return;
        e.preventDefault();
        e.stopImmediatePropagation();
        show(offline ? MSG.heldOffline : MSG.heldServer, offline ? "offline" : "server");
        if (!offline) check();
    }, true);

    window.addEventListener("offline", function () { set("offline"); });
    window.addEventListener("online", function () { check(); });
    document.addEventListener("visibilitychange", function () {
        if (document.hidden) { clearTimeout(retryTimer); return; }
        if (state !== "ok") check();
    });
    // Back/forward cache: the page may come back after the network changed
    window.addEventListener("pageshow", function (e) {
        if (!e.persisted) return;
        if (!navigator.onLine) set("offline");
        else if (state !== "ok") check();
    });

    if (!navigator.onLine) {
        if (document.body) set("offline");
        else document.addEventListener("DOMContentLoaded", function () { if (!navigator.onLine) set("offline"); });
    }

    window.__stayoraConn = { state: function () { return state; }, check: check };
})();
