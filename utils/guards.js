// Authorization helpers (kaun kya kar sakta hai)
const Passkey = require("../Models/passkey.js");

module.exports = function ({ setFlash, Expresserror }) {
    const needVerified = (process.env.REQUIRE_VERIFIED_EMAIL || "true") !== "false";

    // Email verify kiye bina booking/hosting nahi
    const requireVerified = (req, res, next) => {
        if (!needVerified || (req.user && req.user.emailVerified)) return next();
        setFlash(req, "error", "Please verify your email first. We sent a link when you signed up.");
        res.redirect("/profile#verify");
    };

    // Admins must log in with a second factor (2-step code or a passkey). A stolen admin password alone
    // is not enough. ADMIN_MFA=off turns this off (emergencies only, never leave it off).
    const adminMfaOn = () => process.env.ADMIN_MFA !== "off";

    // Sirf admin (role is checked on the server for every /admin request, whatever the page shows)
    const requireAdmin = async (req, res, next) => {
        if (!(req.user && req.user.role === "admin")) return next(new Expresserror("You don't have permission to do that", 403));
        if (!adminMfaOn() || (req.session && req.session.mfa)) return next();
        try {
            const hasFactor = req.user.totpEnabled || await Passkey.exists({ user: req.user._id });
            if (!hasFactor) {
                setFlash(req, "error", "Admin pages need 2-step verification. Turn on 2-step verification or add a passkey first.");
                return res.redirect("/profile#twofa");
            }
            // Has a factor, but this login didn't use it: log in again with the code or the passkey
            req.logout(() => {
                if (req.method === "GET") req.session.returnTo = req.originalUrl;
                setFlash(req, "error", "Admin pages need a login with your 2-step code or a passkey. Please log in again.");
                res.redirect("/login");
            });
        } catch (e) { next(e); }
    };

    // Least privilege inside the admin area: requireAdmin first, then the admin's role must include this permission
    // (utils/roles.js). An unknown permission name is always denied.
    const roles = require("./roles.js");
    const requirePermission = (permission) => (req, res, next) => {
        if (roles.can(req.user, permission)) return next();
        try { require("../services/security.js").log(req, "admin_denied", { user: req.user, ok: false, meta: { reason: permission, path: req.path.slice(0, 120) } }); } catch (e) { /* logging must not block */ }
        next(new Expresserror("Your admin role doesn't include this. Ask a super admin if you need it.", 403));
    };

    return { requireVerified, requireAdmin, requirePermission, needVerified, adminMfaOn };
};
