// Host dashboard: meri listings, bookings, kamai, occupancy, dates block/unblock, guest check-in (booking code se).
const express = require("express");
const mongoose = require("mongoose");
const V = require("../utils/validators.js");
const pricing = require("../utils/pricing.js");
const svc = require("../services/bookingService.js");
const { sendCsv } = require("../utils/csv.js");

const { EARNING, HOST_SHARE, hostShare, byMonth } = require("../services/hostMoney.js");
const hostCalendar = require("../services/hostCalendar.js");
const payouts = require("../services/payouts.js");
const stayGuide = require("../services/stayGuide.js");
const calendarSync = require("../services/calendarSync.js");

module.exports = function ({ Listing, Review, Booking, BookingNight, wrapAsync, Expresserror, isLoggedIn, setFlash, safePath }) {
    const router = express.Router();
    const parse = (schema, src) => schema.validate(src, { abortEarly: true, stripUnknown: true });

    router.get("/host", isLoggedIn, wrapAsync(async (req, res) => {
        const uid = req.user._id;
        const today = pricing.todayIST();
        const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
        const monthEnd = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 1));
        const in30 = pricing.addDays(today, 30);

        const listings = await Listing.find({ owner: uid }).select("title location country price images image category approval rejectReason reviews demo").sort({ createdAt: -1 }).lean();
        const ids = listings.map(l => l._id);

        // Reviews still waiting for this host's reply, newest first
        const reviewIds = listings.flatMap(l => l.reviews || []), open = { _id: { $in: reviewIds }, "reply.text": { $exists: false } };
        const reviewWork = reviewIds.length ? Promise.all([Review.find(open).sort({ createdAt: -1 }).limit(5).lean(), Review.countDocuments(open)]) : [[], 0];

        const [bookings, totals, month, booked30, blocked, [toAnswer, toAnswerCount], months, money, addressed] = await Promise.all([
            Booking.find({ host: uid, status: { $in: ["confirmed", "cancelled"] }, paymentStatus: { $ne: "unpaid" } }).sort({ checkIn: -1 }).limit(100).lean(),
            Booking.aggregate([{ $match: { host: uid, ...EARNING } }, { $group: { _id: null, earned: { $sum: HOST_SHARE }, count: { $sum: { $cond: [{ $eq: ["$status", "confirmed"] }, 1, 0] } } } }]),
            Booking.aggregate([{ $match: { host: uid, ...EARNING, checkIn: { $gte: monthStart, $lt: monthEnd } } }, { $group: { _id: null, earned: { $sum: HOST_SHARE } } }]),
            // expireAt: null = sirf paid (permanent) raatein; 15 minute ke payment hold wali raatein occupancy nahi hain
            ids.length ? BookingNight.countDocuments({ listing: { $in: ids }, booking: { $ne: null }, blocked: { $ne: true }, expireAt: null, night: { $gte: today, $lt: in30 } }) : 0,
            ids.length ? BookingNight.find({ listing: { $in: ids }, blocked: true, source: null, night: { $gte: today } }).sort({ night: 1 }).limit(300).lean() : [],
            reviewWork,
            byMonth(uid, today),
            payouts.forHost(uid),
            stayGuide.added(ids)
        ]);
        for (const l of listings) l.noAddress = !l.demo && !addressed.has(String(l._id));
        for (const r of toAnswer) r.on = listings.find(l => (l.reviews || []).some(x => String(x) === String(r._id)));

        const now = new Date();
        for (const b of bookings) b.stage = pricing.stageOf(b, now);
        const upcoming = bookings.filter(b => ["confirmed", "checked_in"].includes(b.stage)).sort((a, c) => a.checkIn - c.checkIn);
        const past = bookings.filter(b => b.stage === "completed");
        const cancelled = bookings.filter(b => b.stage === "cancelled");
        const inHouse = upcoming.filter(b => new Date(b.checkIn) <= today && new Date(b.checkOut) > today).length;

        // Guests who are coming and can't see where to go yet
        const waiting = upcoming.map(b => listings.find(l => l.noAddress && String(l._id) === String(b.listing))).filter(Boolean);

        const blockedBy = {};
        for (const n of blocked) (blockedBy[String(n.listing)] = blockedBy[String(n.listing)] || []).push(pricing.toISO(n.night));

        res.render("host/dashboard.ejs", {
            pageTitle: "Host dashboard", listings, upcoming, past, cancelled, blockedBy, waiting: { guests: waiting.length, listings: [...new Set(waiting)] }, toAnswer, toAnswerCount, hasReviews: reviewIds.length > 0, months, money, hasPayoutDetails: !!(req.user.payout && req.user.payout.method), todayISO: pricing.toISO(today),
            stats: {
                listings: listings.length,
                earned: (totals[0] && totals[0].earned) || 0,
                bookings: (totals[0] && totals[0].count) || 0,
                monthEarned: (month[0] && month[0].earned) || 0,
                upcoming: upcoming.length, inHouse,
                occupancy: ids.length ? Math.min(100, Math.round(booked30 / (30 * ids.length) * 100)) : 0
            }
        });
    }));

    // Kamai ki CSV (Excel). "Your earnings" wahi hisaab jo dashboard par: confirmed = poora, guest ne der se cancel kiya = jo ruka.
    router.get("/host/bookings.csv", isLoggedIn, wrapAsync(async (req, res) => {
        const rows = await Booking.find({ host: req.user._id, status: { $in: ["confirmed", "cancelled"] }, paymentStatus: { $ne: "unpaid" } }).sort({ checkIn: -1 }).limit(20000).lean();
        const now = new Date(), paid = await payouts.sentFor(req.user._id);
        sendCsv(res, `stayora-host-earnings-${pricing.toISO(now)}.csv`,
            ["Booking code", "Listing", "Guest", "Check-in", "Checkout", "Nights", "Guests", "Status", "Room charges", "Your earnings", "Booked on", "Payout", "Sent on"],
            rows.map(b => [b.code, b.snapshot && b.snapshot.title, b.guestName, pricing.toISO(b.checkIn), pricing.toISO(b.checkOut), b.nights, b.guests,
                pricing.stageOf(b, now), b.subtotal, hostShare(b), b.createdAt, ...(x => x ? [x.code + (x.test ? " (test)" : ""), pricing.toISO(pricing.todayIST(x.sentAt))] : ["", ""])(paid.get(String(b._id)))]));
    }));

    // Booking code se guest dhundo (host apni hi listing ki booking dekh sakta hai)
    router.post("/host/verify", isLoggedIn, wrapAsync(async (req, res) => {
        const { error, value } = parse(V.verifyCode, req.body);
        if (error) { setFlash(req, "error", error.details[0].message); return res.redirect("/host#verify"); }
        const filter = req.user.role === "admin" ? { code: value.code } : { code: value.code, host: req.user._id };
        const b = await Booking.findOne(filter).select("_id");
        if (!b) { setFlash(req, "error", "No booking with that code was found for your listings."); return res.redirect("/host#verify"); }
        res.redirect(`/bookings/${b._id}`);
    }));

    async function ownedListing(req) {
        if (!mongoose.isValidObjectId(req.params.id)) throw new Expresserror("Listing Not Found", 404);
        const l = await Listing.findById(req.params.id).select("owner");
        if (!l) throw new Expresserror("Listing Not Found", 404);
        if (!l.owner || String(l.owner) !== String(req.user._id)) throw new Expresserror("You don't have permission to do that", 403);
        return l;
    }

    // Calendar: one listing, one month. Closing and opening nights uses the two routes below.
    router.get("/host/calendar", isLoggedIn, wrapAsync(async (req, res) => {
        const listings = await Listing.find({ owner: req.user._id }).select("title price weekendPrice").sort({ createdAt: -1 }).lean();
        const l = listings.find(x => String(x._id) === req.query.listing) || listings[0];
        const text = typeof req.query.month === "string" ? req.query.month : "";
        res.render("host/calendar.ejs", { pageTitle: "Calendar", listings, l, cal: l ? await hostCalendar.month(l, text) : null, todayISO: pricing.toISO(pricing.todayIST()) });
    }));

    // Where to go after closing or opening nights: back to the calendar when the form came from there
    const backTo = (req) => (typeof req.body.next === "string" && req.body.next.startsWith("/host/calendar?")) ? safePath(req.body.next) : "/host#listings";

    // Dates band karo (maintenance/personal use). Booked raatein band nahi hoti, baaki ho jati hain.
    router.post("/host/listings/:id/block", isLoggedIn, wrapAsync(async (req, res) => {
        const l = await ownedListing(req);
        const { error, value } = parse(V.block, req.body);
        const from = !error && pricing.parseISODate(value.from), to = !error && pricing.parseISODate(value.to);
        if (!from || !to || to < from) { setFlash(req, "error", "Choose a valid date range."); return res.redirect(backTo(req)); }
        if (from < pricing.todayIST()) { setFlash(req, "error", "You can't block dates in the past."); return res.redirect(backTo(req)); }
        const n = pricing.nightsBetween(from, to) + 1;
        if (n > 90) { setFlash(req, "error", "You can block at most 90 nights at a time."); return res.redirect(backTo(req)); }

        const nights = pricing.enumerateNights(from, n);
        // Khatam ho chuke payment holds (jo TTL ne abhi nahi hataye) pehle saaf karo, warna upsert unhe "booked" samajh
        // kar raat block nahi karta aur hold hat'te hi raat khul jaati
        await svc.clearStaleHolds(l._id, nights);
        const r = await BookingNight.bulkWrite(nights.map(night => ({
            updateOne: { filter: { listing: l._id, night }, update: { $setOnInsert: { listing: l._id, night, blocked: true } }, upsert: true }
        })), { ordered: false });
        // Closed until now only because another calendar said so: from here on it is the host's own block
        const own = await BookingNight.updateMany({ listing: l._id, night: { $in: nights }, blocked: true, source: { $ne: null } }, { $unset: { source: 1 } });
        const added = (r.upsertedCount || 0) + own.modifiedCount;
        setFlash(req, "success", added === n ? `Blocked ${added} night${added > 1 ? "s" : ""}.` : `Blocked ${added} night${added === 1 ? "" : "s"}. ${n - added} were already booked or blocked.`);
        res.redirect(backTo(req));
    }));

    router.post("/host/listings/:id/unblock", isLoggedIn, wrapAsync(async (req, res) => {
        const l = await ownedListing(req);
        const { error, value } = parse(V.unblock, req.body);
        const night = !error && pricing.parseISODate(value.night);
        if (!night) { setFlash(req, "error", "Invalid date."); return res.redirect(backTo(req)); }
        await BookingNight.deleteOne({ listing: l._id, night, blocked: true, source: null });   // sirf host ke block ki hui raat, kisi guest ki booking nahi
        await calendarSync.apply(l._id);                                                        // another calendar may still have it
        if (await BookingNight.exists({ listing: l._id, night, source: { $ne: null } })) setFlash(req, "error", "This night is booked in a connected calendar, so it stays closed.");
        else setFlash(req, "success", "Date opened again.");
        res.redirect(backTo(req));
    }));

    return router;
};
