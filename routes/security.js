// "Where you're logged in" (end one session, or all the others) and the admin's security log.
const express = require("express");
const mongoose = require("mongoose");
const security = require("../services/security.js");
const LoginSession = require("../Models/loginSession.js");
const SecurityEvent = require("../Models/securityEvent.js");

const TYPES = ["login", "login_failed", "login_locked", "account_locked", "login_suspended", "2fa_failed", "2fa_backup_used",
    "2fa_enabled", "2fa_disabled", "2fa_disable_failed", "passkey_added", "passkey_removed", "passkey_failed", "passkey_add_failed",
    "password_changed", "password_reset", "reset_requested", "recovery_codes_made", "recovery_code_used", "recovery_code_failed",
    "oauth_connected", "oauth_removed", "oauth_failed", "session_ended", "sessions_ended", "logout", "admin_action",
    "account_deleted", "account_delete_failed", "payout_details", "payout_started", "payout_sent", "payout_returned"];

module.exports = function ({ User, wrapAsync, Expresserror, isLoggedIn, requireAdmin, requirePermission, setFlash }) {
    const router = express.Router();

    // End one of my sessions (only my own; another user's id just isn't found)
    router.post("/account/sessions/:sid/end", isLoggedIn, wrapAsync(async (req, res, next) => {
        if (!mongoose.isValidObjectId(req.params.sid)) throw new Expresserror("Not found", 404);
        const r = await LoginSession.updateOne({ _id: req.params.sid, user: req.user._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
        if (r.modifiedCount) security.log(req, "session_ended", { user: req.user });
        if (String(req.params.sid) === String(req.session.lsid)) {
            return req.logout((err) => { if (err) return next(err); setFlash(req, "success", "You've been logged out"); res.redirect("/login"); });
        }
        setFlash(req, r.modifiedCount ? "success" : "error", r.modifiedCount ? "That device has been logged out." : "That session wasn't found.");
        res.redirect("/profile#sessions");
    }));

    // "Log out of all other devices"
    router.post("/account/sessions/end-others", isLoggedIn, wrapAsync(async (req, res) => {
        const r = await security.revokeOthers(req.user._id, req.session.lsid);
        security.log(req, "sessions_ended", { user: req.user, meta: { count: r.modifiedCount } });
        setFlash(req, "success", r.modifiedCount ? `Logged out of ${r.modifiedCount} other device${r.modifiedCount === 1 ? "" : "s"}.` : "You aren't logged in anywhere else.");
        res.redirect("/profile#sessions");
    }));

    // Admin: recent security events (failed logins, lockouts, changes)
    router.get("/admin/security", isLoggedIn, requireAdmin, requirePermission("security.view"), wrapAsync(async (req, res) => {
        const type = TYPES.includes(req.query.type) ? req.query.type : "";
        const failed = req.query.failed === "1";
        const q = { ...(type ? { type } : {}), ...(failed ? { ok: false } : {}) };
        const since = new Date(Date.now() - 24 * 3600 * 1000);
        const sum = (match) => SecurityEvent.aggregate([{ $match: match }, { $group: { _id: null, n: { $sum: { $ifNull: ["$count", 1] } } } }]).then(r => (r[0] && r[0].n) || 0);
        const [events, failed24, locked24] = await Promise.all([
            SecurityEvent.find(q).sort({ lastAt: -1, at: -1 }).limit(200).populate("user", "username").lean(),
            sum({ ok: false, $or: [{ lastAt: { $gt: since } }, { at: { $gt: since } }] }),         // counts every try, also the merged repeats
            sum({ type: "account_locked", $or: [{ lastAt: { $gt: since } }, { at: { $gt: since } }] })
        ]);
        res.render("admin/security.ejs", { pageTitle: "Security log", events, TYPES, type, failed, failed24, locked24 });
    }));

    return router;
};
