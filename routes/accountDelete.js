// Profile > "Delete account": a page that says what goes and what stays, then the deletion (services/accountDelete.js).
const express = require("express");
const authService = require("../services/auth.js");
const security = require("../services/security.js");
const accounts = require("../services/accountDelete.js");
const { sendMail, templates } = require("../utils/mailer.js");

const PASSKEY_MS = 10 * 60 * 1000;     // just logged in with a passkey: no password needed (same rule as changing it)

module.exports = function ({ wrapAsync, isLoggedIn, setFlash, authLimiter }) {
    const router = express.Router();
    // Reading the page is fine with any login. To delete, an old or stolen session must log in again first.
    const recent = security.requireRecentAuth({ setFlash, wantsJson: () => false, back: "/account/delete" });
    const needPassword = (req) => authService.hasPassword(req.user) && !(req.session.strongAuthAt && Date.now() - req.session.strongAuthAt < PASSKEY_MS);

    router.get("/account/delete", isLoggedIn, wrapAsync(async (req, res) => {
        const [blockers, has] = await Promise.all([accounts.blockers(req.user), accounts.summary(req.user)]);
        res.render("users/delete-account.ejs", { pageTitle: "Delete your account", blockers, has, needPassword: needPassword(req), loggedInLately: security.recentAuth(req) });
    }));

    // "Log in again" button on that page
    router.post("/account/delete/login", isLoggedIn, recent, (req, res) => res.redirect("/account/delete"));

    router.post("/account/delete", isLoggedIn, authLimiter, recent, wrapAsync(async (req, res, next) => {
        const no = (msg) => { setFlash(req, "error", msg); res.redirect("/account/delete"); };
        const body = req.body || {}, user = req.user;
        if (String(body.username || "").trim().replace(/^@/, "").toLowerCase() !== user.username) return no("Type your username exactly to confirm.");
        if (needPassword(req) && !(typeof body.password === "string" && body.password.length <= 128 && await authService.checkPassword(user._id, body.password))) {
            security.log(req, "account_delete_failed", { user, ok: false });
            return no("Your password is not correct.");
        }
        const r = await accounts.remove(user);
        if (!r.ok) return no(r.blockers.length ? r.blockers[0].text : "Your account couldn't be deleted. Please try again.");

        await security.log(req, "account_deleted", { user, meta: { by: "owner" } });
        await sendMail({ to: user.email, ...templates.accountDeleted(user) }).catch(e => console.error("[account delete mail]", e.message));
        req.logout((err) => {
            if (err) return next(err);
            setFlash(req, "success", "Your account has been deleted. Thank you for staying with us.");
            res.redirect("/");
        });
    }));

    return router;
};
