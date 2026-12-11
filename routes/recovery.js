// Other ways in when the password is forgotten: passkeys (fingerprint / face / phone PIN) and recovery codes.
// Security questions ("your school's name") are deliberately NOT offered: the answers are often public or guessable,
// and NIST SP 800-63B says not to use them. Recovery codes are the safe version of the same idea.
const express = require("express");
const crypto = require("crypto");
const { sha256, randomToken } = require("../utils/crypto.js");
const passkeys = require("../services/passkeys.js");
const authService = require("../services/auth.js");
const Passkey = require("../Models/passkey.js");

const STRONG_AUTH_MS = 10 * 60 * 1000;     // after a passkey login: 10 minutes to set a new password without the old one
const RECOVERY_COUNT = 10;
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";   // no 0/o, 1/l/i look-alikes
const normCode = (c) => String(c || "").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 32);
function makeCode() {
    let s = "";
    for (let i = 0; i < 12; i++) s += ALPHABET[crypto.randomInt(0, ALPHABET.length)];
    return s.slice(0, 4) + "-" + s.slice(4, 8) + "-" + s.slice(8);     // 12 chars, about 59 bits of randomness
}

module.exports = function ({ User, wrapAsync, Expresserror, isLoggedIn, setFlash, authLimiter, makeLimiter, safePath }) {
    const router = express.Router();
    // Own limits, so using these does not eat into the login form's 10 tries. Passkey answers are signed by the
    // device and can't be guessed, so they can be a bit looser. (Recovery codes CAN be guessed: they keep authLimiter.)
    const accountLimiter = makeLimiter(30, 15 * 60 * 1000);
    const pkLoginLimiter = makeLimiter(40, 15 * 60 * 1000);
    const json = express.json({ limit: "64kb" });
    const strongRecently = (req) => req.session && req.session.strongAuthAt && Date.now() - req.session.strongAuthAt < STRONG_AUTH_MS;

    // ---------- Passkeys on the profile ----------
    router.post("/account/passkeys/options", isLoggedIn, accountLimiter, json, wrapAsync(async (req, res) => {
        const { options, count } = await passkeys.registrationOptions(req, req.user);
        if (count >= passkeys.MAX_PER_USER) return res.status(400).json({ ok: false, message: `You can have up to ${passkeys.MAX_PER_USER} passkeys. Remove one first.` });
        req.session.pkReg = { challenge: options.challenge, at: Date.now() };
        res.json({ ok: true, options });
    }));

    router.post("/account/passkeys", isLoggedIn, accountLimiter, json, wrapAsync(async (req, res) => {
        const c = req.session.pkReg;
        delete req.session.pkReg;
        if (!passkeys.fresh(c)) return res.status(400).json({ ok: false, message: "That took too long. Please try again." });
        let pk = null;
        try { pk = await passkeys.register(req, req.user, req.body && req.body.response, c.challenge, req.body && req.body.name); }
        catch (e) { if (e.code === 11000) return res.status(409).json({ ok: false, message: "This passkey is already saved." }); }
        if (!pk) return res.status(400).json({ ok: false, message: "That passkey couldn't be saved. Please try again." });
        setFlash(req, "success", `Passkey "${pk.name}" added. Next time, log in with your fingerprint, face or phone PIN.`);
        res.json({ ok: true });
    }));

    router.post("/account/passkeys/:id/remove", isLoggedIn, wrapAsync(async (req, res) => {
        if (!/^[a-f0-9]{24}$/.test(req.params.id)) throw new Expresserror("Not found", 404);
        const r = await Passkey.deleteOne({ _id: req.params.id, user: req.user._id });
        setFlash(req, r.deletedCount ? "success" : "error", r.deletedCount ? "Passkey removed." : "That passkey wasn't found.");
        res.redirect("/profile#passkeys");
    }));

    // ---------- Log in with a passkey (login page and "forgot password") ----------
    router.post("/login/passkey/options", pkLoginLimiter, json, wrapAsync(async (req, res) => {
        const options = await passkeys.authenticationOptions(req);
        req.session.pkAuth = { challenge: options.challenge, at: Date.now(), reset: !!(req.body && req.body.reset), returnTo: req.session.returnTo || null };
        res.json({ ok: true, options });
    }));

    router.post("/login/passkey", pkLoginLimiter, json, wrapAsync(async (req, res, next) => {
        const c = req.session.pkAuth;
        delete req.session.pkAuth;
        if (!passkeys.fresh(c)) return res.status(400).json({ ok: false, message: "That took too long. Please try again." });
        const pk = await passkeys.authenticate(req, req.body && req.body.response, c.challenge);
        if (!pk) return res.status(401).json({ ok: false, message: "That passkey didn't work. Try again, or use your password." });
        const user = await User.findById(pk.user);
        if (!user) return res.status(401).json({ ok: false, message: "That passkey didn't work. Try again, or use your password." });
        if (user.disabled) return res.status(403).json({ ok: false, message: "This account has been suspended. Please contact support." });
        // A passkey with fingerprint/face/PIN is already two factors (the device + you), so no extra code is asked
        req.login(user, (err) => {
            if (err) return next(err);
            req.session.authAt = Date.now();
            req.session.strongAuthAt = Date.now();
            User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } }).catch(() => { });
            if (c.reset) {
                setFlash(req, "success", "You're logged in with your passkey. Choose a new password below.");
                return res.json({ ok: true, next: "/profile#security" });
            }
            setFlash(req, "success", `Welcome back, ${user.username}!`);
            res.json({ ok: true, next: safePath(c.returnTo) });
        });
    }));

    // ---------- Recovery codes ----------
    // Make (or remake) 10 codes. Shown once; only their hashes are kept. Needs the password, or a passkey login just now.
    router.post("/account/recovery-codes", isLoggedIn, accountLimiter, wrapAsync(async (req, res) => {
        if (authService.hasPassword(req.user) && !strongRecently(req)) {
            const pw = typeof req.body.password === "string" ? req.body.password : "";
            if (!pw || !(await authService.checkPassword(req.user._id, pw))) {
                setFlash(req, "error", "Your password is not correct.");
                return res.redirect("/profile#recovery");
            }
        }
        const codes = Array.from({ length: RECOVERY_COUNT }, makeCode);
        await User.updateOne({ _id: req.user._id }, { $set: { recoveryCodes: codes.map(c => sha256("recovery:" + normCode(c))), recoveryCodesAt: new Date() } });
        res.set("Cache-Control", "no-store");     // the codes must not stay in any cache
        res.render("users/recovery-codes.ejs", { pageTitle: "Your recovery codes", codes });
    }));

    // Forgot password -> "use a recovery code": the code is used up and opens the normal reset page
    router.post("/forgot/recovery", authLimiter, wrapAsync(async (req, res) => {
        const login = typeof req.body.login === "string" ? req.body.login.slice(0, 254) : "";
        const code = normCode(req.body.code);
        const again = (msg, status = 400) => res.status(status).render("users/forgot.ejs", { pageTitle: "Forgot password", error: null, sent: false, devLink: null, email: "", recoveryError: msg, recoveryLogin: login });
        if (!login.trim() || code.length !== 12) return again("Enter your username or email and a recovery code (like abcd-efgh-jkmn).");
        const v = login.trim().toLowerCase();
        const user = await User.findOne(v.includes("@") ? { email: v } : { username: v }).select("+recoveryCodes");
        const h = sha256("recovery:" + code);
        // Atomic: a code can be used only once, even if sent twice at the same moment
        const used = user && !user.disabled ? await User.updateOne({ _id: user._id, recoveryCodes: h }, { $pull: { recoveryCodes: h } }) : null;
        if (!used || !used.modifiedCount) return again("That username/email and recovery code don't match. Check the code, or use another way below.", 401);
        const token = randomToken(32);
        await User.updateOne({ _id: user._id }, { $set: { resetHash: sha256(token), resetExpires: new Date(Date.now() + 15 * 60 * 1000) } });
        const left = Math.max(0, (user.recoveryCodes || []).length - 1);
        setFlash(req, "success", `Recovery code accepted (${left} left). Choose a new password now.`);
        res.redirect("/reset/" + token);
    }));

    router.strongRecently = strongRecently;
    return router;
};
