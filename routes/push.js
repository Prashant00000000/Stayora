// Turning notifications on and off for this browser (the card on /notifications and on the profile, public/js/push.js).
// The address of a browser is as good as a key to it, so it only travels in request bodies, never in a URL.
const express = require("express");
const push = require("../services/push.js");
const security = require("../services/security.js");

module.exports = function ({ isLoggedIn, wrapAsync, makeLimiter }) {
    const router = express.Router();
    const json = express.json({ limit: "5kb" }), limiter = makeLimiter(40, 10 * 60 * 1000), testLimiter = makeLimiter(6, 10 * 60 * 1000);
    const endpointOf = (req) => (req.body && typeof req.body.endpoint === "string" ? req.body.endpoint : "");

    router.get("/push/key", isLoggedIn, wrapAsync(async (req, res) => {
        res.set("Cache-Control", "no-store").json({ ok: true, key: await push.publicKey() });
    }));
    router.post("/push/state", isLoggedIn, limiter, json, wrapAsync(async (req, res) => {
        res.json({ ok: true, on: await push.isOn(req.user._id, req.session.lsid, endpointOf(req)) });
    }));
    router.post("/push/subscribe", isLoggedIn, limiter, json, wrapAsync(async (req, res) => {
        const ok = await push.add({ user: req.user._id, session: req.session.lsid, browser: security.browserHash(req, res), device: security.deviceOf(req.get("user-agent")), sub: req.body });
        if (!ok) return res.status(400).json({ ok: false, message: "This browser's notification service isn't supported." });
        res.json({ ok: true, on: true });
    }));
    router.post("/push/unsubscribe", isLoggedIn, limiter, json, wrapAsync(async (req, res) => {
        await push.remove(req.user._id, endpointOf(req));
        res.json({ ok: true, on: false });
    }));
    router.post("/push/test", isLoggedIn, testLimiter, json, wrapAsync(async (req, res) => {
        const n = await push.send(req.user._id, { title: "Notifications are on", body: "This is how Stayora will tell you about bookings, messages and refunds.", link: "/notifications", tag: "test" }, { only: endpointOf(req), soon: true });
        res.status(n ? 200 : 502).json(n ? { ok: true } : { ok: false, message: "The test didn't go through. Turn notifications off and on again." });
    }));

    return router;
};
