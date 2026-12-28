// Listing ki photos: upar slider (ek photo, arrows / swipe), aur poori screen gallery: aage/peeche (buttons, keyboard arrows,
// swipe), category par jump (Bedroom, Pool...), tap karke zoom. Photo load na ho to "Photo unavailable".
// The same full-screen viewer opens the guests' photos in a review (views/includes/review-photos.ejs).
(function () {
  "use strict";
  var hero = document.querySelector(".sy-hero"), d = document.getElementById("glDialog");
  if (!hero || !d) return;
  var own = [], title = d.getAttribute("aria-label");
  try { own = JSON.parse(hero.dataset.photos || "[]"); } catch (e) { /* the listing has no photos */ }
  var photos = [], firstOf = {};   // what the viewer shows now: the listing's photos, or those of one review
  var img = document.getElementById("glImg"), count = document.getElementById("glCount"), strip = document.getElementById("glStrip"), stage = document.getElementById("glStage");
  var cap = document.getElementById("glCap"), tour = document.getElementById("glTour");
  var prevB = document.getElementById("glPrev"), nextB = document.getElementById("glNext"), i = 0;

  function fill(list) {
    photos = list; strip.textContent = ""; tour.textContent = "";
    // Neeche chhoti photos ki patti
    photos.forEach(function (p, n) {
      var b = document.createElement("button");
      b.type = "button"; b.setAttribute("aria-label", "Photo " + (n + 1) + ": " + p.c);
      var t = document.createElement("img"); t.src = p.t || p.u; t.alt = ""; t.loading = "lazy";
      t.addEventListener("error", function () { t.style.visibility = "hidden"; });
      b.appendChild(t);
      b.addEventListener("click", function () { show(n); });
      strip.appendChild(b);
    });
    prevB.hidden = nextB.hidden = strip.hidden = photos.length < 2;

    // Category chips: har category ki pehli photo par jao (sirf tab jab 2+ alag categories hon)
    var order = [], counts = {}; firstOf = {};
    photos.forEach(function (p, n) {
      if (!(p.k in firstOf)) { firstOf[p.k] = n; order.push(p.k); }
      counts[p.k] = (counts[p.k] || 0) + 1;
    });
    if (order.length > 1) order.forEach(function (k) {
      var b = document.createElement("button");
      b.type = "button"; b.dataset.k = k;
      b.textContent = photos[firstOf[k]].c + (counts[k] > 1 ? " (" + counts[k] + ")" : "");
      b.addEventListener("click", function () { show(firstOf[k]); });
      tour.appendChild(b);
    });
  }

  function unzoom() { stage.classList.remove("zoom"); img.style.transformOrigin = ""; }
  function show(n) {
    i = (n + photos.length) % photos.length;
    var p = photos[i];
    unzoom();
    stage.classList.remove("broken");
    // Nayi photo aane tak purani dhundhli (warna caption nayi photo ka aur photo purani dikhti)
    if (img.getAttribute("src") !== p.u) { stage.classList.add("loading"); img.src = p.u; }
    img.alt = p.c;
    count.textContent = (i + 1) + " / " + photos.length;
    cap.textContent = "";
    cap.appendChild(document.createTextNode(p.c));
    if (p.cr) {
      cap.appendChild(document.createTextNode(" · Photo: "));
      if (p.cu) {
        var a = document.createElement("a");
        a.href = p.cu; a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = p.cr;
        cap.appendChild(a);
      } else cap.appendChild(document.createTextNode(p.cr));
    }
    Array.prototype.forEach.call(strip.children, function (b, k) { b.classList.toggle("on", k === i); });
    Array.prototype.forEach.call(tour.children, function (b) { b.classList.toggle("on", b.dataset.k === p.k); });
    var on = strip.children[i]; if (on && on.scrollIntoView) on.scrollIntoView({ block: "nearest", inline: "center" });
    // Agli photo pehle se load (aage dabane par turant dikhe)
    var pre = new Image(); pre.src = photos[(i + 1) % photos.length].u;
  }
  img.addEventListener("error", function () { stage.classList.remove("loading"); stage.classList.add("broken"); });
  img.addEventListener("load", function () { stage.classList.remove("loading", "broken"); });

  function open(list, at, label) {
    if (list !== photos) fill(list);
    d.setAttribute("aria-label", label || title);
    show(at || 0);
    d.showModal ? d.showModal() : d.setAttribute("open", "");
    document.body.style.overflow = "hidden";
  }
  d.addEventListener("close", function () { document.body.style.overflow = ""; unzoom(); });

  var track = document.getElementById("syHeroTrack");
  var openBtn = document.getElementById("syAllPhotos");
  // "Show all photos": jo photo abhi dikh rahi hai (phone par swipe ki hui) wahin se
  if (openBtn) openBtn.addEventListener("click", function () { open(own, heroIndex()); });
  hero.addEventListener("click", function (e) {
    var c = e.target.closest ? e.target.closest(".sy-hero-cell[data-i]") : null;
    if (c) open(own, Number(c.dataset.i) || 0);
  });
  // Photos in a review. On the document, because "Show more reviews" brings new ones
  document.addEventListener("click", function (e) {
    var a = e.target.closest ? e.target.closest(".rv-phs:not(.sm) a") : null;
    if (!a || e.button || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    var box = a.parentNode, all = Array.prototype.slice.call(box.querySelectorAll("a"));
    open(all.map(function (x) { var t = x.querySelector("img"); return { u: x.href, t: t && (t.currentSrc || t.src), c: box.dataset.cap, k: "guest" }; }), all.indexOf(a), box.dataset.cap);
  });

  // Upar wala slider: swipe / arrows par "3 / 8" badlo
  var at = document.getElementById("syHeroAt");
  var hPrev = document.getElementById("syHeroPrev"), hNext = document.getElementById("syHeroNext");
  function heroGo(n) {
    if (!track || !track.clientWidth) return;
    n = Math.max(0, Math.min(own.length - 1, n));
    track.scrollTo({ left: n * track.clientWidth });
  }
  function heroArrows() {
    if (!hPrev || !hNext) return;
    var k = heroIndex();
    hPrev.disabled = k <= 0;
    hNext.disabled = k >= own.length - 1;
  }
  if (hPrev) hPrev.addEventListener("click", function (e) { e.stopPropagation(); heroGo(heroIndex() - 1); });
  if (hNext) hNext.addEventListener("click", function (e) { e.stopPropagation(); heroGo(heroIndex() + 1); });
  heroArrows();
  if (track) track.addEventListener("keydown", function (e) {
    if (e.key === "ArrowLeft") { e.preventDefault(); heroGo(heroIndex() - 1); }
    else if (e.key === "ArrowRight") { e.preventDefault(); heroGo(heroIndex() + 1); }
  });
  function heroIndex() { return track && track.scrollWidth > track.clientWidth + 2 && track.clientWidth ? Math.round(track.scrollLeft / track.clientWidth) : 0; }
  if (track && at) {
    var pending = false;
    track.addEventListener("scroll", function () {
      if (pending) return; pending = true;
      requestAnimationFrame(function () { pending = false; at.textContent = Math.min(own.length, heroIndex() + 1); heroArrows(); });
    }, { passive: true });
  }

  prevB.addEventListener("click", function () { show(i - 1); });
  nextB.addEventListener("click", function () { show(i + 1); });
  document.getElementById("glClose").addEventListener("click", function () { d.close(); });
  d.addEventListener("keydown", function (e) {
    if (e.key === "ArrowLeft") { e.preventDefault(); show(i - 1); }
    else if (e.key === "ArrowRight") { e.preventDefault(); show(i + 1); }
    else if (e.key === "Home") { e.preventDefault(); show(0); }
    else if (e.key === "End") { e.preventDefault(); show(photos.length - 1); }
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
