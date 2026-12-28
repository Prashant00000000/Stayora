// Writing a review: choose photos (a few at a time, take one out again) and send everything.
// Photos are redrawn in the browser first. That makes them small and drops the place and time a phone writes into them.
// The review goes with fetch, so when something fails the guest keeps the text and the photos.
// The stars and the text are checked by the script in views/listings/show.ejs, which runs first.
// Without this file the form still works: the browser sends it with the chosen photos.
(function () {
  "use strict";
  var form = document.getElementById("syReviewForm"), box = form && form.querySelector("[data-rv-add]");
  if (!box || !window.fetch || !window.FormData || !window.Promise) return;
  var input = box.querySelector("input[type=file]"), pick = box.querySelector(".rv-pick"), say = box.querySelector(".rv-say");
  var err = document.getElementById("syErr"), post = document.getElementById("syPost");
  var MAX = Number(box.dataset.max) || 4, MB = 1024 * 1024, TYPES = ["image/jpeg", "image/png", "image/webp"];
  // site.js runs after this file, so its function is looked up when a photo is chosen
  function shrink(f) { return window.stayoraShrink ? window.stayoraShrink(f, 1600, true) : Promise.resolve(f); }
  var list = [], work = Promise.resolve(), sending = false;

  // ---------- choosing ----------
  function refresh(note) {
    list.forEach(function (p, n) { p.x.setAttribute("aria-label", "Remove photo " + (n + 1)); });
    pick.hidden = list.length >= MAX;
    pick.classList.toggle("small", list.length > 0);
    say.textContent = note || (list.length ? list.length + " of " + MAX + " photos" : "");
    say.classList.toggle("bad", !!note);
  }
  function drop(p, note) {
    if (list.indexOf(p) === -1) return;
    list.splice(list.indexOf(p), 1); p.el.remove(); URL.revokeObjectURL(p.src);
    refresh(note);
  }
  function put(file) {
    var p = { file: file, src: URL.createObjectURL(file), el: document.createElement("div"), x: document.createElement("button") }, im = document.createElement("img");
    p.el.className = "rv-tile"; im.alt = "";
    im.addEventListener("error", function () { drop(p, "One file is not a photo we can open."); });
    im.src = p.src;
    p.x.type = "button"; p.x.innerHTML = '<i class="fa-solid fa-xmark" aria-hidden="true"></i>';
    p.x.addEventListener("click", function () { drop(p); input.focus(); });
    p.el.appendChild(im); p.el.appendChild(p.x);
    pick.parentNode.insertBefore(p.el, pick);
    list.push(p);
  }
  function add(files) {
    files = Array.prototype.slice.call(files);
    if (!files.length) return;
    work = work.then(function () {
      var ok = files.filter(function (f) { return TYPES.indexOf(f.type) !== -1; }), note = ok.length < files.length ? "Only JPG, PNG or WEBP photos work." : "";
      if (ok.length > MAX - list.length) { ok = ok.slice(0, MAX - list.length); note = "You can add up to " + MAX + " photos."; }
      if (ok.length) { say.classList.remove("bad"); say.textContent = "Preparing photos\u2026"; }
      return Promise.all(ok.map(shrink)).then(function (out) {
        out.forEach(function (f) {
          // The server takes 3 MB a photo and about 4 MB in one go
          var all = list.reduce(function (n, p) { return n + p.file.size; }, f.size);
          if (f.size > 3 * MB || all > 4 * MB) note = "One photo is too large. Choose a smaller one."; else put(f);
        });
        refresh(note);
      });
    });
  }
  input.addEventListener("change", function () { add(input.files); input.value = ""; });
  // Photos dropped anywhere on the form (dropped beside it, the browser would open the file and the text would be gone)
  ["dragover", "drop"].forEach(function (ev) {
    form.addEventListener(ev, function (e) {
      if (!e.dataTransfer || Array.prototype.indexOf.call(e.dataTransfer.types, "Files") === -1) return;
      e.preventDefault();
      if (ev === "drop" && !sending) add(e.dataTransfer.files);
    });
  });

  // ---------- sending ----------
  function busy(on, label) {
    sending = on; box.inert = on; post.disabled = on; post.textContent = label;
  }
  function failed(text) {
    busy(false, "Post review");
    err.textContent = text; err.hidden = false;
  }
  form.addEventListener("submit", function (e) {
    if (e.defaultPrevented) return;
    e.preventDefault();
    if (sending) return;
    busy(true, "Posting\u2026");
    work.then(function () {
      var data = new FormData(form);
      data.delete("photos");
      list.forEach(function (p) { data.append("photos", p.file); });
      if (list.length) post.textContent = list.length > 1 ? "Uploading your photos\u2026" : "Uploading your photo\u2026";
      return fetch(form.action, { method: "POST", body: data, credentials: "same-origin", headers: { Accept: "application/json", "X-Requested-With": "fetch" } });
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (r.ok && j.to) { location.assign(j.to); return; }
        failed(r.status === 401 ? "You are logged out. Log in again in a new tab, then press Post review here."
          : r.status === 413 ? "The photos are too large together. Remove one and try again."
          : j.message || "Something went wrong. Please try again.");
      });
    }, function () { failed("Your review was not sent. Check your internet and press Post review again."); });
  });
  window.addEventListener("pageshow", function (e) { if (e.persisted) busy(false, "Post review"); });
})();
