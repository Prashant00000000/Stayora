// Monitoring: errors and important events, with a request id, and nothing secret in them.
//
//   capture(err, { req, area, level, meta })   a server error (500s, failed webhooks, failed refunds...)
//   event(area, message, { level, meta, req })   something worth recording (a reconciliation fix, a failed payment)
//   alert(key, subject, text, { area, meta })   tell the team now: email (OPS_ALERT_EMAIL or SUPPORT_NOTIFY_EMAIL)
//                                               and the admins' bell. At most 5 separate alerts per key in 10 minutes.
//
// Where it goes:
//   * the log (one JSON line, so Vercel's log search can filter by requestId / area)
//   * OpsEvent in MongoDB (Admin > Operations), for warnings and worse, and for "reconcile" info
//   * Sentry, only when SENTRY_DSN is set (npm package @sentry/node). Without it nothing leaves the server.
//
// Before anything is written, scrub() removes passwords, card numbers, CVV, OTPs, UPI PINs, tokens, signatures,
// cookies, session ids and secrets, and shortens emails and phone numbers.
// Monitoring must never break the request it is watching: every function here swallows its own errors.
const crypto = require("crypto");

const SECRET_KEY = /pass(word)?|secret|token|otp|cvv|cvc|card_?number|^number$|^pin$|upi_?pin|signature|authorization|cookie|totp|recovery|session|sid|api_?key|private|dsn|^code$|^key$|razorpay_signature/i;
const CARD = /\b(?:\d[ -]?){13,19}\b/g;
const EMAIL = /([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;
const PHONE = /(\+?\d{2,3}[ -]?)?\b\d{6}(\d{4})\b/g;
const BEARER = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi;
const RZP_SECRETISH = /\b(rzp_(live|test)_)[A-Za-z0-9]+/g;

function scrubString(s) {
    return String(s)
        .replace(BEARER, "$1 [redacted]")
        .replace(RZP_SECRETISH, "$1[redacted]")
        .replace(CARD, "[card redacted]")
        .replace(EMAIL, "$1***@$2")
        .replace(PHONE, "******$2")
        .slice(0, 1000);
}

// Copy of `v` with secrets removed. Depth- and size-limited, so a huge or circular object can't hurt.
function scrub(v, depth = 0, seen = new WeakSet()) {
    if (v === null || v === undefined) return v;
    if (typeof v === "string") return scrubString(v);
    if (typeof v === "number" || typeof v === "boolean") return v;
    if (v instanceof Date) return v.toISOString();
    if (typeof v !== "object" || depth > 4) return undefined;
    if (seen.has(v)) return "[circular]";
    seen.add(v);
    if (typeof v.toHexString === "function") return v.toHexString();   // ObjectId
    if (Array.isArray(v)) return v.slice(0, 20).map(x => scrub(x, depth + 1, seen));
    const out = {};
    for (const [k, val] of Object.entries(v).slice(0, 40)) {
        out[k] = SECRET_KEY.test(k) ? "[redacted]" : scrub(val, depth + 1, seen);
    }
    return out;
}

// ---------- request id ----------
// Kept from the caller only if it looks safe (Vercel sends x-vercel-id); otherwise a fresh one.
// Sent back as X-Request-Id, so a user reporting an error can quote it and we can find the log line.
function requestId() {
    return (req, res, next) => {
        const given = String(req.get("x-request-id") || req.get("x-vercel-id") || "");
        req.id = /^[A-Za-z0-9:._-]{8,64}$/.test(given) ? given : crypto.randomUUID();
        res.setHeader("X-Request-Id", req.id);
        next();
    };
}

// ---------- Sentry (optional) ----------
let sentry = null;
function initSentry() {
    if (sentry !== null) return sentry;
    sentry = false;
    if (!process.env.SENTRY_DSN || process.env.NODE_ENV === "test") return sentry;
    try {
        const S = require("@sentry/node");
        S.init({
            dsn: process.env.SENTRY_DSN,
            environment: process.env.VERCEL_ENV || process.env.NODE_ENV || "development",
            release: process.env.VERCEL_GIT_COMMIT_SHA || undefined,
            sendDefaultPii: false,          // no IPs, cookies or user details
            tracesSampleRate: 0,            // errors only (performance tracing costs quota)
            beforeSend(event) {
                if (event.request) {
                    delete event.request.cookies;
                    delete event.request.data;
                    if (event.request.headers) event.request.headers = scrub(Object.fromEntries(Object.entries(event.request.headers).filter(([k]) => !/cookie|authorization|signature/i.test(k))));
                    if (event.request.query_string) event.request.query_string = scrubString(event.request.query_string);
                }
                if (event.extra) event.extra = scrub(event.extra);
                if (event.message) event.message = scrubString(event.message);
                (event.exception && event.exception.values || []).forEach(x => { if (x.value) x.value = scrubString(x.value); });
                return event;
            }
        });
        sentry = S;
        console.log("[monitor] Sentry error reporting is on.");
    } catch (e) {
        console.error("[monitor] SENTRY_DSN is set but @sentry/node could not load:", e.message);
    }
    return sentry;
}
const sentryOn = () => !!initSentry();

// ---------- writing ----------
const lazy = (p) => { let m; return () => (m = m || require(p)); };
const OpsEvent = lazy("../Models/opsEvent.js");
const dbReady = () => { try { return require("mongoose").connection.readyState === 1; } catch (e) { return false; } };
const LEVEL_RANK = { info: 0, warning: 1, error: 2, critical: 3 };

function contextOf(req) {
    if (!req) return {};
    return { requestId: req.id, method: req.method, path: String(req.originalUrl || req.url || "").split("?")[0].slice(0, 200), user: req.user && req.user._id ? String(req.user._id) : undefined };
}

async function save(level, area, message, meta, req) {
    const ctx = contextOf(req);
    const line = { t: new Date().toISOString(), level, area, msg: scrubString(message).slice(0, 300), ...ctx, ...(meta ? { meta: scrub(meta) } : {}) };
    try { (LEVEL_RANK[level] >= 2 ? console.error : console.log)("[ops] " + JSON.stringify(line)); } catch (e) { /* ignore */ }
    const keep = LEVEL_RANK[level] >= 1 || area === "reconcile";
    if (!keep || !dbReady()) return;
    try {
        // A flood of the same kind of error must not fill the database: at most 200 rows per area per 10 minutes
        const { gate } = require("../services/adminAlerts.js");
        const g = await gate("ops:" + area);
        if (g.count > 200) return;
        await OpsEvent().create({ level, area: OpsEvent().AREAS.includes(area) ? area : "other", message: line.msg, requestId: ctx.requestId, meta: { ...(line.meta || {}), ...(ctx.path ? { path: ctx.path, method: ctx.method } : {}), ...(ctx.user ? { user: ctx.user } : {}) } });
    } catch (e) { /* monitoring never breaks the app */ }
}

/** @param {any} err @param {{ req?: any, area?: string, level?: string, meta?: any }} [opts] */
function capture(err, { req, area = "http", level = "error", meta } = {}) {
    const message = (err && (err.message || String(err))) || "Unknown error";
    const s = sentryOn() ? sentry : null;
    if (s) {
        try {
            s.withScope((scope) => {
                scope.setTag("area", area);
                if (req && req.id) scope.setTag("request_id", req.id);
                if (meta) scope.setExtras(scrub(meta));
                s.captureException(err instanceof Error ? err : new Error(message));
            });
        } catch (e) { /* ignore */ }
    }
    const stack = err && err.stack ? String(err.stack).split("\n").slice(0, 6).join(" | ") : undefined;
    return save(level, area, message, { ...(meta || {}), ...(stack ? { stack } : {}) }, req);
}

/** @param {string} area @param {string} message @param {{ level?: string, meta?: any, req?: any }} [opts] */
function event(area, message, { level = "info", meta, req } = {}) {
    return save(level, area, message, meta, req);
}

// Tell the team now. Never throws.
/** @param {string} key @param {string} subject @param {string} text @param {{ area?: string, meta?: any, link?: string }} [opts] */
async function alert(key, subject, text, { area = "other", meta, link = "/admin/operations" } = {}) {
    try {
        await save("critical", area, subject, meta);
        const { gate } = require("../services/adminAlerts.js");
        const g = await gate("alert:" + key);
        if (g.mode === "quiet") return g;
        const to = process.env.OPS_ALERT_EMAIL || process.env.SUPPORT_NOTIFY_EMAIL;
        const surge = g.mode === "surge" ? " (many alerts: pausing these for 10 minutes)" : "";
        if (to) {
            const { sendMail } = require("./mailer.js");
            await sendMail({ to, subject: `[Stayora alert] ${subject}${surge}`, text: `${scrubString(text)}\n\nOpen: ${(process.env.BASE_URL || "").replace(/\/$/, "")}${link}` }).catch(() => { });
        }
        // Bell for the admins who can act on it (finance for money, everyone with ops access otherwise)
        const User = require("../Models/user.js");
        const { notify } = require("../services/notify.js");
        const roles = require("./roles.js");
        const admins = await User.find({ role: "admin", disabled: { $ne: true } }).select("_id adminRole").limit(50).lean();
        const perm = area === "payment" || area === "refund" || area === "reconcile" || area === "webhook" ? "payments.view" : "ops.view";
        const stamp = Math.floor(Date.now() / (10 * 60 * 1000));
        await Promise.all(admins.filter(a => roles.can(a, perm)).map(a => notify(a._id, `alert:${key}:${stamp}`, { kind: "system", title: subject.slice(0, 120), body: scrubString(text).slice(0, 300), link })));
        return g;
    } catch (e) {
        try { console.error("[monitor] alert failed:", e.message); } catch (x) { /* ignore */ }
        return null;
    }
}

// Database connection drops (Atlas failover, network): log them so they show up in monitoring
const dbWatch = { done: false, closing: false };
function watchDatabase(mongoose) {
    if (dbWatch.done) return;
    dbWatch.done = true;
    // "disconnecting" only happens on our own close() (shutdown, tests): that one is not an incident
    mongoose.connection.on("disconnecting", () => { dbWatch.closing = true; });
    mongoose.connection.on("connected", () => { dbWatch.closing = false; });
    mongoose.connection.on("disconnected", () => { if (!dbWatch.closing) capture(new Error("MongoDB disconnected"), { area: "db", level: "critical" }); });
    mongoose.connection.on("reconnected", () => event("db", "MongoDB reconnected", { level: "warning" }));
    mongoose.connection.on("error", (e) => capture(e, { area: "db", level: "critical" }));
}

const status = () => ({ sentry: !!process.env.SENTRY_DSN, alertEmail: !!(process.env.OPS_ALERT_EMAIL || process.env.SUPPORT_NOTIFY_EMAIL), cronSecret: !!process.env.CRON_SECRET });

module.exports = { scrub, scrubString, requestId, capture, event, alert, watchDatabase, status, sentryOn };
