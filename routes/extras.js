// Chhote features: report (flag) karna, saved searches, price alerts, admin warning dekh lena,
// map search ka data, bhasha (English / Hindi) aur cron (reminders / alerts).
const express = require("express");
const mongoose = require("mongoose");
const Joi = require("joi");
const Report = require("../Models/report.js");
const Review = require("../Models/reviews.js");
const SavedSearch = require("../Models/savedSearch.js");
const { datesOf, freeFilter } = require("../services/availability.js");
const { climateAt } = require("../services/climate.js");
const search = require("../utils/search.js");
const alerts = require("../services/alerts.js");
const bookingService = require("../services/bookingService.js");
const { safeEqual } = require("../utils/crypto.js");
const { coverOf, sized } = require("../utils/photos.js");

const MAX_SAVED = 20;
const reportSchema = Joi.object({
    kind: Joi.string().valid("listing", "review").required(),
    target: Joi.string().hex().length(24).required(),
    reason: Joi.string().valid(...Object.keys(Report.REASONS)).required().messages({ "any.only": "Choose a reason", "any.required": "Choose a reason" }),
    details: Joi.string().trim().allow("").max(500).default("")
});

module.exports = function ({ Listing, User, wrapAsync, Expresserror, isLoggedIn, setFlash, safePath, makeLimiter, VISIBLE }) {
    const router = express.Router();
    const reportLimiter = makeLimiter(10, 60 * 60 * 1000);
    const mapLimiter = makeLimiter(120, 60 * 1000);
    const json = (req) => req.get("x-requested-with") === "fetch";
    const back = (req, fallback) => safePath(typeof req.body.next === "string" ? req.body.next : fallback);

    // ---------- Report a listing / review ----------
    router.post("/report", isLoggedIn, reportLimiter, wrapAsync(async (req, res) => {
        const { error, value } = reportSchema.validate(req.body, { stripUnknown: true });
        const reply = (ok, msg, status = 200) => json(req) ? res.status(status).json({ ok, message: msg }) : (setFlash(req, ok ? "success" : "error", msg), res.redirect(back(req, "/listings")));
        if (error) return reply(false, error.details[0].message, 400);

        let owner, listingId, excerpt;
        if (value.kind === "listing") {
            const l = await Listing.findById(value.target).select("owner title").lean();
            if (!l) return reply(false, "That listing no longer exists.", 404);
            owner = l.owner; listingId = l._id; excerpt = l.title;
        } else {
            const r = await Review.findById(value.target).select("author listing comment").lean();
            if (!r) return reply(false, "That review no longer exists.", 404);
            owner = r.author; listingId = r.listing; excerpt = String(r.comment || "").slice(0, 200);
        }
        if (owner && String(owner) === String(req.user._id)) return reply(false, `You can't report your own ${value.kind}.`, 400);
        try {
            await Report.create({ kind: value.kind, target: value.target, listing: listingId, targetOwner: owner, reporter: req.user._id, reason: value.reason, details: value.details, excerpt });
        } catch (e) {
            if (e.code === 11000) return reply(true, "You already reported this. Our team will look at it.");
            throw e;
        }
        reply(true, "Thanks for telling us. Our team will review it.");
    }));

    // ---------- Admin warning: "I understand" ----------
    router.post("/account/warnings/seen", isLoggedIn, wrapAsync(async (req, res) => {
        await User.updateOne({ _id: req.user._id }, { $set: { warningSeenAt: new Date() } });
        res.redirect(back(req, "/listings"));
    }));

    // ---------- Price alerts on / off ----------
    router.post("/account/alerts", isLoggedIn, wrapAsync(async (req, res) => {
        const on = req.body.priceAlerts === "1";
        await User.updateOne({ _id: req.user._id }, { $set: { priceAlerts: on } });
        setFlash(req, "success", on ? "Price alerts are on." : "Price alerts are off.");
        res.redirect("/profile#alerts");
    }));

    // ---------- Saved searches ----------
    router.get("/saved-searches", isLoggedIn, wrapAsync(async (req, res) => {
        const rows = await SavedSearch.find({ user: req.user._id }).sort({ createdAt: -1 }).lean();
        rows.forEach(r => { r.link = "/listings?" + search.toQueryString(alerts.fromParams(r.params)); });
        res.render("listings/saved.ejs", { pageTitle: "Saved searches", rows, max: MAX_SAVED });
    }));

    router.post("/saved-searches", isLoggedIn, wrapAsync(async (req, res) => {
        const s = search.parseSearch(req.body);
        // The dates of a search are not saved (they pass), but the way back to the results keeps them
        const dates = datesOf(req.body);
        const link = "/listings?" + [search.toQueryString(s), dates && !dates.error ? `checkIn=${dates.checkIn}&checkOut=${dates.checkOut}` : ""].filter(Boolean).join("&");
        const count = await SavedSearch.countDocuments({ user: req.user._id });
        if (count >= MAX_SAVED) { setFlash(req, "error", `You can save up to ${MAX_SAVED} searches. Delete one first.`); return res.redirect("/saved-searches"); }
        const params = { q: s.q, category: s.category, min: s.min, max: s.max, guests: s.guests };
        if (s.bbox) params.bbox = s.bbox;
        if (s.amenities.length) params.amenities = s.amenities;
        const dup = await SavedSearch.exists({ user: req.user._id, "params.q": s.q, "params.category": s.category, "params.min": s.min, "params.max": s.max, "params.guests": s.guests, "params.amenities": s.amenities.length ? s.amenities : { $exists: false }, ...(s.bbox ? { "params.bbox.s": s.bbox.s, "params.bbox.w": s.bbox.w } : { "params.bbox.s": { $exists: false } }) });
        if (dup) { setFlash(req, "success", "This search is already saved."); return res.redirect(link); }
        await SavedSearch.create({ user: req.user._id, name: search.describe(s), params, lastCheckedAt: new Date() });
        setFlash(req, "success", "Search saved. We'll email you when new places match.");
        res.redirect(link);
    }));

    async function ownSearch(req) {
        if (!mongoose.isValidObjectId(req.params.id)) throw new Expresserror("Saved search not found", 404);
        const ss = await SavedSearch.findOne({ _id: req.params.id, user: req.user._id });
        if (!ss) throw new Expresserror("Saved search not found", 404);
        return ss;
    }
    router.post("/saved-searches/:id/delete", isLoggedIn, wrapAsync(async (req, res) => {
        const ss = await ownSearch(req);
        await ss.deleteOne();
        setFlash(req, "success", "Saved search deleted.");
        res.redirect("/saved-searches");
    }));
    router.post("/saved-searches/:id/alerts", isLoggedIn, wrapAsync(async (req, res) => {
        const ss = await ownSearch(req);
        ss.alerts = !ss.alerts;
        if (ss.alerts) ss.lastCheckedAt = new Date();   // band rehne ke dauraan ki purani listings ka email nahi
        await ss.save();
        setFlash(req, "success", ss.alerts ? "Email alerts are on for this search." : "Email alerts are off for this search.");
        res.redirect("/saved-searches");
    }));

    // ---------- Map search: dikhne wale hisse ki listings (sirf pins ke liye zaroori fields) ----------
    router.get("/api/map", mapLimiter, wrapAsync(async (req, res) => {
        const s = search.parseSearch(req.query);
        res.set("Cache-Control", "no-store");
        if (!s.bbox) return res.json({ ok: false, message: "Move the map to search." });
        const dates = datesOf(req.query);
        const free = dates && !dates.error ? await freeFilter(dates) : {};
        const rows = await Listing.find({ ...search.toFilter(s), ...free, ...VISIBLE, lat: { ...(search.toFilter(s).lat || {}), $type: "number" } })
            .select("title price lat lng location images image").limit(300).lean();
        const img = (l) => sized(coverOf(l), 400);
        res.json({ ok: true, items: rows.map(l => ({ id: String(l._id), t: l.title, p: l.price, lat: l.lat, lng: l.lng, loc: l.location, img: img(l), w: climateAt(l.lat, l.lng) })), capped: rows.length === 300 });
    }));

    // ---------- Language ----------
    router.post("/lang", (req, res) => {
        const lang = req.body.lang === "hi" ? "hi" : "en";
        res.cookie("lang", lang, { maxAge: 365 * 86400000, sameSite: "lax", httpOnly: false, secure: process.env.NODE_ENV === "production" });
        res.redirect(back(req, "/"));
    });

    // ---------- Cron (Vercel cron ya koi bhi scheduler): reminders + alerts ----------
    // Authorization: Bearer <CRON_SECRET>. Secret set na ho to band.
    router.get("/internal/cron", wrapAsync(async (req, res) => {
        const secret = process.env.CRON_SECRET;
        const got = String(req.get("authorization") || "").replace(/^Bearer\s+/i, "");
        if (!secret || !got || !safeEqual(got, secret)) throw new Expresserror("Not found", 404);
        await bookingService.sweepExpired();
        const out = await alerts.runAll();
        // Refunds stuck with the bank too long, and support requests past their response target
        const lateRefunds = await require("../services/refunds.js").sweepLate().catch(e => { console.error("[cron refunds]", e.message); return 0; });
        const escalated = await require("../services/supportSla.js").sweep().catch(e => { console.error("[cron support]", e.message); return 0; });
        // Payments and refunds whose final state we never heard about: ask Razorpay (read-only) and settle them.
        // Runs under a database lease, so two schedulers calling at once don't both do it.
        const monitor = require("../utils/monitor.js");
        const recon = await require("../services/reconcile.js").run().catch(e => { monitor.capture(e, { req, area: "reconcile" }); return { error: true }; });
        const jobsRun = await require("../services/jobs.js").runDue({ limit: 50 }).catch(e => { monitor.capture(e, { req, area: "job" }); return { error: true }; });
        require("../utils/jobLock.js").markRun("cron").catch(() => { });
        res.json({ ok: true, lateRefunds, escalated, recon, jobs: jobsRun, ...(out || { skipped: true }) });
    }));

    return router;
};
