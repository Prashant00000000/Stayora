// Sessions, security log and security emails.
//  * Every login makes a LoginSession row; the session cookie points to it. Ending that row ends the login,
//    so users can see where they are logged in and log other devices out.
//  * Sessions end after a time of no use (idle) and after a fixed time (absolute). Admins: much shorter.
//  * A login from a browser this account has never used sends an email.
//  * Security events go to SecurityEvent (never passwords, codes, tokens or session ids).
const crypto = require("crypto");
const LoginSession = require("../Models/loginSession.js");
const SecurityEvent = require("../Models/securityEvent.js");
const User = require("../Models/user.js");
const { sendMail, templates } = require("../utils/mailer.js");

const MIN = 60 * 1000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const LIMITS = {
    user: { idle: 7 * DAY, absolute: 30 * DAY },
    admin: { idle: 2 * HOUR, absolute: 12 * HOUR }
};
const limitsFor = (user) => LIMITS[user && user.role === "admin" ? "admin" : "user"];
const REAUTH_MS = 30 * MIN;         // sensitive actions need a login from the last 30 minutes
const TOUCH_MS = 5 * MIN;           // lastSeenAt is written at most every 5 minutes
const DEVICE_COOKIE = "did";
const isProd = process.env.NODE_ENV === "production";

// ---------- small helpers ----------
const sha = (s) => crypto.createHash("sha256").update(String(s)).digest("hex");

// Shortened IP: enough to recognise "that was me at home", not enough to pin a person down
function maskIp(ip) {
    let s = String(ip || "").replace(/^::ffff:/, "");
    if (/^\d+\.\d+\.\d+\.\d+$/.test(s)) return s.replace(/\.\d+$/, ".x");
    if (s.includes(":")) return s.split(":").slice(0, 3).join(":") + ":…";
    return s.slice(0, 40);
}

function deviceOf(ua) {
    ua = String(ua || "");
    const browser = /Edg\//.test(ua) ? "Edge" : /OPR\/|Opera/.test(ua) ? "Opera" : /SamsungBrowser/.test(ua) ? "Samsung Internet"
        : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) && /Version\//.test(ua) ? "Safari" : "";
    const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad|iPod/.test(ua) ? "iOS"
        : /Mac OS X|Macintosh/.test(ua) ? "macOS" : /CrOS/.test(ua) ? "ChromeOS" : /Linux/.test(ua) ? "Linux" : "";
    if (!browser && !os) return "Unknown device";
    return (browser || "Browser") + (os ? " on " + os : "");
}

const cookieOf = (req, name) => {
    const m = String(req.headers.cookie || "").match(new RegExp("(?:^|;\\s*)" + name + "=([^;]*)"));
    return m ? decodeURIComponent(m[1]) : "";
};

// A random id for this browser, kept in its own long-lived cookie (not the login cookie)
function deviceId(req, res) {
    let id = cookieOf(req, DEVICE_COOKIE);
    if (!/^[a-f0-9]{32}$/.test(id)) {
        id = crypto.randomBytes(16).toString("hex");
        res.cookie(DEVICE_COOKIE, id, { httpOnly: true, secure: isProd, sameSite: "lax", maxAge: 400 * DAY, path: "/" });
    }
    return id;
}

/** This browser, as a hash (the cookie itself is never stored). */
const browserHash = (req, res) => sha("device:" + deviceId(req, res));

const baseUrl = (req) => (process.env.BASE_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "");

// ---------- security log ----------
// Never throws: a log problem must not break a login.
const MERGE_MS = 10 * MIN;                  // same failure, same IP, within 10 minutes: one row, count + 1
const SHORT_KEEP_MS = 30 * DAY;            // failures with no account are kept 30 days (others 180)

/** @param {any} req @param {string} type @param {{ user?: any, ok?: boolean, meta?: any }} [opts] */
function log(req, type, { user, ok = true, meta } = {}) {
    const now = new Date();
    const uid = user ? (user._id || user) : undefined;
    const doc = { type, ok, user: uid, ip: req ? maskIp(req.ip) : undefined, device: req ? deviceOf(req.get && req.get("user-agent")) : undefined, meta, at: now, lastAt: now };
    if (!ok && !uid) doc.expiresAt = new Date(now.getTime() + SHORT_KEEP_MS);
    const save = async () => {
        if (!ok) {
            const merged = await SecurityEvent.updateOne(
                { type, ok: false, ip: doc.ip || null, user: uid || null, "meta.reason": (meta && meta.reason) || null, lastAt: { $gt: new Date(now.getTime() - MERGE_MS) } },
                { $inc: { count: 1 }, $set: { lastAt: now, ...(doc.expiresAt ? { expiresAt: doc.expiresAt } : {}) } });
            if (merged.modifiedCount) return;
            console.warn(`[security] ${type}${uid ? " user=" + uid : ""} ip=${doc.ip || "-"}`);   // first of a series only
        }
        await SecurityEvent.create(doc);
    };
    if (ok) return save().catch((e) => console.error("[security] log failed:", e.message));
    // Same failure twice in quick succession: let the first one finish (and create its row) before the
    // second looks for a row to merge into, or both would create a new row.
    const key = [type, doc.ip || "", uid || "", (meta && meta.reason) || ""].join("|");
    const run = (pendingLogs.get(key) || Promise.resolve()).then(save).catch((e) => console.error("[security] log failed:", e.message));
    pendingLogs.set(key, run);
    run.then(() => { if (pendingLogs.get(key) === run) pendingLogs.delete(key); });
    return run;
}
const pendingLogs = new Map();

// Email the account owner about something that changed. Never throws.
async function notify(req, user, what, details = []) {
    try {
        if (!user || !user.email) return;
        const when = new Date().toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) + " IST";
        const lines = [`When: ${when}`, req ? `Device: ${deviceOf(req.get("user-agent"))}` : "", req ? `IP address: ${maskIp(req.ip)}` : "", ...details];
        await sendMail({ to: user.email, ...templates.securityAlert(user, what, lines, baseUrl(req) + "/profile#sessions") });
    } catch (e) { console.error("[security] alert mail failed:", e.message); }
}

// ---------- sessions ----------
// Call inside req.login's callback (the session id is already new there, so an old one can't be reused).
async function startSession(req, res, user, method, { mfa = false } = {}) {
    const now = Date.now();
    const ls = await LoginSession.create({
        user: user._id, method, mfa: !!mfa, device: deviceOf(req.get("user-agent")), ip: maskIp(req.ip),
        createdAt: now, lastSeenAt: now, expiresAt: new Date(now + limitsFor(user).absolute)
    });
    req.session.lsid = String(ls._id);
    req.session.authAt = now;
    req.session.mfa = !!mfa;
    const { afterResponse } = require("../utils/afterResponse.js");
    await afterResponse("last login time", () => User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } }));

    // New browser for this account? The first one we ever see (signup, or the first login after this
    // feature arrived) is the starting point, not "new".
    let newDevice = false;
    try {
        const h = browserHash(req, res);
        await require("./push.js").relink(user._id, h, ls._id);       // notifications that were on in this browser go on
        const u = await User.findById(user._id).select("+knownDevices").lean();
        const known = (u && u.knownDevices) || [];
        if (!known.includes(h)) {
            newDevice = known.length > 0;
            await User.updateOne({ _id: user._id }, { $push: { knownDevices: { $each: [h], $slice: -20 } } });
        }
    } catch (e) { console.error("[security] device check failed:", e.message); }

    await log(req, "login", { user, meta: { method, newDevice, mfa: !!mfa } });
    // The "new login" email is sent after the response, so the login itself doesn't wait for the mail server
    if (newDevice) await afterResponse("new login email", () => notify(req, user, "new login to your account", [`How: ${METHOD_LABEL[method] || method}`]));
    return ls;
}
// Store the session NOW. Use right before answering a login: express-session's own save at the end sends the
// response headers before its write finishes, so a browser following the redirect could read the session as
// req.login left it (no authAt / lsid) and be logged out again by the "password changed" check.
// Saving here leaves nothing for that late save (it skips an unchanged session), so it costs no extra write.
const saveSession = (req) => new Promise((resolve, reject) => req.session.save((err) => err ? reject(err) : resolve()));
const METHOD_LABEL = { password: "password", "2fa": "password + 2-step code", passkey: "passkey", google: "Google", github: "GitHub", signup: "new account", legacy: "earlier login" };

// Runs on every request of a logged-in user (after passport). Ends logins that were revoked, unused for
// too long, or simply too old.
function checkSession({ setFlash, wantsJson }) {
    return async (req, res, next) => {
        if (!req.user) return next();
        const s = req.session;
        const end = (msg) => req.logout(() => {
            setFlash(req, "error", msg);
            if (wantsJson(req)) return res.status(401).json({ ok: false, message: msg, login: "/login" });
            res.redirect("/login");
        });
        try {
            const now = Date.now(), lim = limitsFor(req.user);
            if (!s.lsid) {
                // Logged in before this feature: give it a row so it shows up (and can be ended)
                const at = s.authAt || now;
                if (now - at > lim.absolute) return end("Your login has expired. Please log in again.");
                const ls = await LoginSession.create({ user: req.user._id, method: "legacy", device: deviceOf(req.get("user-agent")), ip: maskIp(req.ip), createdAt: at, lastSeenAt: now, expiresAt: new Date(at + lim.absolute) });
                s.lsid = String(ls._id);
                req.loginSession = ls;
                return next();
            }
            const ls = await LoginSession.findById(s.lsid).lean();
            if (!ls || ls.revokedAt || String(ls.user) !== String(req.user._id)) return end("You were logged out on this device. Please log in again.");
            const last = new Date(ls.lastSeenAt).getTime(), created = new Date(ls.createdAt).getTime();
            if (now - created > lim.absolute) { revoke(ls._id); return end("Your login has expired. Please log in again."); }
            if (now - last > lim.idle) { revoke(ls._id); return end("You were logged out because you weren't active for a while. Please log in again."); }
            if (now - last > TOUCH_MS) LoginSession.updateOne({ _id: ls._id }, { $set: { lastSeenAt: new Date(now), ip: maskIp(req.ip) } }).catch(() => { });
            req.loginSession = ls;
            next();
        } catch (e) { next(e); }
    };
}

const revoke = (id) => LoginSession.updateOne({ _id: id, revokedAt: null }, { $set: { revokedAt: new Date() } }).catch(() => { });
const endCurrent = (req) => req.session && req.session.lsid ? revoke(req.session.lsid) : Promise.resolve();
// End every other login of this user (password change, "log out other devices", account taken back)
const revokeOthers = (userId, keepId) => LoginSession.updateMany(
    { user: userId, revokedAt: null, ...(keepId ? { _id: { $ne: keepId } } : {}) }, { $set: { revokedAt: new Date() } });

async function listSessions(user) {
    const lim = limitsFor(user), now = Date.now();
    const rows = await LoginSession.find({ user: user._id, revokedAt: null, expiresAt: { $gt: new Date() } }).sort({ lastSeenAt: -1 }).limit(30).lean();
    return rows.filter(r => now - new Date(r.lastSeenAt).getTime() <= lim.idle);
}

// ---------- step-up ----------
const recentAuth = (req, ms = REAUTH_MS) => !!(req.session && req.session.authAt && Date.now() - req.session.authAt < ms);

// For actions that could lock the owner out or give someone lasting access (add a passkey, connect Google...).
// An old or stolen session must log in again first.
// back: the page to open after that login (normally the page asked for, or the profile).
function requireRecentAuth({ setFlash, wantsJson, back: page = "" }) {
    return (req, res, next) => {
        if (recentAuth(req)) return next();
        const msg = "For your safety, please log in again to do that.";
        if (wantsJson(req)) return res.status(403).json({ ok: false, message: msg, reauth: true });
        const back = page || (req.method === "GET" ? req.originalUrl : "/profile");
        req.logout(() => {
            req.session.returnTo = back;
            setFlash(req, "error", msg);
            res.redirect("/login");
        });
    };
}

const recentEvents = (userId, limit = 15) => SecurityEvent.find({ user: userId }).sort({ lastAt: -1, at: -1 }).limit(limit).lean();

module.exports = {
    log, notify, startSession, saveSession, checkSession, endCurrent, revoke, revokeOthers, listSessions,
    recentAuth, requireRecentAuth, recentEvents, maskIp, deviceOf, deviceId, browserHash, limitsFor, LIMITS, REAUTH_MS, DEVICE_COOKIE, METHOD_LABEL
};
