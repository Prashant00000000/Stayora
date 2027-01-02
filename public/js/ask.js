// "Are you sure?" and short messages in Stayora's own box in the middle of the screen, instead of the browser's grey
// confirm() / alert() at the top.
//   <button data-confirm="Delete SR-1 forever? This can't be undone.">  or  <form data-confirm="...">  is all a page needs.
//   window.stayoraAsk("Question? More text.") -> Promise<true | false>      window.stayoraTell("Message.") -> Promise
// The first sentence is the heading and its first word picks the icon and the label of the button.
(function () {
    "use strict";
    // Texts of the browser scripts: stayoraT("English", { n: 2 }) gives the Hindi from public/js/hi.js on a page in Hindi
    var HI = window.stayoraHi || {};
    var T = window.stayoraT = function (s, vars) {
        s = HI[s] || s;
        return vars ? s.replace(/\{(\w+)\}/g, function (m, k) { return vars[k] !== undefined ? vars[k] : m; }) : s;
    };
    var LOC = window.stayoraLoc = window.stayoraHi ? "hi-IN" : "en-IN";
    // The calendar (flatpickr) in the language of the page; call it before opening one
    window.stayoraCal = function () {
        if (!window.stayoraHi || !window.flatpickr) return;
        var names = function (n, make, o) { var a = []; for (var i = 0; i < n; i++) a.push(make(i).toLocaleDateString(LOC, o)); return a; };
        var day = function (i) { return new Date(2023, 0, 1 + i); }, month = function (i) { return new Date(2023, i, 1); };
        window.flatpickr.localize({
            weekdays: { shorthand: names(7, day, { weekday: "short" }), longhand: names(7, day, { weekday: "long" }) },
            months: { shorthand: names(12, month, { month: "short" }), longhand: names(12, month, { month: "long" }) }
        });
    };
    // In Hindi the verb comes last, so the kind of question is found by its words
    var HINDI = [[/रद्द/, "Cancel"], [/हटाएँ|छोड़ दें/, "Remove"], [/बंद करें/, "Close"]];
    function kindOf(message) {
        var k = KINDS[message.split(" ")[0]];
        if (!k && window.stayoraHi) HINDI.forEach(function (h) { if (!k && h[0].test(message.split("?")[0])) k = KINDS[h[1]]; });
        return k || ["fa-solid fa-question", "Yes", false];
    }
    var KINDS = {   // first word: [icon, button label, red?]
        Delete: ["fa-regular fa-trash-can", "Delete", true], Remove: ["fa-regular fa-trash-can", "Remove", true],
        Cancel: ["fa-solid fa-ban", "Yes, cancel it", true], Close: ["fa-solid fa-box-archive", "Close it", false],
        Mark: ["fa-solid fa-check", "Yes, it's solved", false], Approve: ["fa-solid fa-rotate-left", "Approve", false],
        Refund: ["fa-solid fa-rotate-left", "Refund", false], Change: ["fa-solid fa-user-gear", "Change role", false],
        Send: ["fa-regular fa-paper-plane", "Send", false]
    };
    var count = 0;

    function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; }

    function open(message, tell) {
        message = String(message);
        if (!window.HTMLDialogElement || !HTMLDialogElement.prototype.showModal) return Promise.resolve(tell ? window.alert(message) : window.confirm(message));
        return new Promise(function (done) {
            var kind = tell ? ["fa-solid fa-circle-info", "OK", false] : kindOf(message);
            var cut = message.search(/[?.!।](\s|$)/) + 1 || message.length, id = "ask" + (++count), ok = false;
            var box = el("dialog", "sy-dialog ask" + (kind[2] ? " ask-red" : ""));
            box.setAttribute("role", "alertdialog"); box.setAttribute("aria-labelledby", id);
            var icon = el("span", "ask-ic"); icon.setAttribute("aria-hidden", "true"); icon.appendChild(el("i", kind[0])); box.appendChild(icon);
            var head = el("h4", "", message.slice(0, cut)); head.id = id; box.appendChild(head);
            var rest = message.slice(cut).trim();
            if (rest) { var p = el("p", "", rest); p.id = id + "t"; box.setAttribute("aria-describedby", p.id); box.appendChild(p); }
            var row = el("div", "ask-row"), yes = el("button", "sx-btn ask-yes", T(kind[1])), no = tell ? null : el("button", "sx-btn sx-btn-ghost ask-no", T("Go back"));
            yes.type = "button"; yes.addEventListener("click", function () { ok = true; box.close(); });
            if (no) { no.type = "button"; no.addEventListener("click", function () { box.close(); }); row.appendChild(no); }
            row.appendChild(yes); box.appendChild(row);
            // a press that starts and ends outside the box closes it, like Esc: nothing is done
            var outside = false;
            box.addEventListener("pointerdown", function (e) { outside = e.target === box; });
            box.addEventListener("click", function (e) { if (outside && e.target === box) { var r = box.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) box.close(); } });
            // the page behind stays where it is
            ["wheel", "touchmove"].forEach(function (t) { box.addEventListener(t, function (e) { if (box.scrollHeight <= box.clientHeight) e.preventDefault(); }, { passive: false }); });
            box.addEventListener("close", function () { box.remove(); done(ok); });
            document.body.appendChild(box); box.showModal();
            (kind[2] && no ? no : yes).focus();   // Enter must not delete by accident
        });
    }
    window.stayoraAsk = function (message) { return open(message, false); };
    window.stayoraTell = function (message) { return open(message, true); };

    // Without requestSubmit (old browsers) a form can't be sent again with the same button: use the browser's own question
    var modern = !!(window.HTMLFormElement && HTMLFormElement.prototype.requestSubmit);
    document.addEventListener("click", function (e) {
        var b = e.target.closest && e.target.closest("button[data-confirm]");
        if (!b || !b.form) return;
        var message = b.getAttribute("data-confirm");
        if (!modern) { if (!window.confirm(message)) e.preventDefault(); return; }
        e.preventDefault();
        if (!b.form.reportValidity()) return;
        window.stayoraAsk(message).then(function (ok) { if (ok) b.form.requestSubmit(b); });
    });
    // sure: the form was just confirmed, let this one submit through
    var sure = null;
    window.stayoraAskForm = function (e, message) {
        var form = e.target, by = e.submitter;
        if (sure === form) return;
        if (!modern) { if (!window.confirm(message)) e.preventDefault(); return; }
        e.preventDefault(); e.stopImmediatePropagation();
        window.stayoraAsk(message).then(function (ok) { if (!ok) return; sure = form; try { form.requestSubmit(by || undefined); } finally { sure = null; } });
    };
    document.addEventListener("submit", function (e) { if (e.target.matches("form[data-confirm]")) window.stayoraAskForm(e, e.target.getAttribute("data-confirm")); }, true);
})();
