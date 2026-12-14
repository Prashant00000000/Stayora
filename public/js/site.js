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

  // ---------- search suggestions (Bootstrap list-group dropdown) ----------
  (function () {
    var inputs = document.querySelectorAll("input[data-suggest]");
    if (!inputs.length || !window.fetch) return;
    var box = document.createElement("div");
    box.className = "sg list-group shadow";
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
      var r = cur.getBoundingClientRect();
      box.style.left = (r.left + window.pageXOffset) + "px";
      box.style.top = (r.bottom + window.pageYOffset + 6) + "px";
      box.style.width = Math.max(r.width, 260) + "px";
    };
    var hide = function () { box.hidden = true; active = -1; if (cur) cur.setAttribute("aria-expanded", "false"); };
    var setActive = function (n) {
      var els = box.querySelectorAll(".list-group-item");
      els.forEach(function (e) { e.classList.remove("active"); });
      active = n;
      if (n >= 0 && els[n]) { els[n].classList.add("active"); els[n].scrollIntoView({ block: "nearest" }); }
    };
    var choose = function (it) {
      cur.value = it.value; hide();
      if (cur.form) cur.form.submit();
    };
    var draw = function (q) {
      if (!items.length) {
        box.innerHTML = '<div class="list-group-item sg-empty">No matching places or stays</div>';
      } else {
        box.innerHTML = items.map(function (it, i) {
          return '<button type="button" class="list-group-item list-group-item-action sg-item" role="option" data-i="' + i + '">' +
            '<i class="fa-solid ' + (it.type === "place" ? "fa-location-dot" : "fa-house") + '" aria-hidden="true"></i>' +
            '<span><span class="sg-main">' + mark(it.label, q) + '</span>' +
            (it.sub ? '<small class="sg-sub">' + esc(it.sub) + '</small>' : '') + '</span></button>';
        }).join("");
      }
      place(); box.hidden = false; active = -1; cur.setAttribute("aria-expanded", "true");
    };
    var load = function (q) {
      var my = ++seq;
      fetch("/api/suggest?q=" + encodeURIComponent(q), { credentials: "same-origin", headers: { Accept: "application/json" } })
        .then(function (r) { return r.ok ? r.json() : { items: [] }; })
        .then(function (j) { if (my !== seq || !cur) return; items = j.items || []; draw(q); })
        .catch(function () { hide(); });
    };

    inputs.forEach(function (inp) {
      inp.setAttribute("autocomplete", "off");
      inp.setAttribute("aria-autocomplete", "list");
      inp.setAttribute("aria-expanded", "false");
      inp.addEventListener("input", function () {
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
      });
    });
    box.addEventListener("mousedown", function (e) { e.preventDefault(); });
    box.addEventListener("click", function (e) {
      var b = e.target.closest(".sg-item");
      if (b && items[b.dataset.i]) choose(items[b.dataset.i]);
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
        if (!x.ok) { alert((x.j && x.j.message) || "Could not update wishlist"); return; }
        var on = !!x.j.wished;
        btn.classList.toggle("on", on);
        btn.setAttribute("aria-pressed", on ? "true" : "false");
        btn.setAttribute("aria-label", on ? "Remove from wishlist" : "Save to wishlist");
        btn.querySelector("i").className = (on ? "fa-solid" : "fa-regular") + " fa-heart";
        btn.classList.remove("pop"); void btn.offsetWidth; btn.classList.add("pop");
        // Wishlist page par hatayi hui card gayab karo
        if (!on && form.closest(".ix") && location.pathname === "/wishlist") {
          var card = form.closest(".lc"); if (card) card.remove();
        }
        var badge = document.querySelector(".sn-badge");
        if (badge) { badge.textContent = x.j.count > 99 ? "99+" : x.j.count; badge.hidden = !x.j.count; }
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

    // Upload se pehle phone/camera ki badi photos chhoti karo (lambi side 1600px, JPEG): upload tez, page tez.
    // Browser na kar paye to asli file hi jaati hai.
    var MAXSIDE = 1600, compressing = false;
    var shrink = function (f) {
      if (!window.createImageBitmap || !window.DataTransfer || OK.indexOf(f.type) === -1) return Promise.resolve(f);
      return createImageBitmap(f).then(function (bmp) {
        var scale = Math.min(1, MAXSIDE / Math.max(bmp.width, bmp.height));
        if (scale === 1 && f.size <= 900 * 1024) return f;
        var c = document.createElement("canvas");
        c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
        var ctx = c.getContext("2d");
        ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);   // PNG ka transparent hissa safed
        ctx.drawImage(bmp, 0, 0, c.width, c.height);
        if (bmp.close) bmp.close();
        return new Promise(function (res) { c.toBlob(res, "image/jpeg", 0.82); }).then(function (blob) {
          if (!blob || blob.size >= f.size) return f;
          return new File([blob], f.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg", lastModified: Date.now() });
        });
      }).catch(function () { return f; });
    };
    var onPick = function () {
      if (compressing) return;
      var files = Array.prototype.slice.call(input.files);
      if (!files.length || !window.DataTransfer) { check(); return; }
      compressing = true; showErr(""); prev.innerHTML = '<p class="lf-hint">Preparing photos…</p>';
      Promise.all(files.map(shrink)).then(function (out) {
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
      b.setAttribute("title", label);
      b.setAttribute("aria-label", label);
      var i = b.querySelector("i"); if (i) i.className = dark ? "fa-regular fa-sun" : "fa-regular fa-moon";
      var s = b.querySelector("[data-theme-label]"); if (s) s.textContent = label;
    });
    var meta = document.querySelector('meta[name="theme-color"]'); if (meta) meta.setAttribute("content", dark ? "#121215" : "#ff385c");
  };
  document.addEventListener("click", function (e) {
    var b = e.target.closest ? e.target.closest("[data-theme-toggle]") : null;
    if (!b) return;
    var dark = root.getAttribute("data-theme") !== "dark";
    if (dark) { root.setAttribute("data-theme", "dark"); root.setAttribute("data-bs-theme", "dark"); }
    else { root.removeAttribute("data-theme"); root.removeAttribute("data-bs-theme"); }
    try { localStorage.setItem("theme", dark ? "dark" : "light"); } catch (err) { /* private mode */ }
    paintTheme();
  });
  paintTheme();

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

// Forms answer the click at once: after a POST form is sent, its button shows it is working and is disabled, so a
// second click can't send the same thing twice (two bookings, two messages). Forms whose own script handles the
// submit (it calls preventDefault) and forms with data-busy (care.js / support.js) are left alone.
// Coming back with the browser's Back button, or a request that never leaves the page, enables the button again.
(function () {
  "use strict";
  var SAFETY_MS = 15000;
  function release(form) {
    delete form.dataset.sending;
    form.querySelectorAll("[data-busy-btn]").forEach(function (b) { b.disabled = false; b.removeAttribute("aria-busy"); b.removeAttribute("data-busy-btn"); b.classList.remove("is-busy"); });
  }
  document.addEventListener("submit", function (e) {
    var form = e.target;
    if (!form || form.tagName !== "FORM" || (form.getAttribute("method") || "get").toLowerCase() !== "post") return;
    if (form.hasAttribute("data-busy") || form.hasAttribute("data-no-busy") || form.getAttribute("target")) return;
    if (form.dataset.sending === "1") { e.preventDefault(); return; }   // already on its way
    var btn = e.submitter || form.querySelector("button[type=submit], button:not([type]), input[type=submit]");
    // After every other handler has run: only if the browser is really sending the form
    setTimeout(function () {
      if (e.defaultPrevented) return;
      form.dataset.sending = "1";
      if (btn && !btn.disabled) {
        btn.disabled = true; btn.setAttribute("aria-busy", "true"); btn.setAttribute("data-busy-btn", ""); btn.classList.add("is-busy");
      }
      setTimeout(function () { release(form); }, SAFETY_MS);
    }, 0);
  });
  window.addEventListener("pageshow", function () { document.querySelectorAll("form[data-sending]").forEach(release); });
})();
