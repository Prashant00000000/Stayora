// Stayora service worker: app install ho sake, CSS/JS/photos tez khulein, aur internet na ho to saaf "offline" page.
// Pages (HTML) kabhi cache nahi hote: login / booking / payment hamesha taaza server se aate hain.
const VERSION = "stayora-v6";
const CORE = ["/offline.html", "/js/offline-page.js", "/css/tokens.css", "/css/style.css", "/css/site.css", "/css/app2.css", "/css/features.css", "/css/ui.css", "/css/look.css", "/vendor/anek-1.003/anek-latin.woff2", "/icons/skyline.svg", "/icons/sprite.svg", "/js/site.js", "/icons/icon-192.png", "/favicon.svg"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Page: hamesha network. Network na ho tabhi offline page.
  if (req.mode === "navigate") {
    e.respondWith(fetch(req).catch(() => caches.match("/offline.html")));
    return;
  }

  // Versioned files (/css/x.css?v=<content hash>, /icons/sprite.svg?v=..., /vendor/<name>-<version>/...) never change at the same URL:
  // serve them from the cache straight away, and only go to the network the first time.
  if (/^\/vendor\//.test(url.pathname) || (/^\/(css|js|icons)\//.test(url.pathname) && url.searchParams.has("v"))) {
    e.respondWith(caches.open(VERSION).then((cache) => cache.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) {
        cache.put(req, res.clone());
        // Drop older versions of the same file, so the cache doesn't grow with every deploy
        cache.keys().then((keys) => keys.forEach((k) => {
          const u = new URL(k.url);
          if (u.pathname === url.pathname && u.search !== url.search) cache.delete(k);
        }));
      }
      return res;
    }))));
    return;
  }

  // Other CSS / JS: pehle network (naya deploy turant dikhe), internet na ho to cache
  if (/^\/(css|js)\//.test(url.pathname)) {
    e.respondWith(fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true })));
    return;
  }

  // Icons / photos: cache se turant, peeche se taaza copy (stale-while-revalidate)
  if (/^\/(icons|images|uploads)\//.test(url.pathname) || url.pathname === "/favicon.svg") {
    e.respondWith(caches.open(VERSION).then((cache) => cache.match(req).then((hit) => {
      const fresh = fetch(req).then((res) => { if (res.ok) cache.put(req, res.clone()); return res; }).catch(() => hit);
      return hit || fresh;
    })));
  }
});

// ---------- Notifications (services/push.js sends them, public/js/push.js turns them on) ----------
const onOurSite = (link) => { try { const u = new URL(link || "/notifications", self.location.origin); return u.origin === self.location.origin ? u : new URL("/notifications", self.location.origin); } catch (e) { return new URL("/notifications", self.location.origin); } };

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { /* not ours: a plain text is shown below */ }
  const url = onOurSite(d.link);
  e.waitUntil(self.clients.matchAll({ type: "window" }).then((list) => {
    // The page it is about is open in front of the user: no need to say it twice (Safari wants one for every push)
    const seen = list.some((c) => c.focused && c.visibilityState === "visible" && new URL(c.url).pathname === url.pathname) && !/Version\/[\d.]+.*Safari/.test(self.navigator.userAgent);
    if (seen && d.tag !== "test") return;
    return self.registration.showNotification(d.title || "Stayora", { body: d.body || "", icon: "/icons/icon-192.png", badge: "/icons/badge-96.png", tag: d.tag || "stayora", renotify: true, data: { link: url.pathname + url.search + url.hash, id: d.id || "" } });
  }));
});

// A press opens the page it is about (in the tab that is open already, if there is one) and marks the bell as read
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const d = e.notification.data || {}, url = onOurSite(d.link).href;
  const read = /^[a-f0-9]{24}$/.test(d.id || "") ? fetch("/notifications/" + d.id + "/open", { method: "POST", credentials: "same-origin", redirect: "manual" }).catch(() => { }) : null;
  const open = self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    const c = list.find((x) => x.url === url) || list[0];
    return c ? c.focus().then((w) => (w && w.url !== url && w.navigate ? w.navigate(url) : w)).catch(() => self.clients.openWindow(url)) : self.clients.openWindow(url);
  });
  e.waitUntil(Promise.all([read, open]));
});

// The browser changed its address by itself: tell the server the new one
self.addEventListener("pushsubscriptionchange", (e) => {
  const old = e.oldSubscription;
  if (!old || !old.options) return;
  e.waitUntil(self.registration.pushManager.subscribe(old.options).then((s) => fetch("/push/subscribe", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", Accept: "application/json", "X-Requested-With": "fetch" }, body: JSON.stringify(s) })).catch(() => { }));
});
