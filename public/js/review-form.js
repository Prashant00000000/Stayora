// Photos in reviews, in two places on the listing page:
//  - the form for a new review: choose photos (a few at a time, take one out again) and send everything
//  - "Add photos" on your own posted review: choosing them sends them
// Photos are redrawn in the browser first. That makes them small and drops the place and time a phone writes into them.
// Everything goes with fetch, so when something fails the guest keeps the text and the photos and can read why.
// The stars and the text are checked by the script in views/listings/show.ejs, which runs first.
// Without this file both forms still work: the browser sends them with the chosen photos.
(function () {
  "use strict";
  var T = window.stayoraT || function (s) { return s; };
  if (!window.fetch || !window.FormData || !window.Promise || !window.DataTransfer) return;
  var MB = 1024 * 1024, TYPES = ["image/jpeg", "image/png", "image/webp"], ODD = T("One file is not a photo we can open.");
  // site.js, which makes photos small, runs after this file: wait for it, also with photos chosen very early
  var ready = new Promise(function (ok) { if (document.readyState === "complete") ok(); document.addEventListener("DOMContentLoaded", ok); window.addEventListener("load", ok); });
  function shrink(f) { return ready.then(function () { return window.stayoraShrink ? window.stayoraShrink(f, 1600, true) : f; }); }

  // Can the browser show it? A damaged file would only leave an empty frame in the review
  function opens(f) {
    return new Promise(function (ok) {
      var im = new Image(), u = URL.createObjectURL(f);
      im.onload = im.onerror = function (e) { URL.revokeObjectURL(u); ok(e.type === "load"); };
      im.src = u;
    });
  }

  // The photos that can go along, made small, and a note when one was left out.
  // room: how many more fit; many: the note when more were chosen; used: bytes already chosen
  function prepare(files, room, many, used) {
    var ok = files.filter(function (f) { return TYPES.indexOf(f.type) !== -1; }), note = ok.length < files.length ? T("Only JPG, PNG or WEBP photos work.") : "";
    if (ok.length > room) { ok = ok.slice(0, room); note = many; }
    return Promise.all(ok.map(function (f) {
      return shrink(f).then(function (s) { return opens(s).then(function (good) { return good ? s : null; }); });
    })).then(function (small) {
      // The server takes 3 MB a photo and about 4 MB in one go
      var fit = small.filter(function (f) {
        if (!f) { note = ODD; return false; }
        if (f.size > 3 * MB || used + f.size > 4 * MB) { note = T("One photo is too large. Choose a smaller one."); return false; }
        used += f.size; return true;
      });
      return { files: fit, note: note };
    });
  }

  // Sends the form with exactly these photos. back(text): it did not work, the guest can try again (no text: no connection).
  // The form also says how many photos it sends. If fewer arrive, the server saves nothing and answers 422:
  // then the browser sends the same form once more by itself, without fetch.
  function send(form, files, back) {
    form.elements.photoCount.value = files.length;
    var data = new FormData(form);
    data.delete("photos");
    files.forEach(function (f) { data.append("photos", f); });
    fetch(form.action, { method: "POST", body: data, credentials: "same-origin", headers: { Accept: "application/json", "X-Requested-With": "fetch" } }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (r.ok && j.to) { location.assign(j.to); return; }
        if (r.status === 422) {
          var dt = new DataTransfer(); files.forEach(function (f) { dt.items.add(f); });
          form.querySelector("input[type=file]").files = dt.files;
          HTMLFormElement.prototype.submit.call(form); return;
        }
        back(r.status === 401 ? T("You are logged out. Log in again in a new tab, then try again here.")
          : r.status === 413 ? T("The photos are too large together. Choose fewer and try again.")
          : j.message || T("Something went wrong. Please try again."));
      });
    }).catch(function () { back(""); });
  }
  // The chosen files, and the input is empty again (so the same file can be chosen twice)
  function take(input) { var f = Array.prototype.slice.call(input.files); input.value = ""; return f; }

  // ---------- a new review ----------
  function newReview(form, box) {
    var input = box.querySelector("input[type=file]"), pick = box.querySelector(".rv-pick"), say = box.querySelector(".rv-say");
    var err = document.getElementById("syErr"), post = document.getElementById("syPost");
    var MAX = Number(box.dataset.max) || 4, list = [], work = Promise.resolve(), sending = false, refused = false;

    function refresh(note) {
      list.forEach(function (p, n) { p.x.setAttribute("aria-label", T("Remove photo {n}", { n: n + 1 })); });
      pick.hidden = list.length >= MAX;
      pick.classList.toggle("small", list.length > 0);
      say.textContent = note || (list.length ? T("{a} of {b} photos", { a: list.length, b: MAX }) : "");
      say.classList.toggle("bad", !!note);
      refused = !!note && !list.length;
    }
    function drop(p) { list.splice(list.indexOf(p), 1); p.el.remove(); URL.revokeObjectURL(p.src); refresh(); }
    function put(file) {
      var p = { file: file, src: URL.createObjectURL(file), el: document.createElement("div"), x: document.createElement("button") }, im = document.createElement("img");
      p.el.className = "rv-tile"; im.alt = ""; im.src = p.src;
      p.x.type = "button"; p.x.innerHTML = '<i class="fa-solid fa-xmark" aria-hidden="true"></i>';
      p.x.addEventListener("click", function () { drop(p); input.focus(); });
      p.el.appendChild(im); p.el.appendChild(p.x);
      pick.parentNode.insertBefore(p.el, pick);
      list.push(p);
    }
    function add(files) {
      if (!files.length) return;
      work = work.then(function () {
        say.classList.remove("bad"); say.textContent = T("Preparing photos\u2026");
        return prepare(files, MAX - list.length, T("You can add up to {n} photos.", { n: MAX }), list.reduce(function (n, p) { return n + p.file.size; }, 0));
      }).then(function (r) { r.files.forEach(put); refresh(r.note); }).catch(function () { refresh(ODD); });
    }
    input.addEventListener("change", function () { add(take(input)); });
    add(take(input));   // chosen before this script was ready
    // Photos dropped anywhere on the form (dropped beside it, the browser would open the file and the text would be gone)
    ["dragover", "drop"].forEach(function (ev) {
      form.addEventListener(ev, function (e) {
        if (!e.dataTransfer || Array.prototype.indexOf.call(e.dataTransfer.types, "Files") === -1) return;
        e.preventDefault();
        if (ev === "drop" && !sending) add(Array.prototype.slice.call(e.dataTransfer.files));
      });
    });

    function busy(on, label) { sending = on; box.inert = on; post.disabled = on; post.textContent = label; }
    function failed(text) { busy(false, T("Post review")); err.textContent = text; err.hidden = false; }
    form.addEventListener("submit", function (e) {
      if (e.defaultPrevented) return;
      e.preventDefault();
      if (sending) return;
      busy(true, T("Posting\u2026"));
      add(take(input));   // put back by the browser (after "Back"), without telling this script
      work.then(function () {
        // The photo the guest chose could not be used: ask once, instead of posting without it
        if (refused) { refused = false; failed(T("Your photo was not added. Choose another one, or press Post review again to post without a photo.")); return; }
        if (list.length) post.textContent = list.length > 1 ? T("Uploading your photos\u2026") : T("Uploading your photo\u2026");
        send(form, list.map(function (p) { return p.file; }), function (text) { failed(text || T("Your review was not sent. Check your internet and press Post review again.")); });
      });
    });
    window.addEventListener("pageshow", function (e) { if (e.persisted) busy(false, T("Post review")); });
  }
  var form = document.getElementById("syReviewForm"), box = form && form.querySelector("[data-rv-add]");
  if (box) newReview(form, box);

  // ---------- "Add photos" on a posted review ----------
  function addTo(form) {
    var input = form.querySelector("input[type=file]"), say = form.querySelector(".rv-say");
    if (!input.files.length || form.dataset.busy) return;
    var files = take(input), n = files.length, left = Number(form.getAttribute("data-rv-more")) || 1;
    function stop(text) { delete form.dataset.busy; form.inert = false; say.textContent = text; say.classList.add("bad"); input.focus({ preventScroll: true }); }
    form.dataset.busy = "1"; form.inert = true;
    say.classList.remove("bad"); say.textContent = n > 1 ? T("Uploading your photos\u2026") : T("Uploading your photo\u2026");
    prepare(files, left, left === 1 ? T("You can add 1 more photo.") : form.hasAttribute("data-has") ? T("You can add up to {n} more photos.", { n: left }) : T("You can add up to {n} photos.", { n: left }), 0).then(function (r) {
      if (r.note) return stop(r.note);   // one of them can't be used: nothing is sent, the guest chooses again
      send(form, r.files, function (text) { stop(text || T("Your photos were not sent. Check your internet and try again.")); });
    }).catch(function () { stop(ODD); });
  }
  // On the document: "Show more reviews" brings new cards
  document.addEventListener("change", function (e) { var f = e.target.form; if (f && f.hasAttribute("data-rv-more")) addTo(f); });
  document.querySelectorAll("form[data-rv-more]").forEach(addTo);   // chosen before this script was ready
  window.addEventListener("pageshow", function (e) {
    if (e.persisted) document.querySelectorAll("form[data-rv-more][data-busy]").forEach(function (f) { delete f.dataset.busy; f.inert = false; f.querySelector(".rv-say").textContent = ""; });
  });
})();
