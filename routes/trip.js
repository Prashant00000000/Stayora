// Several stays in one trip (map page): dates one after the other, is each stay free, and what does it all cost?
// Read-only. Nothing is held or booked here: every stay is booked on its own page, by the usual rules.
const express = require("express");
const mongoose = require("mongoose");
const pricing = require("../utils/pricing.js");
const svc = require("../services/bookingService.js");
const { coverOf, sized } = require("../utils/photos.js");

const MAX_STOPS = 6;

// "id*3,id*2" -> [{ id, nights }] or null
function parseStops(v) {
    if (typeof v !== "string" || !v || v.length > 300) return null;
    const out = v.split(",").map(s => { const [id, n, more] = s.split("*"); return { id, nights: Number(n), more }; });
    const ok = s => /^[0-9a-f]{24}$/.test(s.id) && Number.isInteger(s.nights) && s.nights >= 1 && s.nights <= pricing.RULES.MAX_NIGHTS && s.more === undefined;
    return out.length <= MAX_STOPS && out.every(ok) ? out.map(({ id, nights }) => ({ id, nights })) : null;
}

module.exports = function ({ Listing, wrapAsync, makeLimiter, VISIBLE }) {
    const router = express.Router();

    router.get("/api/trip", makeLimiter(120, 60 * 1000), wrapAsync(async (req, res) => {
        res.set("Cache-Control", "no-store");
        const stops = parseStops(req.query.stops), from = pricing.parseISODate(req.query.from);
        if (!stops || !from) return res.json({ ok: false, message: "Choose a start date and at least one stay." });
        const guests = Math.min(20, Math.max(1, parseInt(String(req.query.guests), 10) || 1));
        const rows = await Listing.find({ _id: { $in: stops.map(s => new mongoose.Types.ObjectId(s.id)) }, ...VISIBLE })
            .select("title location price weekendPrice weeklyDiscount minNights guests owner lat lng images image").lean();
        const byId = new Map(rows.map(l => [String(l._id), l]));

        let day = from;
        const plan = [];
        for (const s of stops) {
            const l = byId.get(s.id);
            if (!l) continue;     // deleted or hidden since: leave it out
            const checkIn = pricing.toISO(day);
            day = pricing.addDays(day, s.nights);
            plan.push({ l, nights: s.nights, checkIn, checkOut: pricing.toISO(day) });
        }
        const out = await Promise.all(plan.map(async ({ l, nights, checkIn, checkOut }) => {
            const stay = pricing.validateStay(checkIn, checkOut), min = Number(l.minNights) || 1, max = l.guests || 2;
            const problem = stay.error ? stay.error
                : !l.owner ? "This stay can't be booked."
                : guests > max ? `This place hosts up to ${max} guests.`
                : nights < min ? `This place needs a stay of at least ${min} nights.`
                : !(await svc.nightsFree(l._id, pricing.enumerateNights(stay.checkIn, nights))) ? "Booked on these dates." : "";
            const place = Number.isFinite(l.lat) && Number.isFinite(l.lng) ? { lat: l.lat, lng: l.lng } : {};
            return { id: String(l._id), t: l.title, loc: l.location, ...place, img: sized(coverOf(l), 400), nights, checkIn, checkOut, problem, total: problem ? 0 : pricing.quoteFor(l, stay).total };
        }));
        res.json({ ok: true, stops: out, total: out.reduce((a, s) => a + s.total, 0), nights: out.reduce((a, s) => a + s.nights, 0), allFree: out.length > 0 && out.every(s => !s.problem), end: pricing.toISO(day) });
    }));
    return router;
};
module.exports.parseStops = parseStops;
module.exports.MAX_STOPS = MAX_STOPS;
