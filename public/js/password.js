// Live password checklist under a "new password" box. Same rules as utils/password.js (the server checks them again).
// Use: <input type="password" data-pw-rules data-pw-user="#usernameInput" data-pw-email="#emailInput" data-pw-confirm="#confirmInput">
(function () {
  var T = window.stayoraT || function (s) { return s; };
  var RULES = [
    { id: "length", text: T("10 to 64 characters"), test: function (p) { return p.length >= 10 && p.length <= 64; } },
    { id: "upper", text: T("An uppercase letter (A-Z)"), test: function (p) { return /[A-Z]/.test(p); } },
    { id: "lower", text: T("A lowercase letter (a-z)"), test: function (p) { return /[a-z]/.test(p); } },
    { id: "number", text: T("A number (0-9)"), test: function (p) { return /[0-9]/.test(p); } },
    { id: "symbol", text: T("A symbol, like ! @ # $ % & *"), test: function (p) { return /[^A-Za-z0-9\s]/.test(p); } },
    { id: "spaces", text: T("No spaces at the start or end"), test: function (p) { return p.length > 0 && p === p.trim(); } },
    { id: "personal", text: T("Doesn't contain your username or email"), test: null }
  ];

  function val(sel) { var el = sel && document.querySelector(sel); return el ? String(el.value || "").toLowerCase().trim() : ""; }

  function setup(input) {
    var box = document.createElement("div");
    box.className = "pw-rules";
    box.setAttribute("aria-live", "polite");
    var bar = document.createElement("div"); bar.className = "pw-bar"; bar.innerHTML = "<span></span>";
    var list = document.createElement("ul");
    RULES.forEach(function (r) {
      var li = document.createElement("li"); li.setAttribute("data-rule", r.id);
      li.innerHTML = '<i class="fa-solid fa-circle-xmark" aria-hidden="true"></i> ';
      li.appendChild(document.createTextNode(r.text));
      list.appendChild(li);
    });
    var done = document.createElement("p"); done.className = "pw-done"; done.hidden = true;
    done.innerHTML = '<i class="fa-solid fa-circle-check" aria-hidden="true"></i> ' + T("Strong password. All requirements met.");
    var match = null;
    box.appendChild(bar); box.appendChild(list); box.appendChild(done);
    // Put the checklist right after the field wrapper (or the input itself)
    var anchor = input.closest(".sa-field") || input.closest("label") || input;
    anchor.parentNode.insertBefore(box, anchor.nextSibling);

    var confirm = input.getAttribute("data-pw-confirm") && document.querySelector(input.getAttribute("data-pw-confirm"));
    if (confirm) {
      match = document.createElement("p"); match.className = "pw-match"; match.hidden = true;
      var canchor = confirm.closest(".sa-field") || confirm.closest("label") || confirm;
      canchor.parentNode.insertBefore(match, canchor.nextSibling);
    }

    function check() {
      var p = input.value || "", low = p.toLowerCase(), ok = 0;
      var name = val(input.getAttribute("data-pw-user")), mail = val(input.getAttribute("data-pw-email")).split("@")[0];
      RULES.forEach(function (r) {
        var pass = r.test ? r.test(p) : (p.length > 0 && !(name.length >= 3 && low.indexOf(name) !== -1) && !(mail.length >= 3 && low.indexOf(mail) !== -1));
        var li = list.querySelector('[data-rule="' + r.id + '"]');
        li.classList.toggle("ok", pass);
        li.querySelector("i").className = pass ? "fa-solid fa-circle-check" : "fa-solid fa-circle-xmark";
        if (pass) ok++;
      });
      var all = ok === RULES.length;
      box.classList.toggle("pw-all", all);
      box.classList.toggle("pw-started", p.length > 0);
      bar.firstChild.style.width = Math.round((ok / RULES.length) * 100) + "%";
      bar.setAttribute("data-level", all ? "4" : ok >= 5 ? "3" : ok >= 3 ? "2" : p ? "1" : "0");
      done.hidden = !all;
      input.setCustomValidity(all ? "" : T("Please meet all the password requirements"));
      if (match) {
        var c = confirm.value || "";
        match.hidden = !c;
        match.className = "pw-match " + (c && c === p ? "ok" : "bad");
        match.textContent = c && c === p ? T("Passwords match") : T("Passwords don't match yet");
      }
      return all;
    }
    input.addEventListener("input", check);
    if (confirm) confirm.addEventListener("input", check);
    ["data-pw-user", "data-pw-email"].forEach(function (a) {
      var el = input.getAttribute(a) && document.querySelector(input.getAttribute(a));
      if (el) el.addEventListener("input", check);
    });
    input.pwCheck = check;
    check();
  }

  document.querySelectorAll("input[data-pw-rules]").forEach(setup);
})();
