// Calendar sync with other booking sites: the host's page for one listing, and the public .ics link. The work: services/calendarSync.js
const express = require("express");
const mongoose = require("mongoose");
const sync = require("../services/calendarSync.js");

module.exports = function ({ Listing, wrapAsync, Expresserror, isLoggedIn, setFlash, makeLimiter }) {
    const router = express.Router();
    const limiter = makeLimiter(20, 10 * 60 * 1000);          // each of these may open another website
    const feedLimiter = makeLimiter(600, 10 * 60 * 1000);     // one server of a booking site reads many calendars
    const baseUrl = (req) => (process.env.BASE_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "");

    const ownListing = wrapAsync(async (req, res, next) => {
        const l = mongoose.isValidObjectId(req.params.id) ? await Listing.findById(req.params.id).select("owner title demo").lean() : null;
        if (!l) throw new Expresserror("Listing Not Found", 404);
        if (!l.owner || String(l.owner) !== String(req.user._id)) throw new Expresserror("You don't have permission to do that", 403);
        req.listing = l;
        res.set("Cache-Control", "no-store");
        next();
    });
    const page = async (req, res, typed = "", error = "") => res.status(error ? 400 : 200).render("host/calendar-sync.ejs", { pageTitle: "Calendar sync", l: req.listing, s: await sync.view(req.listing._id, baseUrl(req)), typed, error });
    const back = (req, res, kind, text) => { setFlash(req, kind, text); res.redirect(sync.pageUrl(req.listing._id)); };
    const nights = (n) => n === 1 ? "1 night is taken there." : `${n} nights are taken there.`;
    const at = "/host/listings/:id/calendar-sync";

    router.get(at, isLoggedIn, ownListing, wrapAsync((req, res) => page(req, res)));

    router.post(at, isLoggedIn, limiter, ownListing, wrapAsync(async (req, res) => {
        const url = req.body && typeof req.body.url === "string" ? req.body.url.slice(0, 2000) : "";
        const r = await sync.add(req.listing, url, req.get("host"));
        if (r.error) return page(req, res, url, r.error + ".");
        back(req, res, "success", `${r.name} is connected. ${nights(r.nights)}`);
    }));

    router.post(at + "/now", isLoggedIn, limiter, ownListing, wrapAsync(async (req, res) => {
        const bad = await sync.syncNow(req.listing._id);
        back(req, res, bad ? "error" : "success", bad ? "Not every calendar could be read. The nights we already know about stay closed." : "Your calendars are up to date.");
    }));

    router.post(at + "/remove", isLoggedIn, limiter, ownListing, wrapAsync(async (req, res) => {
        const link = req.body && req.body.link;
        if (typeof link === "string" && mongoose.isValidObjectId(link)) await sync.removeLink(req.listing._id, link);
        back(req, res, "success", "The calendar is removed. Its nights are open again.");
    }));

    router.post(at + "/renew", isLoggedIn, limiter, ownListing, wrapAsync(async (req, res) => {
        await sync.renew(req.listing._id);
        back(req, res, "success", "You have a new link. The old one no longer works.");
    }));

    // Read by the other sites. No login: whoever has the link sees which nights are taken, and nothing else
    router.get("/calendar/:file", feedLimiter, wrapAsync(async (req, res) => {
        const text = await sync.feed(String(req.params.file));
        if (!text) throw new Expresserror("Not found", 404);
        res.set({ "Cache-Control": "no-store", "X-Robots-Tag": "noindex", "Content-Disposition": 'inline; filename="stayora.ics"' }).type("text/calendar; charset=utf-8").send(text);
    }));

    return router;
};
