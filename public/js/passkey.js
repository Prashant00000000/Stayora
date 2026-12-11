// Passkeys in the browser: add one (profile) and log in with one (login page, forgot password page).
// The server side is routes/recovery.js + services/passkeys.js.
(function () {
  "use strict";
  var supported = !!(window.PublicKeyCredential && navigator.credentials && navigator.credentials.create);

  document.querySelectorAll("[data-pk-only]").forEach(function (el) { el.hidden = !supported; });
  document.querySelectorAll("[data-pk-none]").forEach(function (el) { el.hidden = supported; });

  // "Are you sure?" for the remove buttons
  document.querySelectorAll("form[data-confirm]").forEach(function (f) {
    f.addEventListener("submit", function (e) { if (!window.confirm(f.getAttribute("data-confirm"))) e.preventDefault(); });
  });
  if (!supported) return;

  // base64url <-> ArrayBuffer
  function toBuf(s) {
    s = s.replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4) s += "=";
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
  }
  function toB64(buf) {
    var bytes = new Uint8Array(buf), bin = "";
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function post(url, body) {
    return fetch(url, {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify(body || {})
    }).then(function (r) {
      return r.json().catch(function () { return { ok: false, message: r.status === 429 ? "Too many tries. Please wait a few minutes." : "Something went wrong. Please try again." }; });
    });
  }

  function showError(btn, msg) {
    var box = btn.closest("[data-pk-only]") || btn.parentNode;
    var err = box.querySelector("[data-pk-error]");
    if (!err) return;
    err.textContent = (msg && msg.text) || msg || "";
    // Galat address par khuli site: sahi site ka link bhi do
    if (msg && msg.link) {
      var a = document.createElement("a");
      a.href = msg.link; a.textContent = msg.linkText; a.style.fontWeight = "600";
      err.appendChild(document.createTextNode(" ")); err.appendChild(a);
    }
    err.hidden = !err.textContent;
  }
  // Passkey sirf usi site par chalta hai jiske liye bana hai (jaise stayora-two.vercel.app).
  // Site kisi aur address par khuli ho (Vercel ka deployment link, localhost) to browser ka angrezi technical error
  // dikhane ke bajaye pehle hi saaf batao.
  function checkSite(rpId) {
    var h = location.hostname;
    if (!rpId || h === rpId || h.slice(-(rpId.length + 1)) === "." + rpId) return;
    var e = new Error("wrong site");
    e.site = "https://" + rpId + location.pathname + location.search;
    e.rpId = rpId;
    throw e;
  }
  // The user closed the fingerprint/face prompt: not really an error
  function niceError(e) {
    if (e && e.site) return { text: "Passkeys only work on the main Stayora site. You opened a different address (" + location.hostname + ").", link: e.site, linkText: "Open " + e.rpId };
    if (e && e.name === "SecurityError") return "Passkeys don't work on this address. Open the main Stayora site and try again.";
    if (e && (e.name === "NotAllowedError" || e.name === "AbortError")) return "Cancelled. Try again when you're ready.";
    if (e && e.name === "InvalidStateError") return "This device already has a passkey for your account.";
    return (e && e.message) || "That didn't work. Please try again.";
  }
  function busy(btn, on) {
    if (on) { btn.dataset.label = btn.innerHTML; btn.disabled = true; btn.textContent = "Waiting for your device…"; }
    else { btn.disabled = false; if (btn.dataset.label) btn.innerHTML = btn.dataset.label; }
  }

  // ----- Add a passkey (profile) -----
  document.querySelectorAll("[data-pk-add]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      showError(btn, ""); busy(btn, true);
      var box = btn.closest("[data-pk-only]"), nameEl = box && box.querySelector("[data-pk-name]");
      post("/account/passkeys/options").then(function (r) {
        if (!r.ok) throw new Error(r.message);
        var o = r.options;
        checkSite(o.rp && o.rp.id);
        o.challenge = toBuf(o.challenge);
        o.user.id = toBuf(o.user.id);
        (o.excludeCredentials || []).forEach(function (c) { c.id = toBuf(c.id); });
        return navigator.credentials.create({ publicKey: o });
      }).then(function (cred) {
        var resp = {
          id: cred.id, rawId: toB64(cred.rawId), type: cred.type,
          clientExtensionResults: cred.getClientExtensionResults ? cred.getClientExtensionResults() : {},
          authenticatorAttachment: cred.authenticatorAttachment || undefined,
          response: {
            clientDataJSON: toB64(cred.response.clientDataJSON),
            attestationObject: toB64(cred.response.attestationObject),
            transports: cred.response.getTransports ? cred.response.getTransports() : []
          }
        };
        return post("/account/passkeys", { response: resp, name: nameEl ? nameEl.value : "" });
      }).then(function (r) {
        if (!r.ok) throw new Error(r.message);
        location.hash = "passkeys";
        location.reload();
      }).catch(function (e) { busy(btn, false); showError(btn, niceError(e)); });
    });
  });

  // ----- Log in with a passkey -----
  document.querySelectorAll("[data-pk-login]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      showError(btn, ""); busy(btn, true);
      post("/login/passkey/options", { reset: btn.getAttribute("data-pk-reset") === "1" }).then(function (r) {
        if (!r.ok) throw new Error(r.message);
        var o = r.options;
        checkSite(o.rpId);
        o.challenge = toBuf(o.challenge);
        (o.allowCredentials || []).forEach(function (c) { c.id = toBuf(c.id); });
        return navigator.credentials.get({ publicKey: o });
      }).then(function (cred) {
        var resp = {
          id: cred.id, rawId: toB64(cred.rawId), type: cred.type,
          clientExtensionResults: cred.getClientExtensionResults ? cred.getClientExtensionResults() : {},
          authenticatorAttachment: cred.authenticatorAttachment || undefined,
          response: {
            clientDataJSON: toB64(cred.response.clientDataJSON),
            authenticatorData: toB64(cred.response.authenticatorData),
            signature: toB64(cred.response.signature),
            userHandle: cred.response.userHandle ? toB64(cred.response.userHandle) : undefined
          }
        };
        return post("/login/passkey", { response: resp });
      }).then(function (r) {
        if (!r.ok) throw new Error(r.message);
        location.href = r.next || "/listings";
      }).catch(function (e) { busy(btn, false); showError(btn, niceError(e)); });
    });
  });
})();
