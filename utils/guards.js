// Authorization helpers (kaun kya kar sakta hai)
module.exports = function ({ setFlash, Expresserror }) {
    const needVerified = (process.env.REQUIRE_VERIFIED_EMAIL || "true") !== "false";

    // Email verify kiye bina booking/hosting nahi
    const requireVerified = (req, res, next) => {
        if (!needVerified || (req.user && req.user.emailVerified)) return next();
        setFlash(req, "error", "Please verify your email first. We sent a link when you signed up.");
        res.redirect("/profile#verify");
    };

    // Sirf admin
    const requireAdmin = (req, res, next) => {
        if (req.user && req.user.role === "admin") return next();
        next(new Expresserror("You don't have permission to do that", 403));
    };

    return { requireVerified, requireAdmin, needVerified };
};
