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
    var MAX = Number(lf.dataset.max) || 5, existing = Number(lf.dataset.existing) || 0;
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
      else if (files.some(function (f) { return OK.indexOf(f.type) === -1; })) msg = "Only JPG, PNG or WEBP photos are allowed.";
      else if (files.some(function (f) { return f.size > LIMIT; })) msg = "Each photo must be 3 MB or smaller.";
      showErr(msg);
      if (msg) { input.value = ""; }
      render();
      return !msg;
    };
    input.addEventListener("change", check);

    ["dragenter", "dragover"].forEach(function (ev) { drop2.addEventListener(ev, function (e) { e.preventDefault(); drop2.classList.add("over"); }); });
    ["dragleave", "drop"].forEach(function (ev) { drop2.addEventListener(ev, function (e) { e.preventDefault(); drop2.classList.remove("over"); }); });
    drop2.addEventListener("drop", function (e) {
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) { input.files = e.dataTransfer.files; check(); }
    });

    // jitne "Remove" tick hain, utne purane photos kam gine jayen
    var recount = function () {
      var removed = lf.querySelectorAll('input[name="removeImages[]"]:checked').length;
      existing = (Number(lf.dataset.existing) || 0) - removed;
      if (input.files.length) check();
    };
    lf.querySelectorAll('input[name="removeImages[]"]').forEach(function (c) { c.addEventListener("change", recount); });

    var sub = $("lfSubmit");
    lf.addEventListener("submit", function (e) {
      if (input.files.length && !check()) { e.preventDefault(); return; }
      sub.disabled = true; sub.textContent = "Saving…";
    });
    window.addEventListener("pageshow", function () { sub.disabled = false; sub.textContent = sub.dataset.label || sub.textContent.replace("Saving…", "Save"); });
    sub.dataset.label = sub.textContent;
  }
})();
