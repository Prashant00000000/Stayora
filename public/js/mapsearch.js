// The map of the search page: price pins that group when they are close, day and night as it is right now (or later today),
// the usual weather of a month, a budget slider, an area drawn by hand, distance from home and a trip of several stays.
// Sums are in mapmath.js, the stays come from /api/map, trip prices from /api/trip.
(function () {
  "use strict";
  var el = document.getElementById("ixMap"), M = window.MapMath;
  if (!el || !window.L || !M) return;
  var $ = function (id) { return document.getElementById(id); };
  var T = JSON.parse(el.dataset.text), hi = document.documentElement.lang === "hi", LOC = hi ? "hi-IN" : "en-IN";
  var t = function (s, v) { return (T[s] || s).replace(/\{(\w+)\}/g, function (m, k) { return v && v[k] !== undefined ? v[k] : m; }); };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var inr = function (n) { return "₹" + Number(n || 0).toLocaleString("en-IN"); };
  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };
  var ico = function (n) { return '<svg class="ic" aria-hidden="true"><use href="' + el.dataset.sprite + "#i-" + n + '"></use></svg>'; };
  var WX = { snow: ["snow", "Snow"], rain: ["rain", "Rainy"], hot: ["sun", "Hot"], warm: ["sun", "Warm"], cool: ["cloud", "Cool"] };
  var areaBtn = $("ixArea"), hint = $("ixHint"), api = el.dataset.api.replace(/([?&])bbox=[^&]*/g, "$1");

  // ---------- the map: one world, never smaller than its frame ----------
  var map = L.map(el, { scrollWheelZoom: true, zoomSnap: 0.25, wheelPxPerZoomLevel: 90, maxBounds: [[-85, -180], [85, 180]], maxBoundsViscosity: 1 });
  function smallest() { map.setMinZoom(Math.ceil(Math.log2(Math.max(el.clientWidth, el.clientHeight) / 256) * 100) / 100); }
  smallest();
  map.setView([22.5, 79], Math.max(4, map.getMinZoom()));
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, noWrap: true, attribution: "&copy; OpenStreetMap" }).addTo(map);
  window.addEventListener("resize", function () { smallest(); map.invalidateSize(); });
  // The line of a trip lies above the other stays (600), the stays of the trip above their line
  map.createPane("route").style.zIndex = 620; map.getPane("route").style.pointerEvents = "none"; map.createPane("stops").style.zIndex = 640;

  // ---------- state ----------
  var items = [], byId = {}, ready = false, lowest = 0, highest = 0;
  var S = { look: "sky", ahead: 0, month: new Date().getMonth(), kinds: {}, budget: null, area: null, home: null, km: null };
  var sun = M.sunAt(Date.now()), pins = L.layerGroup().addTo(map), drawn = {};
  var tripIds = function () { return trip.stops.map(function (s) { return s.id; }); };

  // ---------- night: a dark veil with a soft edge, painted from the height of the sun ----------
  var SIZE = 256, veil = document.createElement("canvas"), rows = [], cols = [];
  veil.width = veil.height = SIZE; veil.className = "mp-veil";
  for (var i = 0; i < SIZE; i++) {
    var lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (i + 0.5) / SIZE)));
    rows.push([Math.sin(lat), Math.cos(lat)]); cols.push((i + 0.5) / SIZE * 360 - 180);
  }
  var Veil = L.ImageOverlay.extend({ _initImage: function () { this._image = veil; L.DomUtil.addClass(veil, "leaflet-image-layer" + (this._zoomAnimated ? " leaflet-zoom-animated" : "")); veil.onselectstart = L.Util.falseFn; } });
  var night = new Veil("", [[-85.0511, -180], [85.0511, 180]], { interactive: false });
  var sunPin = L.marker([0, 0], { icon: L.divIcon({ className: "mp-sun", html: "<i></i>", iconSize: null }), interactive: false, keyboard: false, zIndexOffset: -500 });
  function paintNight() {
    var g = veil.getContext("2d"), img = g.createImageData(SIZE, SIZE), d = img.data, sd = Math.sin(sun.lat * Math.PI / 180), cd = Math.cos(sun.lat * Math.PI / 180);
    var ch = cols.map(function (l) { return Math.cos((l - sun.lng) * Math.PI / 180); }), k = 0;
    for (var y = 0; y < SIZE; y++) for (var x = 0; x < SIZE; x++, k += 4) {
      var s = rows[y][0] * sd + rows[y][1] * cd * ch[x];                // sine of the height of the sun
      var dark = clamp((0.035 - s) / 0.3, 0, 1); dark = dark * dark * (3 - 2 * dark);
      var glow = Math.max(0, 1 - Math.abs(s + 0.01) / 0.075);           // the orange line where the sun goes up or down
      d[k] = 10 + glow * 230; d[k + 1] = 10 + glow * 115; d[k + 2] = 48; d[k + 3] = Math.max(dark * 200, glow * 84);
    }
    g.putImageData(img, 0, 0);
  }
  var isNight = function (it) { return M.sunHeight(it.lat, it.lng, sun) < -0.8; };
  var sky = function () { return S.look === "sky"; };
  var kindOf = function (it) { return it.w ? M.weather(it.w.c[S.month], it.w.r[S.month]) : ""; };

  // ---------- which stays stay lit? ----------
  function fits(it) {
    if (S.budget !== null && it.p > S.budget) return false;
    if (S.area && !M.inside(it.lat, it.lng, S.area)) return false;
    if (S.km && S.home && it.d > S.km) return false;
    return S.look !== "weather" || !Object.keys(S.kinds).length || !!S.kinds[kindOf(it)];
  }
  var filtering = function () { return S.budget !== null || !!S.area || !!(S.km && S.home) || (S.look === "weather" && Object.keys(S.kinds).length > 0); };

  // ---------- pins ----------
  function pinHtml(it) {
    var k = S.look === "weather" ? kindOf(it) : "", n = tripIds().indexOf(it.id);
    var cls = edge(it) + (sky() && isNight(it) ? " is-night" : "") + (k ? " wx wx-" + k : "") + (n >= 0 ? " in-trip" : "");
    return '<span class="mp-pin' + cls + '">' + (n >= 0 ? "<em>" + (n + 1) + "</em>" : "") + (k ? ico(WX[k][0]) + it.w.c[S.month] + "°" : inr(it.p)) + "</span>";
  }
  function groupHtml(list) {
    var cls = "", ring = "";
    if (S.look === "weather") {
      var count = {}, from = 0, parts = [];
      list.forEach(function (it) { var k = kindOf(it) || "none"; count[k] = (count[k] || 0) + 1; });
      Object.keys(count).forEach(function (k) { var to = from + count[k] / list.length * 100; parts.push("var(--wx-" + k + ") " + from + "% " + to + "%"); from = to; });
      cls = " wx-ring"; ring = ' style="--ring:conic-gradient(' + parts.join(",") + ')"';
    } else if (sky() && list.filter(isNight).length * 2 > list.length) cls = " is-night";
    return '<span class="mp-group' + cls + '"' + ring + "><b>" + list.length + "</b></span>";
  }
  function put(key, latlng, html, title, make, press) {
    var had = drawn[key];
    if (had) { if (had.html !== html) { had.m.setIcon(make(html)); had.html = html; } had.keep = true; return; }
    var m = L.marker(latlng, { icon: make(html), title: title, alt: title, keyboard: !!press, interactive: !!press, riseOnHover: true, zIndexOffset: press ? 0 : -9000, pane: key.indexOf("trip") === 0 ? "stops" : "markerPane" });
    if (press) m.on("click", press);
    drawn[key] = { m: m.addTo(pins), html: html, keep: true };
  }
  var icon = function (html) { return L.divIcon({ className: "ix-pin", html: html, iconSize: null }); };
  // Close to the edge of the world the pin hangs inwards, or half of its price would be cut off
  var edge = function (it) { return it.lng > 165 ? " at-e" : ""; };
  function draw() {
    var on = [], off = [], z = map.getZoom();
    items.forEach(function (it) { (fits(it) ? on : off).push(it); });
    Object.keys(drawn).forEach(function (k) { drawn[k].keep = false; });
    // The stays of the trip always keep their own pin
    var mine = tripIds(), alone = items.filter(function (it) { return mine.indexOf(it.id) >= 0; });
    on = on.filter(function (it) { return alone.indexOf(it) < 0; }); off = off.filter(function (it) { return alone.indexOf(it) < 0; });
    off.forEach(function (it) { put("off" + it.id, [it.lat, it.lng], '<span class="mp-off"></span>', "", icon, null); });
    alone.forEach(function (it) { put("trip" + it.id, [it.lat, it.lng], pinHtml(it), it.t, icon, function () { openStay(it); }); });
    M.group(on.map(function (it) { return map.project([it.lat, it.lng], z); }), 84, 46).forEach(function (g) {
      var list = g.map(function (n) { return on[n]; }), it = list[0];
      if (list.length === 1) put("one" + it.id, [it.lat, it.lng], pinHtml(it), it.t, icon, function () { openStay(it); });
      else put("many" + it.id + ":" + list.length + ":" + list[list.length - 1].id, [it.lat, it.lng], groupHtml(list), t("{n} stays, press to look closer", { n: list.length }), icon, function () { openGroup(list); });
    });
    Object.keys(drawn).forEach(function (k) { if (!drawn[k].keep) { pins.removeLayer(drawn[k].m); delete drawn[k]; } });
    on = on.concat(alone.filter(fits));
    hint.hidden = on.length + alone.length > 0 || !items.length;
    tell(on);
  }
  function openGroup(list) {
    var b = L.latLngBounds(list.map(function (i) { return [i.lat, i.lng]; })), to = Math.min(map.getBoundsZoom(b.pad(0.25)), 15);
    if (to > map.getZoom() + 0.2) return map.flyToBounds(b.pad(0.25), { maxZoom: 15, duration: 0.7 });
    if (map.getZoom() < 15) return map.flyTo(b.getCenter(), 15, { duration: 0.7 });
    L.popup({ autoPanPadding: [20, 20] }).setLatLng(b.getCenter()).setContent('<div class="mp-many">' + list.map(function (i) { return '<a href="' + link(i) + '"><b>' + esc(i.t) + "</b><small>" + inr(i.p) + "</small></a>"; }).join("") + "</div>").openOn(map);
  }
  var link = function (it) { return "/listings/" + encodeURIComponent(it.id) + (el.dataset.stay ? "?" + el.dataset.stay : ""); };
  function facts(it) {
    var out = [];
    if (S.home) out.push(t("{n} km from {place}", { n: Math.round(it.d).toLocaleString("en-IN"), place: S.home.name }));
    if (it.w) { var k = kindOf(it); out.push(t(WX[k][1]) + ", " + it.w.c[S.month] + "° " + t("in {month}", { month: monthName(S.month) })); }
    if (sky()) out.push(t(isNight(it) ? "Night there, the lights are on" : "Daylight there"));
    return out;
  }
  function openStay(it) {
    var inTrip = tripIds().indexOf(it.id) >= 0;
    L.popup({ offset: [0, -14], autoPanPadding: [16, 16], minWidth: 220 }).setLatLng([it.lat, it.lng]).setContent(
      '<div class="ix-pop"><a href="' + link(it) + '">' + (it.img ? '<img src="' + esc(it.img) + '" alt="">' : "") + "<b>" + esc(it.t) + "</b></a><small>" + esc(it.loc) + " · " + esc(inr(it.p)) + " / " + esc(t("night")) + "</small>" +
      facts(it).map(function (f) { return "<small>" + esc(f) + "</small>"; }).join("") +
      '<div class="mp-popbtns"><a class="mp-view" href="' + link(it) + '">' + esc(t("View stay")) + '</a><button type="button" data-trip="' + esc(it.id) + '">' + esc(t(inTrip ? "In your trip" : "Add to trip")) + "</button></div></div>").openOn(map);
  }

  // ---------- what is on the map, in words and as cards ----------
  var page = Array.prototype.slice.call(document.querySelectorAll(".ix > .lc-grid, .ix > .ix-pager, .ix > .sx-empty")), strip = $("mpStrip"), told = null;
  var many = function (n, one, more) { return t(n === 1 ? one : more, { n: n }); };
  function tell(on) {
    var f = filtering(), text = f ? t("{n} of {all} stays match", { n: on.length, all: items.length }) : sky() ? many(items.filter(isNight).length, "1 stay has its lights on", "{n} stays have their lights on") : many(items.length, "1 stay", "{n} stays");
    if ($("mpSay").textContent !== text) $("mpSay").textContent = text;
    $("mpReset").hidden = !f;
    page.forEach(function (x) { x.hidden = f; });                       // the list below knows nothing of these filters
    strip.hidden = !f || !on.length;
    clearTimeout(told); if (f) told = setTimeout(function () { cards(on); }, 140);
  }
  function cards(on) {
    var list = on.slice().sort(function (a, b) { return S.home ? a.d - b.d : a.p - b.p; }).slice(0, 60);
    var key = list.map(function (i) { return i.id; }).join() + S.look + S.month + (S.home ? S.home.name : "");
    if (strip.dataset.key === key) return;
    strip.dataset.key = key; strip.scrollLeft = 0;
    strip.innerHTML = list.map(function (it) {
      var extra = S.home ? Math.round(it.d).toLocaleString("en-IN") + " km" : S.look === "weather" && it.w ? it.w.c[S.month] + "°" : "";
      return '<a class="mp-card" data-id="' + esc(it.id) + '" href="' + link(it) + '">' + (it.img ? '<img src="' + esc(it.img) + '" alt="" loading="lazy">' : "") + "<b>" + esc(it.t) + "</b><small>" + esc(it.loc) + "</small><span><strong>" + inr(it.p) + "</strong> " + esc(t("night")) + (extra ? "<em>" + extra + "</em>" : "") + "</span></a>";
    }).join("");
  }
  strip.addEventListener("pointerover", function (e) {
    var c = e.target.closest(".mp-card"); if (!c) return;
    Object.keys(drawn).forEach(function (k) { var x = drawn[k].m.getElement(); if (x) x.classList.toggle("is-hot", k === "one" + c.dataset.id || k === "trip" + c.dataset.id); });
  });
  strip.addEventListener("pointerleave", function () { el.querySelectorAll(".is-hot").forEach(function (x) { x.classList.remove("is-hot"); }); });

  // ---------- tool buttons ----------
  var tabs = document.querySelectorAll("[data-tool]");
  function mark() {
    var on = { sky: false, weather: Object.keys(S.kinds).length > 0, budget: S.budget !== null, area: !!S.area, home: !!S.home, trip: trip.stops.length > 0 };
    tabs.forEach(function (b) { b.classList.toggle("is-set", !!on[b.dataset.tool]); });
  }
  function show(name) {
    tabs.forEach(function (b) { var me = b.dataset.tool === name; b.setAttribute("aria-expanded", me ? "true" : "false"); $("mp-" + b.dataset.tool).hidden = !me; if (me && b.scrollIntoView && name !== "sky") b.scrollIntoView({ block: "nearest", inline: "center" }); });
    if (name === "sky" || name === "weather") look(name);
    if (name !== "area") pen(false);
    el.classList.toggle("is-planning", name === "trip");                // the other stays step back while a trip is planned
    pointing(false);
  }
  function look(name) {
    if (S.look === name && ready) return;
    S.look = name; play(false); map.closePopup();
    if (name === "sky") { night.addTo(map); sunPin.addTo(map); } else { night.remove(); sunPin.remove(); }
    el.classList.toggle("is-sky", name === "sky");
    draw(); mark();
  }
  tabs.forEach(function (b) { b.addEventListener("click", function () { show(b.getAttribute("aria-expanded") === "true" ? "" : b.dataset.tool); }); });

  // 1. day and night
  var hour = $("mpHour"), hourText = $("mpHourText"), playBtn = $("mpPlay"), playing = 0;
  function moment() { return Date.now() + S.ahead * 60000; }
  function setSky() {
    sun = M.sunAt(moment()); if (sky()) paintNight(); sunPin.setLatLng([sun.lat, sun.lng]);
    var clock = new Date(moment()).toLocaleTimeString(LOC, { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
    hourText.textContent = (S.ahead ? "" : t("Now") + " · ") + clock + " " + t("in India");
    hour.setAttribute("aria-valuetext", hourText.textContent);
    if (sky()) draw();
  }
  function play(on) {
    if (!on) { cancelAnimationFrame(playing); playing = 0; } else if (!playing) {
      var began = performance.now(), start = S.ahead >= 1440 ? 0 : S.ahead;
      var step = function (now) {
        var at = start + (now - began) / 14000 * 1440;                  // a whole day in 14 seconds
        S.ahead = Math.min(1440, Math.round(at / 5) * 5); hour.value = S.ahead; setSky();
        if (at < 1440) playing = requestAnimationFrame(step); else play(false);
      };
      playing = requestAnimationFrame(step);
    }
    playBtn.classList.toggle("is-on", !!playing); playBtn.setAttribute("aria-pressed", playing ? "true" : "false");
    playBtn.querySelector("span").textContent = t(playing ? "Pause" : "Play a whole day");
  }
  hour.addEventListener("input", function () { play(false); S.ahead = Number(hour.value); setSky(); });
  playBtn.addEventListener("click", function () { play(!playing); });
  $("mpNow").addEventListener("click", function () { play(false); S.ahead = 0; hour.value = 0; setSky(); });
  setInterval(function () { if (!S.ahead && sky() && !document.hidden) setSky(); }, 60000);

  // 2. weather of a month
  var month = $("mpMonth");
  function monthName(m) { return new Date(2027, m, 15).toLocaleDateString(LOC, { month: "long" }); }
  function setMonth() { $("mpMonthText").textContent = monthName(S.month); month.setAttribute("aria-valuetext", monthName(S.month)); }
  month.value = S.month + 1; setMonth();
  month.addEventListener("input", function () { S.month = Number(month.value) - 1; setMonth(); draw(); });
  document.querySelectorAll("[data-kind]").forEach(function (b) {
    b.addEventListener("click", function () { var k = b.dataset.kind; if (S.kinds[k]) delete S.kinds[k]; else S.kinds[k] = 1; b.setAttribute("aria-pressed", S.kinds[k] ? "true" : "false"); draw(); mark(); });
  });

  // 3. budget
  var money = $("mpBudget"), moneyText = $("mpBudgetText");
  function setBudget() {
    var v = Number(money.value), p = lowest && highest > lowest ? M.budget(v, lowest, highest) : highest;
    S.budget = v >= 100 ? null : p;
    moneyText.textContent = S.budget === null ? t("Any price") : t("Up to {price} a night", { price: inr(p) });
    money.setAttribute("aria-valuetext", moneyText.textContent); money.style.setProperty("--at", v + "%");
    draw(); mark();
  }
  money.addEventListener("input", setBudget);

  // 4. an area drawn with the finger or the mouse
  var penBtn = $("mpPen"), sheet = $("mpSheet"), line = null, shape = null, trail = [];
  function pen(on) {
    sheet.hidden = !on; penBtn.setAttribute("aria-pressed", on ? "true" : "false");
    $("mpAreaText").textContent = t(on ? "Draw a loop around the places you like." : S.area ? "Only stays inside your loop are lit." : "Press the pen, then draw a loop on the map.");
  }
  function setArea(poly) {
    S.area = poly; if (shape) { shape.remove(); shape = null; }
    if (poly) shape = L.polygon(poly, { className: "mp-shape", interactive: false }).addTo(map);
    $("mpAreaOff").hidden = !poly; pen(false); draw(); mark();
  }
  var at = function (e) { return map.mouseEventToLatLng(e); };
  sheet.addEventListener("pointerdown", function (e) {
    if (!e.isPrimary) return; e.preventDefault(); try { sheet.setPointerCapture(e.pointerId); } catch (x) { /* a made-up pointer */ }
    if (shape) { shape.remove(); shape = null; }
    trail = [{ x: e.clientX, y: e.clientY, p: at(e) }]; line = L.polyline([trail[0].p], { className: "mp-line", interactive: false }).addTo(map);
  });
  sheet.addEventListener("pointermove", function (e) {
    if (!line || !e.isPrimary) return; var last = trail[trail.length - 1];
    if (Math.abs(last.x - e.clientX) + Math.abs(last.y - e.clientY) < 5) return;
    trail.push({ x: e.clientX, y: e.clientY, p: at(e) }); line.addLatLng(at(e));
  });
  function lift() {
    if (!line) return; line.remove(); line = null;
    var xs = trail.map(function (p) { return p.x; }), ys = trail.map(function (p) { return p.y; });
    var big = Math.max.apply(null, xs) - Math.min.apply(null, xs) > 24 && Math.max.apply(null, ys) - Math.min.apply(null, ys) > 24;
    if (trail.length > 5 && big) setArea(trail.map(function (p) { return [p.p.lat, p.p.lng]; })); else { setArea(null); pen(true); }
  }
  sheet.addEventListener("pointerup", lift); sheet.addEventListener("pointercancel", lift);
  penBtn.addEventListener("click", function () { pen(sheet.hidden); });
  $("mpAreaOff").addEventListener("click", function () { setArea(null); });

  // 5. how far from home? Nothing is sent or saved: the sums are made in this browser.
  var cityIn = $("mpCity"), homeSay = $("mpHomeText"), homePin = null, circle = null, asking = false;
  function pointing(on) { asking = on; el.classList.toggle("is-asking", on); $("mpPoint").setAttribute("aria-pressed", on ? "true" : "false"); if (on) homeSay.textContent = t("Press your place on the map."); }
  function setHome(h) {
    S.home = h; [homePin, circle].forEach(function (x) { if (x) x.remove(); }); homePin = circle = null; pointing(false);
    items.forEach(function (it) { it.d = h ? M.km(h.lat, h.lng, it.lat, it.lng) : 0; });
    $("mpKmBox").hidden = $("mpHomeOff").hidden = !h;
    if (h) homePin = L.marker([h.lat, h.lng], { icon: L.divIcon({ className: "mp-home", html: "<span>" + ico("home") + "</span>", iconSize: null }), title: h.name, alt: h.name, keyboard: false, zIndexOffset: 900 }).addTo(map);
    setKm(S.km, true);
  }
  function setKm(km, fly) {
    S.km = km; if (circle) { circle.remove(); circle = null; }
    document.querySelectorAll("[data-km]").forEach(function (b) { b.setAttribute("aria-pressed", String(km || "") === b.dataset.km ? "true" : "false"); });
    if (S.home) {
      var near = items.slice().sort(function (a, b) { return a.d - b.d; })[0];
      homeSay.textContent = near ? t("Nearest: {stay}, {n} km", { stay: near.t, n: Math.round(near.d).toLocaleString("en-IN") }) : "";
      if (km) circle = L.circle([S.home.lat, S.home.lng], { radius: km * 1000, className: "mp-circle", interactive: false }).addTo(map);
      if (fly) { if (circle) map.flyToBounds(circle.getBounds(), { duration: 0.8 }); else map.flyTo([S.home.lat, S.home.lng], Math.max(map.getMinZoom(), 5), { duration: 0.8 }); }
    } else homeSay.textContent = t("Straight-line distance, not by road.");
    draw(); mark();
  }
  function typed(loud) { var c = M.city(cityIn.value); if (c) setHome(c); else if (loud && cityIn.value.trim()) homeSay.textContent = t("This city is not in our list. Pick one from the list, or press your place on the map."); }
  $("mpCities").innerHTML = M.cities.map(function (c) { return '<option value="' + esc(c) + '">'; }).join("");
  cityIn.addEventListener("input", function () { if (!S.home || S.home.name !== cityIn.value) typed(false); });
  cityIn.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); typed(true); } });
  cityIn.addEventListener("change", function () { if (!S.home || S.home.name.toLowerCase() !== cityIn.value.trim().toLowerCase()) typed(true); });
  $("mpHere").addEventListener("click", function () {
    if (!navigator.geolocation) return void (homeSay.textContent = t("Your location could not be found. Type your city instead."));
    homeSay.textContent = t("Looking for you…");
    navigator.geolocation.getCurrentPosition(function (p) { cityIn.value = ""; setHome({ name: t("you"), lat: p.coords.latitude, lng: p.coords.longitude }); },
      function () { homeSay.textContent = t("Your location could not be found. Type your city instead."); }, { timeout: 10000, maximumAge: 600000 });
  });
  $("mpPoint").addEventListener("click", function () { pointing(!asking); });
  map.on("click", function (e) { if (asking) { cityIn.value = ""; setHome({ name: t("your place"), lat: e.latlng.lat, lng: e.latlng.lng }); } });
  document.querySelectorAll("[data-km]").forEach(function (b) { b.addEventListener("click", function () { setKm(Number(b.dataset.km) || null, true); }); });
  $("mpHomeOff").addEventListener("click", function () { cityIn.value = ""; S.km = null; setHome(null); });

  // 6. a trip: several stays one after the other. It lives in the address (#trip=...), so the link can be sent to friends.
  var trip = { from: el.dataset.from, stops: [] }, asked = 0, waiting = null, last = null, route = L.layerGroup().addTo(map);
  var MAX = 6;
  var later = function (iso, n) { return new Date(Date.parse(iso + "T00:00:00Z") + n * 86400000).toISOString().slice(0, 10); };
  function readTrip() {
    var m = /[#&]trip=(\d{4}-\d\d-\d\d)_([0-9a-f*;%2A3B]+)/i.exec(location.hash); if (!m) return false;
    var seen = {}, stops = m[2].replace(/%2A/gi, "*").replace(/%3B/gi, ";").split(";").map(function (s) { var p = s.split("*"); return { id: p[0], nights: clamp(Math.round(Number(p[1])) || 1, 1, 30) }; })
      .filter(function (s) { var ok = /^[0-9a-f]{24}$/.test(s.id) && !seen[s.id]; seen[s.id] = true; return ok; }).slice(0, MAX);
    if (!stops.length) return false;
    var real = !isNaN(Date.parse(m[1] + "T00:00:00Z")) && later(m[1], 0) === m[1];
    trip.stops = stops; trip.from = real && m[1] >= el.dataset.today ? m[1] : el.dataset.from; return true;
  }
  function saveTrip() {
    var h = trip.stops.length ? "#trip=" + trip.from + "_" + trip.stops.map(function (s) { return s.id + "*" + s.nights; }).join(";") : "";
    history.replaceState(null, "", location.pathname + location.search + h);
  }
  // asked++: an answer that is still on its way belongs to the trip as it was before, so it is dropped
  function changed() { asked++; saveTrip(); mark(); draw(); drawTrip(); clearTimeout(waiting); waiting = setTimeout(price, 220); }
  function price() {
    var my = ++asked; if (!trip.stops.length) { last = null; return drawTrip(); }
    fetch("/api/trip?from=" + trip.from + "&stops=" + trip.stops.map(function (s) { return s.id + "*" + s.nights; }).join(",") + "&guests=" + el.dataset.guests, { credentials: "same-origin", headers: { Accept: "application/json" } })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (my !== asked) return; if (!j.ok) throw new Error(j.message);
        var moved = !last || last.stops.length !== j.stops.length; last = j;
        if (moved) lookAtTrip();
        if (j.stops.length !== trip.stops.length) { trip.stops = j.stops.map(function (s) { return { id: s.id, nights: s.nights }; }); saveTrip(); mark(); draw(); }
        drawTrip();
      }).catch(function () { if (my === asked) { last = null; drawTrip(t("The price could not be loaded. Please try again.")); } });
  }
  function lookAtTrip() {
    var pts = last.stops.filter(function (s) { return typeof s.lat === "number"; }).map(function (s) { return [s.lat, s.lng]; });
    if (pts.length > 1) map.flyToBounds(L.latLngBounds(pts), { paddingTopLeft: [60, 46], paddingBottomRight: [60, 94], maxZoom: 9, duration: 0.8 });   // more room below, for the line of words
  }
  var dayText = function (iso) { return new Date(iso + "T00:00:00Z").toLocaleDateString(LOC, { day: "numeric", month: "short", timeZone: "UTC" }); };
  function drawTrip(error) {
    var list = $("mpStops"), info = {}, stops = trip.stops, day = trip.from, nights = 0, known = !!last && last.stops.length === stops.length, guests = Number(el.dataset.guests);
    if (last) last.stops.forEach(function (s) { info[s.id] = s; });
    $("mpTripEmpty").hidden = stops.length > 0; $("mpTripFoot").hidden = !stops.length; $("mpFrom").value = trip.from;
    list.innerHTML = stops.map(function (s, n) {
      var i = info[s.id] || {}, it = byId[s.id] || {}, name = esc(i.t || it.t || "…"), from = day, to = day = later(from, s.nights);
      var fresh = i.checkIn === from && i.nights === s.nights; nights += s.nights; if (!fresh) known = false;   // a price of other dates is never shown
      var url = "/listings/" + s.id + "?checkIn=" + from + "&checkOut=" + to + (guests > 1 ? "&guests=" + guests : "");
      return '<li data-n="' + n + '"><em>' + (n + 1) + '</em><div class="mp-stop"><a href="' + url + '">' + name + "</a><small>" + dayText(from) + " " + esc(t("to")) + " " + dayText(to) + '</small></div>' +
        '<div class="mp-nights"><button type="button" data-do="less" aria-label="' + esc(t("One night less")) + '"' + (s.nights <= 1 ? " disabled" : "") + '>−</button><span>' + esc(s.nights === 1 ? t("1 night") : t("{n} nights", { n: s.nights })) + '</span><button type="button" data-do="more" aria-label="' + esc(t("One night more")) + '"' + (s.nights >= 30 ? " disabled" : "") + '>+</button></div>' +
        '<div class="mp-cost' + (fresh && i.problem ? " is-bad" : "") + '">' + (!fresh ? "…" : i.problem ? esc(t(i.problem)) : inr(i.total)) + "</div>" +
        '<div class="mp-move"><button type="button" data-do="up" aria-label="' + esc(t("Earlier")) + '"' + (n ? "" : " disabled") + ">" + ico("chevron-left") + '</button><button type="button" data-do="out" aria-label="' + esc(t("Remove")) + '">' + ico("x") + "</button></div></li>";
    }).join("");
    // the line on the map, with the length of every leg
    route.clearLayers(); el.classList.toggle("has-trip", stops.length > 1);
    var pts = stops.map(function (s) { var i = info[s.id] || byId[s.id]; return i && typeof i.lat === "number" ? i : null; }).filter(Boolean), far = 0;
    for (var n = 1; n < pts.length; n++) {
      var a = pts[n - 1], b = pts[n], d = M.km(a.lat, a.lng, b.lat, b.lng); far += d;
      L.polyline(curve(a, b), { className: "mp-route", interactive: false, pane: "route" }).addTo(route);
      var mid = curve(a, b)[12];
      L.marker(mid, { icon: L.divIcon({ className: "mp-leg", html: "<span>" + Math.round(d).toLocaleString("en-IN") + " km</span>", iconSize: null }), interactive: false, keyboard: false, pane: "route", zIndexOffset: 5000 }).addTo(route);
    }
    var bad = last && last.stops.some(function (s) { return s.problem; });
    $("mpTotal").textContent = error || (known ? inr(last.total) : "…");
    $("mpTotalText").textContent = error ? "" : (!known ? many(nights, "1 night", "{n} nights") : bad ? many(nights, "1 night, only the stays that are free", "{n} nights, only the stays that are free") : many(nights, "1 night, with fee and GST", "{n} nights, with fee and GST")) + (far ? " · " + t("{n} km in a straight line", { n: Math.round(far).toLocaleString("en-IN") }) : "");
  }
  function curve(a, b) {
    var out = [], A = map.project([a.lat, a.lng], 4), B = map.project([b.lat, b.lng], 4), up = 0.16;
    for (var i = 0; i <= 24; i++) { var k = i / 24, bend = 4 * k * (1 - k) * up; out.push(map.unproject([A.x + (B.x - A.x) * k + (B.y - A.y) * bend, A.y + (B.y - A.y) * k - Math.abs(B.x - A.x) * bend], 4)); }
    return out;
  }
  function addStop(id) {
    if (tripIds().indexOf(id) >= 0) return show("trip");
    if (trip.stops.length >= MAX) { show("trip"); $("mpTripSay").textContent = t("A trip can have up to {n} stays.", { n: MAX }); return; }
    trip.stops.push({ id: id, nights: 2 }); map.closePopup(); show("trip"); changed();
  }
  $("mpStops").addEventListener("click", function (e) {
    var b = e.target.closest("[data-do]"); if (!b) return;
    var n = Number(b.closest("li").dataset.n), s = trip.stops[n], what = b.dataset.do; $("mpTripSay").textContent = "";
    if (what === "less") s.nights--; if (what === "more") s.nights++;
    if (what === "out") trip.stops.splice(n, 1); if (what === "up") { trip.stops.splice(n, 1); trip.stops.splice(n - 1, 0, s); }
    changed();
    var row = $("mpStops").children[what === "up" ? n - 1 : Math.min(n, trip.stops.length - 1)], again = row && row.querySelector('[data-do="' + what + '"]:not(:disabled)'); if (again) again.focus();
  });
  $("mpFrom").addEventListener("change", function () { if (this.value && this.value >= this.min && this.value <= this.max) { trip.from = this.value; changed(); } });
  $("mpShare").addEventListener("click", function () {
    var say = $("mpTripSay"), url = location.href;
    (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(function () { say.textContent = t("Link copied. Send it to your friends."); }, function () { say.textContent = t("Copy the address of this page to share the trip."); });
  });
  $("mpTripOff").addEventListener("click", function () { trip.stops = []; $("mpTripSay").textContent = ""; changed(); });
  el.addEventListener("click", function (e) { var b = e.target.closest("[data-trip]"); if (b) addStop(b.dataset.trip); });

  $("mpReset").addEventListener("click", function () {
    S.kinds = {}; document.querySelectorAll("[data-kind]").forEach(function (b) { b.setAttribute("aria-pressed", "false"); });
    money.value = 100; setBudget(); setArea(null); if (S.km) setKm(null);
  });

  // ---------- start ----------
  function bboxOf(b) {
    return [clamp(b.getSouth(), -89.9, 89.9), clamp(b.getWest(), -180, 180), clamp(b.getNorth(), -89.9, 89.9), clamp(b.getEast(), -180, 180)].map(function (n) { return n.toFixed(4); }).join(",");
  }
  function load(bbox, fit) {
    fetch(api + (/[?&]$/.test(api) ? "" : "&") + "bbox=" + bbox, { credentials: "same-origin", headers: { Accept: "application/json" } })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j.ok) return;
        items = j.items; items.forEach(function (i) { byId[i.id] = i; i.d = 0; });
        var ps = items.map(function (i) { return i.p; }).filter(function (p) { return p > 0; }); lowest = Math.min.apply(null, ps); highest = Math.max.apply(null, ps);
        if (fit && items.length) map.fitBounds(L.latLngBounds(items.map(function (i) { return [i.lat, i.lng]; })).pad(0.1), { maxZoom: 13 });
        hint.hidden = items.length > 0; setBudget();
      })
      .catch(function () { $("mpSay").textContent = t("The stays could not be loaded. Please refresh the page."); })
      .then(function () { setTimeout(function () { ready = true; }, 500); });
  }
  night.addTo(map); sunPin.addTo(map); el.classList.add("is-sky"); setSky();
  if (readTrip()) { show("trip"); price(); }
  drawTrip();
  var start = el.dataset.bbox;
  if (start) { var p = start.split(",").map(Number); map.fitBounds([[p[0], p[1]], [p[2], p[3]]]); load(start, false); } else load("-89.9,-180,89.9,180", trip.stops.length < 2);
  map.on("zoomend", function () { if (items.length) draw(); });
  map.on("dragend zoomend", function () { if (ready && !filtering() && !trip.stops.length) areaBtn.hidden = false; });
  areaBtn.addEventListener("click", function () {
    var base = el.dataset.base;
    location.href = base + (base.indexOf("?") >= 0 ? "&" : "?") + "bbox=" + bboxOf(map.getBounds()) + (base.indexOf("view=map") >= 0 ? "" : "&view=map");
  });
})();
