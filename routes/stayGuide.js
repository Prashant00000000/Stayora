// "Address and check-in": the host's page for one listing. Who sees what, and when: services/stayGuide.js
const express = require("express");
const mongoose = require("mongoose");
const V = require("../utils/validators.js");
const stayGuide = require("../services/stayGuide.js");

module.exports = function ({ Listing, wrapAsync, Expresserror, isLoggedIn, setFlash, makeLimiter }) {
    const router = express.Router();
    const limiter = makeLimiter(30, 10 * 60 * 1000);
    const FIELDS = ["address", "map", "code", "way", "phone", "wifiName", "wifiPassword"];

    // The owner only. An admin has no business with a door code, so an admin doesn't get in either.
    const ownListing = wrapAsync(async (req, res, next) => {
        const l = mongoose.isValidObjectId(req.params.id) ? await Listing.findById(req.params.id).select("owner title location country demo houseRules rulesNote").lean() : null;
        if (!l) throw new Expresserror("Listing Not Found", 404);
        if (!l.owner || String(l.owner) !== String(req.user._id)) throw new Expresserror("You don't have permission to do that", 403);
        req.listing = l;
        res.set("Cache-Control", "no-store");
        next();
    });
    const page = async (req, res, form, error = "") => {
        const saved = await stayGuide.read(req.listing._id);
        res.status(error ? 400 : 200).render("host/check-in.ejs", { pageTitle: "Address and check-in", l: req.listing, form: form || saved || {}, saved: saved && await stayGuide.preview(saved, req.listing), error, days: stayGuide.ENTRY_HOURS / 24 });
    };

    router.get("/host/listings/:id/check-in", isLoggedIn, ownListing, wrapAsync((req, res) => page(req, res, null)));

    router.post("/host/listings/:id/check-in", isLoggedIn, limiter, ownListing, wrapAsync(async (req, res) => {
        const body = req.body || {};
        const { error, value } = V.stayGuide.validate(body, { abortEarly: true, stripUnknown: true });
        // What the host typed stays in the form, so nothing has to be written twice
        if (error) return page(req, res, Object.fromEntries(FIELDS.map(k => [k, typeof body[k] === "string" ? body[k].slice(0, 2000) : ""])), error.details[0].message + ".");
        const { told } = await stayGuide.save(req.listing, value);
        setFlash(req, "success", "Saved." + (told ? ` We told ${told === 1 ? "1 guest" : told + " guests"} with a booking.` : ""));
        res.redirect(stayGuide.editUrl(req.listing._id));
    }));

    router.post("/host/listings/:id/check-in/remove", isLoggedIn, limiter, ownListing, wrapAsync(async (req, res) => {
        await stayGuide.remove(req.listing._id);
        setFlash(req, "success", "The address and check-in details are removed.");
        res.redirect(stayGuide.editUrl(req.listing._id));
    }));

    return router;
};
