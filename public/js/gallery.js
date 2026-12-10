// Listing ki photos poori screen par: aage/peeche (buttons, keyboard arrows, swipe), tap karke zoom.
(function () {
  "use strict";
  var hero = document.querySelector(".sy-hero"), d = document.getElementById("glDialog");
  if (!hero || !d || !hero.dataset.photos) return;
  var photos; try { photos = JSON.parse(hero.dataset.photos); } catch (e) { return; }
  if (!photos.length) return;
  var img = document.getElementById("glImg"), count = document.getElementById("glCount"), strip = document.getElementById("glStrip"), stage = document.getElementById("glStage");
  var prevB = document.getElementById("glPrev"), nextB = document.getElementById("glNext"), i = 0;

  photos.forEach(function (src, n) {
    var b = document.createElement("button");
    b.type = "button"; b.setAttribute("aria-label", "Photo " + (n + 1));
    var t = document.createElement("img"); t.src = src; t.alt = ""; t.loading = "lazy";
    b.appendChild(t);
    b.addEventListener("click", function () { show(n); });
    strip.appendChild(b);
  });
  if (photos.length < 2) { prevB.hidden = nextB.hidden = true; strip.hidden = true; }

  function unzoom() { stage.classList.remove("zoom"); img.style.transformOrigin = ""; }
  function show(n) {
    i = (n + photos.length) % photos.length;
    unzoom();
    img.src = photos[i];
    count.textContent = (i + 1) + " / " + photos.length;
    Array.prototype.forEach.call(strip.children, function (b, k) { b.classList.toggle("on", k === i); });
    var on = strip.children[i]; if (on && on.scrollIntoView) on.scrollIntoView({ block: "nearest", inline: "center" });
    // Agli photo pehle se load (aage dabane par turant dikhe)
    var pre = new Image(); pre.src = photos[(i + 1) % photos.length];
  }
  function open() {
    var cur = hero.querySelector("img"), at = cur ? photos.indexOf(cur.getAttribute("src")) : 0;
    show(at < 0 ? 0 : at);
    d.showModal ? d.showModal() : d.setAttribute("open", "");
    document.body.style.overflow = "hidden";
  }
  d.addEventListener("close", function () { document.body.style.overflow = ""; unzoom(); });

  var openBtn = document.getElementById("syAllPhotos");
  if (openBtn) openBtn.addEventListener("click", open);
  var heroImg = hero.querySelector("img");
  if (heroImg) { heroImg.style.cursor = "zoom-in"; heroImg.addEventListener("click", open); }

  prevB.addEventListener("click", function () { show(i - 1); });
  nextB.addEventListener("click", function () { show(i + 1); });
  document.getElementById("glClose").addEventListener("click", function () { d.close(); });
  d.addEventListener("keydown", function (e) {
    if (e.key === "ArrowLeft") show(i - 1);
    else if (e.key === "ArrowRight") show(i + 1);
  });

  // Tap / click: jahan dabaya wahan 2x zoom, dobara dabao to wapas
  img.addEventListener("click", function (e) {
    if (stage.classList.contains("zoom")) { unzoom(); return; }
    var r = img.getBoundingClientRect();
    img.style.transformOrigin = ((e.clientX - r.left) / r.width * 100) + "% " + ((e.clientY - r.top) / r.height * 100) + "%";
    stage.classList.add("zoom");
  });

  // Swipe (zoom na ho tab)
  var x0 = null, y0 = null;
  stage.addEventListener("touchstart", function (e) { if (e.touches.length === 1) { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; } }, { passive: true });
  stage.addEventListener("touchend", function (e) {
    if (x0 === null || stage.classList.contains("zoom")) { x0 = null; return; }
    var dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) show(dx < 0 ? i + 1 : i - 1);
    x0 = null;
  });
})();
