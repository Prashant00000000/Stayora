// Bot protection for login and signup: a CAPTCHA (Cloudflare Turnstile) only when the attempt looks risky,
// so normal people never see one.
//
// Risky means any of:
//   * this browser session already had 2 or more failed logins
//   * 3 or more failed logins / 2FA codes from this network (masked IP) in the last 15 minutes
//   * 3 or more signups from this network in the last hour
//   * a platform-wide wave: more than LOGIN_SURGE_COUNT (default 50) failed logins in 10 minutes from anywhere
//     (credential stuffing spread over many IPs). The team is alerted, and everyone gets the check for a while.
//
// Off unless both TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY are set (then nothing changes for anyone).
// The rate limits and the account lock still apply whether this is on or not.
// The token is checked on the server with Cloudflare; if Cloudflare can't be reached, a risky attempt is refused
// (fail closed) with a "try again" message, never let through silently.
const SecurityEvent = require("../Models/securityEvent.js");
const security = require("./security.js");
const monitor = require("../utils/monitor.js");

const MIN = 60 * 1000;
const enabled = () => !!(String(process.env.TURNSTILE_SITE_KEY || "").trim() && String(process.env.TURNSTILE_SECRET_KEY || "").trim());
const siteKey = () => String(process.env.TURNSTILE_SITE_KEY || "").trim();

async function siteverify(token, ip) {
    const body = new URLSearchParams({ secret: String(process.env.TURNSTILE_SECRET_KEY || ""), response: String(token || "").slice(0, 2048) });
    if (ip) body.set("remoteip", ip);
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body, signal: AbortSignal.timeout(8000) });
    const j = await r.json().catch(() => ({}));
    return !!j.success;
}
let verifier = siteverify;
const setVerifier = (fn) => { verifier = fn || siteverify; };   // tests use a fake; never a network call there

const sumCount = async (q) => {
    const r = await SecurityEvent.aggregate([{ $match: q }, { $group: { _id: null, n: { $sum: "$count" } } }]);
    return (r[0] && r[0].n) || 0;
};

let surgeUntil = 0;
async function surge(now = Date.now()) {
    if (now < surgeUntil) return true;
    const n = await sumCount({ type: { $in: ["login_failed", "2fa_failed"] }, lastAt: { $gte: new Date(now - 10 * MIN) } });
    const max = Number(process.env.LOGIN_SURGE_COUNT) > 0 ? Number(process.env.LOGIN_SURGE_COUNT) : 50;
    if (n > max) {
        surgeUntil = now + 15 * MIN;
        await monitor.alert("login-surge", "Many failed logins across the site", `${n} failed logins in the last 10 minutes (alert above ${max}). This looks like password guessing from many places. Login and signup ask everyone for the bot check for 15 minutes.`, { area: "security" });
        return true;
    }
    return false;
}

// Is this login / signup attempt risky enough for the check?
async function risky(req, kind) {
    if (req.session && (req.session.loginFails || 0) >= 2) return true;
    const ip = security.maskIp(req.ip);
    const now = Date.now();
    if (kind === "signup") {
        if (await SecurityEvent.countDocuments({ type: "login", "meta.method": "signup", ip, at: { $gte: new Date(now - 60 * MIN) } }) >= 3) return true;
    } else if (await sumCount({ type: { $in: ["login_failed", "2fa_failed", "login_locked"] }, ip, lastAt: { $gte: new Date(now - 15 * MIN) } }) >= 3) return true;
    return surge(now);
}

// Middleware for GET and POST of /login and /signup. On GET it only decides whether to show the widget.
// On POST, a risky attempt without a valid token gets the form again with the widget and a message.
function guard(kind, view) {
    return async (req, res, next) => {
        if (!enabled()) return next();
        try {
            const need = await risky(req, kind);
            if (!need) return next();
            res.locals.botSiteKey = siteKey();
            if (req.method === "GET") return next();
            const token = req.body && req.body["cf-turnstile-response"];
            let ok = false, why = "Please complete the check below to show you're not a bot.";
            if (token) {
                try { ok = await verifier(token, req.ip); }
                catch (e) { why = "We couldn't run the bot check just now. Please try again in a moment."; }
                if (!ok && token) security.log(req, "bot_check_failed", { ok: false, meta: { reason: kind } });
            }
            if (ok) return next();
            const values = kind === "signup" ? { username: req.body && req.body.username, email: req.body && req.body.email } : { username: req.body && req.body.username };
            return res.status(400).render(view, { error: why, values });
        } catch (e) { next(e); }
    };
}

// Count failed logins in this browser session (used by risky())
const noteFailure = (req) => { if (req.session) req.session.loginFails = (req.session.loginFails || 0) + 1; };

module.exports = { enabled, siteKey, risky, guard, noteFailure, setVerifier, _resetSurge: () => { surgeUntil = 0; } };
