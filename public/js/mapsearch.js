// Search page ka map view: dikhne wale hisse ki listings ke price pins. Map hilao, "Search this area" dabao.
(function () {
  "use strict";
  var el = document.getElementById("ixMap");
  if (!el || !window.L) return;
  var areaBtn = document.getElementById("ixArea"), hint = document.getElementById("ixHint");
  var api = el.dataset.api.replace(/(^|&)bbox=[^&]*/g, "").replace(/^&/, "");
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var inr = function (n) { return "₹" + Number(n || 0).toLocaleString("en-IN"); };
  var clamp = function (v, a, b) { return Math.max(a, Math.min(b, v)); };

  var map = L.map(el, { scrollWheelZoom: true, worldCopyJump: true }).setView([22.5, 79], 4);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; OpenStreetMap" }).addTo(map);
  var layer = L.layerGroup().addTo(map), ready = false;

  function bboxOf(b) {
    return [clamp(b.getSouth(), -89.9, 89.9), clamp(b.getWest(), -180, 180), clamp(b.getNorth(), -89.9, 89.9), clamp(b.getEast(), -180, 180)]
      .map(function (n) { return n.toFixed(4); }).join(",");
  }

  function draw(items) {
    layer.clearLayers();
    items.forEach(function (it) {
      var icon = L.divIcon({ className: "ix-pin", html: "<span>" + esc(inr(it.p)) + "</span>", iconSize: null });
      var img = it.img ? '<img src="' + esc(it.img) + '" alt="" loading="lazy">' : "";
      L.marker([it.lat, it.lng], { icon: icon, title: it.t }).addTo(layer)
        .bindPopup('<a class="ix-pop" href="/listings/' + encodeURIComponent(it.id) + '">' + img + "<b>" + esc(it.t) + "</b><small>" + esc(it.loc) + " · " + esc(inr(it.p)) + " / night</small></a>");
    });
    hint.hidden = items.length > 0;
  }

  function load(bbox, fit) {
    fetch("/api/map?" + (api ? api + "&" : "") + "bbox=" + bbox, { credentials: "same-origin", headers: { Accept: "application/json" } })
      .then(function (r) { return r.json(); })
      .then(function (j) {
        if (!j.ok) return;
        draw(j.items);
        if (fit && j.items.length) map.fitBounds(L.latLngBounds(j.items.map(function (i) { return [i.lat, i.lng]; })).pad(0.15), { maxZoom: 13 });
      })
      .catch(function () { /* map khali rahega */ })
      .then(function () { setTimeout(function () { ready = true; }, 400); });
  }

  var start = el.dataset.bbox;
  if (start) {
    var p = start.split(",").map(Number);
    map.fitBounds([[p[0], p[1]], [p[2], p[3]]]);
    load(start, false);
  } else {
    load("-89.9,-180,89.9,180", true);
  }

  map.on("moveend", function () { if (ready) areaBtn.hidden = false; });
  areaBtn.addEventListener("click", function () {
    var base = el.dataset.base;
    location.href = base + (base.indexOf("?") >= 0 ? "&" : "?") + "bbox=" + bboxOf(map.getBounds()) + (base.indexOf("view=map") >= 0 ? "" : "&view=map");
  });
})();
