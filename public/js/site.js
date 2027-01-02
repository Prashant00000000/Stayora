(function () {
  "use strict";
  function $(id) { return document.getElementById(id); }

  // ---------- navbar: account dropdown ----------
  var mb = $("snMenuBtn"), drop = $("snDrop");
  if (mb && drop) {
    var close = function () { drop.hidden = true; mb.setAttribute("aria-expanded", "false"); };
    mb.addEventListener("click", function (e) {
      e.stopPropagation();
      var open = drop.hidden;
      drop.hidden = !open; mb.setAttribute("aria-expanded", open ? "true" : "false");
    });
    document.addEventListener("click", function (e) { if (!drop.contains(e.target)) close(); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") { close(); mb.focus(); } });
  }

  // ---------- search suggestions (header search, filter panel, home search) ----------
  // Same request as before (/api/suggest, 180 ms after typing stops, only the latest answer is used); choosing one
  // submits that search form. Shows "Searching…", "No matches" and "Couldn't load" states; keyboard: arrows, Enter, Esc.
  (function () {
    var inputs = document.querySelectorAll("input[data-suggest]");
    if (!inputs.length || !window.fetch) return;
    var isHi = document.documentElement.lang === "hi";
    var T = isHi
      ? { loading: "खोज रहे हैं…", none: "कोई जगह या स्टे नहीं मिला", noneSub: "Enter दबाकर सभी स्टे में खोजें", err: "सुझाव लोड नहीं हुए", errSub: "Enter दबाकर फिर भी खोज सकते हैं", places: "जगहें", stays: "स्टे", place: "जगह" }
      : { loading: "Searching…", none: "No matching places or stays", noneSub: "Press Enter to search all stays", err: "Couldn't load suggestions", errSub: "You can still press Enter to search", places: "Destinations", stays: "Stays", place: "Destination" };
    var spriteUse = document.querySelector("svg.ic use");
    var sprite = spriteUse ? (spriteUse.getAttribute("href") || "").split("#")[0] : "";
    var ic = function (n) { return sprite ? '<svg class="ic" aria-hidden="true" focusable="false"><use href="' + sprite + "#i-" + n + '"></use></svg>' : ""; };
    var box = document.createElement("div");
    box.className = "sg";
    box.id = "sgBox";
    box.setAttribute("role", "listbox");
    box.hidden = true;
    document.body.appendChild(box);

    var cur = null, items = [], active = -1, timer = null, seq = 0;
    var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
    var mark = function (text, q) {
      var i = text.toLowerCase().indexOf(q.toLowerCase());
      if (i < 0) return esc(text);
      return esc(text.slice(0, i)) + "<b>" + esc(text.slice(i, i + q.length)) + "</b>" + esc(text.slice(i + q.length));
    };
    var place = function () {
      if (!cur) return;
      var r = (cur.closest(".sn-search") || cur).getBoundingClientRect(), w = Math.min(Math.max(r.width, 300), window.innerWidth - 16);   // under the whole search pill
      var left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
      box.style.left = (left + window.pageXOffset) + "px";
      box.style.width = w + "px";
      // below the search field; above it when there is not enough room below (big search on the home page, phone keyboards)
      box.style.maxHeight = "";
      var vv = window.visualViewport, top = vv ? vv.offsetTop : 0, below = top + (vv ? vv.height : window.innerHeight) - r.bottom - 16, above = r.top - top - 16;
      var up = box.offsetHeight > below && above > below, room = Math.max(160, up ? above : below);
      if (box.offsetHeight > room) box.style.maxHeight = room + "px";
      box.style.top = ((up ? r.top - box.offsetHeight - 8 : r.bottom + 8) + window.pageYOffset) + "px";
    };
    var show = function () { box.hidden = false; place(); if (cur) { cur.setAttribute("aria-expanded", "true"); cur.setAttribute("aria-controls", box.id); } };
    var hide = function () { box.hidden = true; active = -1; if (cur) { cur.setAttribute("aria-expanded", "false"); cur.removeAttribute("aria-activedescendant"); } };
    var setActive = function (n) {
      var els = box.querySelectorAll(".sg-item");
      els.forEach(function (e) { e.classList.remove("active"); e.setAttribute("aria-selected", "false"); });
      active = n;
      if (n >= 0 && els[n]) {
        els[n].classList.add("active"); els[n].setAttribute("aria-selected", "true"); els[n].scrollIntoView({ block: "nearest" });
        if (cur) cur.setAttribute("aria-activedescendant", els[n].id);
      } else if (cur) cur.removeAttribute("aria-activedescendant");
    };
    var choose = function (it) {
      cur.value = it.value; hide();
      if (cur.form) cur.form.submit();
    };
    var state = function (spin, icon, text, sub) {
      box.innerHTML = '<div class="sg-state" role="status">' + (spin ? '<span class="sg-spin" aria-hidden="true"></span>' : ic(icon)) +
        "<span>" + esc(text) + (sub ? "<small>" + esc(sub) + "</small>" : "") + "</span></div>";
      active = -1; show();
    };
    var draw = function (q) {
      if (!items.length) { state(false, "search", T.none, T.noneSub); return; }
      var html = "", last = "";
      items.forEach(function (it, i) {
        if (it.type !== last) { last = it.type; html += '<div class="sg-h" role="presentation">' + esc(it.type === "place" ? T.places : T.stays) + "</div>"; }
        html += '<button type="button" class="sg-item" role="option" aria-selected="false" id="sgOpt' + i + '" data-i="' + i + '" tabindex="-1">' +
          '<span class="sg-ic">' + ic(it.type === "place" ? "pin" : "home") + "</span>" +
          '<span class="sg-txt"><span class="sg-main">' + mark(String(it.label || ""), q) + "</span>" +
          '<span class="sg-sub">' + esc(it.sub || (it.type === "place" ? T.place : "")) + "</span></span>" +
          '<span class="sg-go">' + ic("arrow-right") + "</span></button>";
      });
      box.innerHTML = html; active = -1; show();
    };
    var load = function (q) {
      var my = ++seq;
      var slow = setTimeout(function () { if (my === seq && cur) state(true, "", T.loading); }, 250);   // only if it takes a moment
      fetch("/api/suggest?q=" + encodeURIComponent(q), { credentials: "same-origin", headers: { Accept: "application/json" } })
        .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
        .then(function (j) { clearTimeout(slow); if (my !== seq || !cur) return; items = (j && j.items) || []; draw(q); })
        .catch(function () { clearTimeout(slow); if (my !== seq || !cur) return; items = []; state(false, "help", T.err, T.errSub); });
    };

    inputs.forEach(function (inp) {
      inp.setAttribute("autocomplete", "off");
      inp.setAttribute("role", "combobox");
      inp.setAttribute("aria-autocomplete", "list");
      inp.setAttribute("aria-expanded", "false");
      inp.setAttribute("aria-haspopup", "listbox");
      inp.addEventListener("input", function () {
        if (cur && cur !== inp) hide();
        cur = inp; clearTimeout(timer);
        var q = inp.value.trim();
        if (q.length < 2) { seq++; hide(); return; }
        timer = setTimeout(function () { load(q); }, 180);
      });
      inp.addEventListener("focus", function () { cur = inp; });
      inp.addEventListener("keydown", function (e) {
        if (box.hidden) return;
        var n = box.querySelectorAll(".sg-item").length;
        if (e.key === "ArrowDown") { e.preventDefault(); setActive(n ? (active + 1) % n : -1); }
        else if (e.key === "ArrowUp") { e.preventDefault(); setActive(n ? (active - 1 + n) % n : -1); }
        else if (e.key === "Enter" && active >= 0 && items[active]) { e.preventDefault(); choose(items[active]); }
        else if (e.key === "Escape") { hide(); }
        else if (e.key === "Tab") { hide(); }
      });
    });
    box.addEventListener("mousedown", function (e) { e.preventDefault(); });
    box.addEventListener("click", function (e) {
      var b = e.target.closest(".sg-item");
      if (b && items[b.dataset.i]) choose(items[b.dataset.i]);
    });
    box.addEventListener("mousemove", function (e) {
      var b = e.target.closest(".sg-item");
      if (b && Number(b.dataset.i) !== active) setActive(Number(b.dataset.i));
    });
    document.addEventListener("click", function (e) { if (!box.contains(e.target) && e.target !== cur) hide(); });
    window.addEventListener("resize", function () { if (!box.hidden) place(); });
    window.addEventListener("scroll", function () { if (!box.hidden) place(); }, true);
  })();

  // ---------- wishlist hearts on cards (page reload ke bina) ----------
  document.addEventListener("submit", function (e) {
    var form = e.target;
    if (!form.classList || !form.classList.contains("lc-wish") || !window.fetch) return;
    e.preventDefault();
    var btn = form.querySelector(".lc-heart");
    if (document.body.dataset.auth !== "1") { location.href = "/login?next=" + encodeURIComponent(location.pathname + location.search); return; }
    if (btn.dataset.busy) return;
    btn.dataset.busy = "1";
    fetch(form.action, { method: "POST", credentials: "same-origin", headers: { "X-Requested-With": "fetch", "Accept": "application/json" } })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, status: r.status, j: j }; }); })
      .then(function (x) {
        if (x.status === 401 && x.j && x.j.login) { location.href = x.j.login + "?next=" + encodeURIComponent(location.pathname + location.search); return; }
        if (!x.ok) { window.stayoraTell((x.j && x.j.message) || stayoraT("Could not update wishlist")); return; }
        var on = !!x.j.wished;
        btn.classList.toggle("on", on);
        btn.setAttribute("aria-pressed", on ? "true" : "false");
        btn.setAttribute("aria-label", on ? stayoraT("Remove from wishlist") : stayoraT("Save to wishlist"));
        btn.classList.remove("pop"); void btn.offsetWidth; btn.classList.add("pop");
        // Wishlist page par hatayi hui card gayab karo
        if (!on && form.closest(".ix") && location.pathname === "/wishlist") {
          var card = form.closest(".lc"); if (card) card.remove();
        }
        var badge = document.querySelector("[data-wish-badge]");
        if (badge && typeof x.j.count === "number") { badge.textContent = x.j.count > 99 ? "99+" : x.j.count; badge.hidden = !x.j.count; }
      })
      .catch(function () { form.submit(); })
      .then(function () { delete btn.dataset.busy; });
  });

  // ---------- listing card photo carousel ----------
  // Har card apna alag: arrows / swipe sirf usi card ki photos badalte hain. Card ka link na khule, isliye arrows
  // link ke bahar hain. Photo tabhi load hoti hai jab user uske paas pahunche (aur ek aage wali).
  var lcLoad = function (media, i) {
    var slides = media.querySelectorAll(".lc-slide");
    [i, i + 1].forEach(function (k) {
      var im = slides[k] && slides[k].querySelector("img[data-src]");
      if (!im) return;
      if (im.dataset.srcset) { im.srcset = im.dataset.srcset; im.removeAttribute("data-srcset"); }
      im.src = im.dataset.src; im.removeAttribute("data-src");
    });
  };
  var lcIndex = function (track) { return track.clientWidth ? Math.round(track.scrollLeft / track.clientWidth) : 0; };
  var lcUpdate = function (media) {
    var track = media.querySelector(".lc-track"), n = media.querySelectorAll(".lc-slide").length;
    var i = Math.max(0, Math.min(n - 1, lcIndex(track)));
    media.querySelectorAll(".lc-dots i").forEach(function (d, k) { d.classList.toggle("on", k === i); });
    var c = media.querySelector(".lc-count b"); if (c) c.textContent = i + 1;
    var p = media.querySelector(".lc-prev"), nx = media.querySelector(".lc-next");
    if (p) p.hidden = i === 0;
    if (nx) nx.hidden = i >= n - 1;
    if (i > 0) media.classList.add("lc-moved");
    lcLoad(media, i);
  };
  document.addEventListener("click", function (e) {
    var b = e.target.closest ? e.target.closest(".lc-nav") : null;
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    var media = b.closest(".lc-media"), track = media.querySelector(".lc-track");
    var i = lcIndex(track) + (b.classList.contains("lc-next") ? 1 : -1);
    lcLoad(media, i);
    track.scrollTo({ left: i * track.clientWidth, behavior: "smooth" });
  });
  // scroll bubble nahi karta, isliye capture se sab cards ke liye ek listener
  var lcPending = null;
  document.addEventListener("scroll", function (e) {
    var t = e.target;
    if (!t.classList || !t.classList.contains("lc-track")) return;
    if (lcPending === t) return;
    lcPending = t;
    requestAnimationFrame(function () { lcPending = null; lcUpdate(t.parentNode); });
  }, true);
  // Mouse card par aaye to agli photo pehle se mangwa lo (arrow dabate hi turant dikhe)
  document.addEventListener("mouseover", function (e) {
    var m = e.target.closest ? e.target.closest(".lc-multi") : null;
    if (m && !m.dataset.warm) { m.dataset.warm = "1"; lcLoad(m, 0); }
  });

  // ---------- listing form: counters, photo preview, validation ----------
  var lf = $("lfForm");
  if (lf) {
    // character counters
    lf.querySelectorAll("[data-count-for]").forEach(function (out) {
      var el = $(out.getAttribute("data-count-for"));
      if (!el) return;
      var upd = function () { out.textContent = el.value.length; };
      el.addEventListener("input", upd); upd();
    });

    // "Pets allowed" and "No pets" can't both be true: ticking one takes the other off
    var pets = [lf.querySelector('[name="listing[amenities][]"][value="pets"]'), lf.querySelector('[name="listing[houseRules][]"][value="no_pets"]')];
    pets.forEach(function (box, i) { if (box && pets[1 - i]) box.addEventListener("change", function () { if (box.checked) pets[1 - i].checked = false; }); });

    var input = $("lfPhotos"), prev = $("lfPreviews"), err = $("lfPhotoErr"), drop2 = $("lfDrop");
    var MAX = Number(lf.dataset.max) || 20, BATCH = Number(lf.dataset.batch) || 5, existing = Number(lf.dataset.existing) || 0;
    var OK = ["image/jpeg", "image/png", "image/webp"], LIMIT = 3 * 1024 * 1024;
    var urls = [];
    var showErr = function (m) { err.textContent = m; err.hidden = !m; };

    var render = function () {
      urls.forEach(function (u) { URL.revokeObjectURL(u); }); urls = [];
      prev.innerHTML = "";
      Array.prototype.forEach.call(input.files, function (f, i) {
        var u = URL.createObjectURL(f); urls.push(u);
        var d = document.createElement("div"); d.className = "lf-prev";
        var im = document.createElement("img"); im.src = u; im.alt = "";
        d.appendChild(im);
        if (i === 0 && !existing) { var s = document.createElement("small"); s.textContent = "Cover"; d.appendChild(s); }
        prev.appendChild(d);
      });
    };

    var check = function () {
      var files = Array.prototype.slice.call(input.files), msg = "";
      if (existing + files.length > MAX) msg = "You can have at most " + MAX + " photos in total.";
      else if (files.length > BATCH) msg = "You can upload " + BATCH + " photos at a time. Save, then add more.";
      else if (files.some(function (f) { return OK.indexOf(f.type) === -1; })) msg = "Only JPG, PNG or WEBP photos are allowed.";
      else if (files.some(function (f) { return f.size > LIMIT; })) msg = "Each photo must be 3 MB or smaller.";
      showErr(msg);
      if (msg) { input.value = ""; }
      render();
      return !msg;
    };

    var compressing = false;
    var onPick = function () {
      if (compressing) return;
      var files = Array.prototype.slice.call(input.files);
      if (!files.length || !window.DataTransfer) { check(); return; }
      compressing = true; showErr(""); prev.innerHTML = '<p class="lf-hint">Preparing photos…</p>';
      Promise.all(files.map(function (f) { return shrinkPhoto(f, 1600); })).then(function (out) {
        var dt = new DataTransfer();
        out.forEach(function (f) { dt.items.add(f); });
        input.files = dt.files;
      }).catch(function () { /* asli files hi rahengi */ }).then(function () { compressing = false; check(); });
    };
    input.addEventListener("change", onPick);

    ["dragenter", "dragover"].forEach(function (ev) { drop2.addEventListener(ev, function (e) { e.preventDefault(); drop2.classList.add("over"); }); });
    ["dragleave", "drop"].forEach(function (ev) { drop2.addEventListener(ev, function (e) { e.preventDefault(); drop2.classList.remove("over"); }); });
    drop2.addEventListener("drop", function (e) {
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) { input.files = e.dataTransfer.files; onPick(); }
    });

    // jitne "Remove" tick hain, utne purane photos kam gine jayen
    var recount = function () {
      var removed = lf.querySelectorAll('input[name="removeImages[]"]:checked').length;
      existing = (Number(lf.dataset.existing) || 0) - removed;
      if (input.files.length) check();
    };
    lf.querySelectorAll('input[name="removeImages[]"]').forEach(function (c) { c.addEventListener("change", recount); });

    // Purani photos ka order: "Move left" dabao, pehli photo cover banti hai
    var ex = $("lfExisting");
    if (ex) ex.addEventListener("click", function (e) {
      var b = e.target.closest ? e.target.closest(".lf-move") : null;
      if (!b) return;
      e.preventDefault();
      var card = b.closest(".lf-ex"), prevCard = card && card.previousElementSibling;
      if (prevCard) ex.insertBefore(card, prevCard);
      ex.querySelectorAll(".lf-ex").forEach(function (c, i) { c.classList.toggle("cover", i === 0); });
    });

    var sub = $("lfSubmit");
    lf.addEventListener("submit", function (e) {
      if (compressing) { e.preventDefault(); showErr("Photos are still being prepared. Try again in a second."); return; }
      if (input.files.length && !check()) { e.preventDefault(); return; }
      sub.disabled = true; sub.textContent = "Saving…";
    });
    window.addEventListener("pageshow", function () { sub.disabled = false; sub.textContent = sub.dataset.label || sub.textContent.replace("Saving…", "Save"); });
    sub.dataset.label = sub.textContent;
  }

  // ---------- Dark mode (choice is browser mein yaad rehti hai) ----------
  var root = document.documentElement;
  var isHi = root.lang === "hi";
  var paintTheme = function () {
    var dark = root.getAttribute("data-theme") === "dark";
    document.querySelectorAll("[data-theme-toggle]").forEach(function (b) {
      var label = dark ? (isHi ? "लाइट मोड" : "Light mode") : (isHi ? "डार्क मोड" : "Dark mode");
      b.setAttribute("aria-pressed", dark ? "true" : "false");
      if (b.hasAttribute("data-keep-label")) return;   // has its own words (home page: "See it at night")
      if (b.hasAttribute("data-tip")) b.setAttribute("data-tip", label); else b.setAttribute("title", label);
      b.setAttribute("aria-label", label);
      var i = b.querySelector("i"); if (i) i.className = dark ? "fa-regular fa-sun" : "fa-regular fa-moon";
      var s = b.querySelector("[data-theme-label]"); if (s) s.textContent = label;
    });
    // On phones the browser's own bar takes the colour of the sky at the top of this page (look.css, --sky-1)
    var meta = document.querySelector('meta[name="theme-color"]'), head = document.querySelector(".sx-pagehead, .ix-head, .sy-head, .sa-wrap"), sky = dark ? "#0f0c22" : "#ffffff";
    if (document.querySelector(".hm-hero")) sky = "#130c31";
    else if (head) { var dot = head.appendChild(document.createElement("i")); dot.style.color = "var(--sky-1)"; sky = getComputedStyle(dot).color || sky; dot.remove(); }
    if (meta) meta.setAttribute("content", sky);
  };
  document.addEventListener("click", function (e) {
    var b = e.target.closest ? e.target.closest("[data-theme-toggle]") : null;
    if (!b) return;
    var dark = root.getAttribute("data-theme") !== "dark";
    var turn = function () {
      if (dark) { root.setAttribute("data-theme", "dark"); root.setAttribute("data-bs-theme", "dark"); }
      else { root.removeAttribute("data-theme"); root.removeAttribute("data-bs-theme"); }
      paintTheme();
    };
    // Evening falls softly where the browser can fade the whole page; everywhere else it switches at once
    if (document.startViewTransition && document.visibilityState === "visible") {
      root.classList.add("is-dusk");
      var vt = document.startViewTransition(turn), done = function () { root.classList.remove("is-dusk"); };
      vt.finished.then(done, done);
    } else turn();
    try { localStorage.setItem("theme", dark ? "dark" : "light"); } catch (err) { /* private mode */ }
    paintTheme();
  });
  paintTheme();

  // ---------- Home page: greeting by the visitor's own clock; the big photos take turns (a button stops them) ----------
  (function () {
    var hero = document.querySelector("[data-hero]");
    if (!hero) return;
    var line = hero.querySelector("[data-hello-lines]"), h = new Date().getHours();
    if (line) { try { line.textContent = JSON.parse(line.getAttribute("data-hello-lines"))[h < 5 || h > 22 ? 0 : h < 12 ? 1 : h < 17 ? 2 : 3]; } catch (e) { /* the server's greeting stays */ } }

    var shots = hero.querySelectorAll(".hh-shot"), places = hero.querySelectorAll(".hh-place"), dots = hero.querySelectorAll(".hh-dots i"), btn = hero.querySelector("[data-hero-pause]");
    var saveData = navigator.connection && navigator.connection.saveData, cur = 0, paused = false, seen = true;
    if (shots.length < 2 || !btn || saveData) return;
    var show = function (i) {
      cur = i;
      shots.forEach(function (s, k) { s.classList.toggle("on", k === i); });
      places.forEach(function (p, k) { p.hidden = k !== i; });
      dots.forEach(function (d, k) { d.classList.toggle("on", k === i); });
    };
    // A photo is only fetched when its turn comes, and only shown once it is complete
    var next = function () {
      if (paused || !seen || document.hidden) return;
      for (var k = 1; k < shots.length; k++) {
        var i = (cur + k) % shots.length, im = shots[i].querySelector("img");
        if (!im) continue;                                      // this photo could not be loaded: the one after it
        shots[i].querySelectorAll("[data-srcset]").forEach(function (e) { e.srcset = e.getAttribute("data-srcset"); e.removeAttribute("data-srcset"); });
        if (im.hasAttribute("data-src")) { im.src = im.getAttribute("data-src"); im.removeAttribute("data-src"); }
        if (im.complete && im.naturalWidth) show(i); else im.addEventListener("load", show.bind(null, i), { once: true });
        return;
      }
    };
    setInterval(next, 7000);
    btn.hidden = false;
    btn.addEventListener("click", function () {
      paused = !paused;
      btn.classList.toggle("is-paused", paused);
      btn.setAttribute("aria-label", btn.getAttribute(paused ? "data-play" : "data-pause"));
    });
    if (window.IntersectionObserver) new IntersectionObserver(function (es) { seen = es[es.length - 1].isIntersecting; }).observe(hero);
  })();

  // ---------- Listing page on phones: price + "Select dates" stay on screen until the booking box is reached ----------
  var reach = $("bwReach"), bookBox = $("booking");
  if (reach && bookBox && window.IntersectionObserver) {
    new IntersectionObserver(function (es) {
      var e = es[es.length - 1];
      reach.hidden = e.isIntersecting || e.boundingClientRect.top < 0;
    }, { rootMargin: "0px 0px -90px" }).observe(bookBox);
  }

  // Upload se pehle phone/camera ki badi photos chhoti karo (lambi side `side` px, JPEG): upload tez, page tez.
  // Browser na kar paye to asli file hi jaati hai. always: redraw small photos too (drops the place and time a phone writes into them).
  function shrinkPhoto(f, side, always) {
    if (!window.createImageBitmap || !window.DataTransfer || ["image/jpeg", "image/png", "image/webp"].indexOf(f.type) === -1) return Promise.resolve(f);
    return createImageBitmap(f).then(function (bmp) {
      var scale = Math.min(1, side / Math.max(bmp.width, bmp.height));
      if (!always && scale === 1 && f.size <= 900 * 1024) return f;
      var c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(bmp.width * scale)); c.height = Math.max(1, Math.round(bmp.height * scale));
      var ctx = c.getContext("2d");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);   // PNG ka transparent hissa safed
      ctx.drawImage(bmp, 0, 0, c.width, c.height);
      if (bmp.close) bmp.close();
      return new Promise(function (res) { c.toBlob(res, "image/jpeg", 0.82); }).then(function (blob) {
        if (!blob || (!always && blob.size >= f.size)) return f;
        return new File([blob], f.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg", lastModified: Date.now() });
      });
    }).catch(function () { return f; });
  }
  window.stayoraShrink = shrinkPhoto;   // public/js/review-form.js

  // ---------- Profile photo: choosing a photo uploads it ----------
  var af = document.querySelector("[data-avatar-form]");
  if (af) {
    var ai = af.querySelector("input[type=file]"), am = af.querySelector("[data-avatar-msg]");
    af.classList.add("is-js");
    ai.addEventListener("change", function () {
      var f = ai.files[0], stop = function (m) { am.textContent = m; am.classList.add("bad"); af.classList.remove("busy"); ai.value = ""; };
      if (!f || af.classList.contains("busy")) return;
      if (["image/jpeg", "image/png", "image/webp"].indexOf(f.type) === -1) return stop(stayoraT("Choose a JPG, PNG or WEBP photo."));
      am.classList.remove("bad"); am.textContent = stayoraT("Uploading your photo…"); af.classList.add("busy");
      shrinkPhoto(f, 800, true).then(function (small) {
        if (small.size > 3 * 1024 * 1024) return stop(stayoraT("The photo must be 3 MB or smaller."));
        if (small !== f) { var dt = new DataTransfer(); dt.items.add(small); ai.files = dt.files; }
        af.submit();
      });
    });
    window.addEventListener("pageshow", function (e) { if (e.persisted) { af.classList.remove("busy"); am.textContent = ""; ai.value = ""; } });
  }

  // ---------- Category bars: arrows + edge fades when the row scrolls ----------
  document.querySelectorAll("[data-cat-scroll]").forEach(function (wrap) {
    var row = wrap.querySelector(".cat-bar"), prev = wrap.querySelector(".cat-prev"), next = wrap.querySelector(".cat-next");
    if (!row) return;
    var upd = function () {
      var max = row.scrollWidth - row.clientWidth - 2, x = row.scrollLeft;
      var rtl = getComputedStyle(row).direction === "rtl"; if (rtl) x = -x;
      wrap.classList.toggle("can-prev", x > 2); wrap.classList.toggle("can-next", x < max);
      if (prev) prev.hidden = !(x > 2); if (next) next.hidden = !(x < max);
    };
    wrap.addEventListener("click", function (e) {
      var b = e.target.closest ? e.target.closest("[data-cat-dir]") : null;
      if (!b) return;
      row.scrollBy({ left: Number(b.getAttribute("data-cat-dir")) * Math.max(200, row.clientWidth * 0.7), behavior: "smooth" });
    });
    row.addEventListener("scroll", function () { requestAnimationFrame(upd); }, { passive: true });
    window.addEventListener("resize", upd);
    // keep the chosen category in view
    var on = row.querySelector("a.on");
    if (on && on.offsetLeft + on.offsetWidth > row.clientWidth) row.scrollLeft = on.offsetLeft - 40;
    upd();
  });

  // ---------- Search page filters on phones: "Filters" shows the price / guests / sort fields ----------
  var fl = document.querySelector("form[data-filters]");
  if (fl) {
    fl.classList.add("ix-collapsible");
    var ft = fl.querySelector("[data-filters-toggle]");
    if (ft) ft.addEventListener("click", function () {
      var open = !fl.classList.contains("ix-open");
      fl.classList.toggle("ix-open", open);
      ft.setAttribute("aria-expanded", open ? "true" : "false");
      if (open) { var first = fl.querySelector(".ix-adv input, .ix-adv select"); if (first) first.focus(); }
    });
  }

  // ---------- Greeting after login: close button ----------
  document.addEventListener("click", function (e) {
    var b = e.target.closest ? e.target.closest('[data-dismiss="hello"]') : null;
    if (!b) return;
    var card = b.closest("[data-hello]"); if (card) card.remove();
  });

  // ---------- Flash messages: close button, and success messages hide themselves after 6 s (paused while hovered or focused) ----------
  (function () {
    function hide(el) { if (!el || el.classList.contains("is-leaving")) return; var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (reduce) { el.remove(); return; } el.classList.add("is-leaving"); setTimeout(function () { el.remove(); }, 360); }
    document.addEventListener("click", function (e) { var b = e.target.closest ? e.target.closest('[data-dismiss="flash"]') : null; if (b) hide(b.closest("[data-flash]")); });
    document.querySelectorAll("[data-flash][data-autohide]").forEach(function (el) {
      var left = 6000, start = Date.now(), timer = null;
      function run() { start = Date.now(); timer = setTimeout(function () { hide(el); }, left); }
      function pause() { if (timer) { clearTimeout(timer); timer = null; left -= Date.now() - start; } }
      el.addEventListener("mouseenter", pause); el.addEventListener("focusin", pause);
      el.addEventListener("mouseleave", function () { if (!timer && !el.contains(document.activeElement)) run(); });
      el.addEventListener("focusout", function () { setTimeout(function () { if (!timer && !el.matches(":hover") && !el.contains(document.activeElement)) run(); }, 0); });
      run();
    });
  })();

  // ---------- Install as app (PWA): service worker ----------
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
    window.addEventListener("load", function () { navigator.serviceWorker.register("/sw.js").catch(function () { /* app bina iske bhi chalti hai */ }); });
  }
})();

// "Go back" buttons (error page): back in history if there is one, else the given page. (No onclick="": the CSP blocks it.)
document.addEventListener("click", function (e) {
  var b = e.target && e.target.closest && e.target.closest("[data-go-back]");
  if (!b) return;
  if (history.length > 1) history.back(); else location.assign(b.getAttribute("data-go-back") || "/");
});

// Actions take a short, deliberate "processing" moment, like big booking sites: the button shows a spinner and a
// working label, a thin bar runs along the top of the page, and only then is the form sent or the link opened.
// Nothing is skipped or changed: the same request goes to the server, just a moment later. While a form is on its
// way its button is disabled, so a second click can't send the same thing twice (two bookings, two messages).
// Forms or links whose own script handles them (they call preventDefault) are left alone, and so are links that open
// in a new tab, downloads and links to other sites. Coming back with the browser's Back button resets everything.
// To make an element instant, give it data-instant.
(function () {
  "use strict";
  var FORM_MS = 800, LINK_MS = 350, SAFETY_MS = 15000;
  var LABELS = [[/\/login\/?$/, stayoraT("Logging in\u2026")], [/\/signup\/?$/, stayoraT("Creating your account\u2026")], [/\/logout\/?$/, stayoraT("Logging out\u2026")],
                [/\/listings\/?$/, stayoraT("Publishing your listing\u2026")], [/\/reviews\/?$/, stayoraT("Posting your review\u2026")]];

  // thin progress bar at the top of the page
  var bar = document.createElement("div"); bar.className = "sx-topbar"; bar.setAttribute("aria-hidden", "true");
  document.body.appendChild(bar);
  var barStop = null;
  function startBar() { bar.classList.remove("on"); void bar.offsetWidth; bar.classList.add("on"); clearTimeout(barStop); barStop = setTimeout(stopBar, SAFETY_MS); }
  function stopBar() { bar.classList.remove("on"); }

  function release(form) {
    delete form.dataset.sending;
    form.querySelectorAll("[data-busy-btn]").forEach(function (b) {
      b.disabled = false; b.removeAttribute("aria-busy"); b.removeAttribute("data-busy-btn"); b.classList.remove("is-busy");
      if (b.dataset.busyHtml !== undefined) { b.innerHTML = b.dataset.busyHtml; delete b.dataset.busyHtml; }
    });
  }
  function labelFor(form) { var a = (form.getAttribute("action") || location.pathname).split("?")[0].split("#")[0];
    for (var k = 0; k < LABELS.length; k++) if (LABELS[k][0].test(a)) return LABELS[k][1]; return null; }
  // send the form the way the browser would have, keeping the clicked button's name/value and its form* overrides
  function send(form, sub) {
    if (sub && sub.name) { var h = document.createElement("input"); h.type = "hidden"; h.name = sub.name; h.value = sub.value; form.appendChild(h); }
    if (sub) ["action", "method", "enctype", "target"].forEach(function (k) { var v = sub.getAttribute("form" + k); if (v) form.setAttribute(k, v); });
    HTMLFormElement.prototype.submit.call(form);
  }

  document.addEventListener("submit", function (e) {
    var form = e.target;
    if (!form || form.tagName !== "FORM" || e.defaultPrevented) return;          // its own script handles it
    if (form.getAttribute("target") || form.hasAttribute("data-instant")) return;
    if (form.dataset.sending === "1") { e.preventDefault(); return; }             // already on its way
    var sub = e.submitter || form.querySelector("button[type=submit], button:not([type]), input[type=submit]");
    if (sub && sub.hasAttribute("data-instant")) return;
    e.preventDefault();
    form.dataset.sending = "1";
    var post = (form.getAttribute("method") || "get").toLowerCase() === "post";
    // the form's own handlers have already run (some set their own "Saving\u2026" text); now show the working state
    if (sub && !form.hasAttribute("data-busy")) {
      var own = sub.disabled, label = !own && post && sub.tagName === "BUTTON" ? labelFor(form) : null;
      if (label) { sub.dataset.busyHtml = sub.innerHTML; sub.textContent = label; }
      sub.disabled = true; sub.setAttribute("aria-busy", "true"); sub.setAttribute("data-busy-btn", ""); sub.classList.add("is-busy");
    }
    startBar();
    setTimeout(function () { send(form, e.submitter); }, FORM_MS);
    setTimeout(function () { release(form); }, SAFETY_MS);
  });

  document.addEventListener("click", function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var a = e.target.closest ? e.target.closest("a[href]") : null;
    if (!a || a.hasAttribute("download") || a.hasAttribute("data-instant") || (a.target && a.target !== "_self")) return;
    var raw = a.getAttribute("href"); if (!raw || raw.charAt(0) === "#") return;
    var url; try { url = new URL(a.href, location.href); } catch (_) { return; }
    if (url.origin !== location.origin || !/^https?:$/.test(url.protocol)) return;
    if (url.pathname === location.pathname && url.search === location.search && url.hash) return;   // same-page anchor
    e.preventDefault();
    startBar();
    setTimeout(function () { location.assign(url.href); }, LINK_MS);
  });

  window.addEventListener("pageshow", function () { stopBar(); document.querySelectorAll("form[data-sending]").forEach(release); });
})();
