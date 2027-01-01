// "Ask the host": a guest writes to the host of a stay before booking. Login and a verified email are needed.
//  * one conversation per guest and stay; only these two can write, an admin can read (like booking messages)
//  * against spam: a few new conversations a day, a few messages in a row until the other side answers, and the host can close it
//  * against cheating: no phone numbers, emails or links before a booking (that is how people are lured into paying elsewhere)
const express = require("express");
const mongoose = require("mongoose");
const Message = require("../Models/message.js");
const Question = require("../Models/question.js");
const pricing = require("../utils/pricing.js");
const bookingService = require("../services/bookingService.js");
const { notify } = require("../services/notify.js");
const { coverOf, sized } = require("../utils/photos.js");
const { sendMail, templates } = require("../utils/mailer.js");
const { readBody, shape, pushMessage, baseUrl, EMAIL_GAP_MS } = require("./messages.js");

const NEW_PER_DAY = 10;      // new conversations one guest can start in 24 hours
const IN_A_ROW = 3;          // messages without an answer

// A phone number, an email address or a link? Prices, dates and pin codes are fine.
const CONTACT = [
    /[^\s@]+@[^\s@]+\.[a-z]{2,}/i,
    /https?:\/\/|www\.|\b(?:wa|t)\.me\b|\b[a-z0-9-]+\.(?:com|net|org|co\.in)\b/i,
    /(?<!\d)(?:\+?91[\s-]?|0)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/,
    /\+\d[\d\s()-]{8,16}\d/
];
const hasContact = (text) => CONTACT.some(rx => rx.test(text));

// The dates of the question: null (none), { error } or { checkIn, checkOut }
function datesFrom(src) {
    const a = typeof src.checkIn === "string" ? src.checkIn : "", b = typeof src.checkOut === "string" ? src.checkOut : "";
    if (!a && !b) return null;
    if (!a || !b) return { error: "Choose both dates, or leave both empty." };
    const stay = pricing.validateStay(a, b);
    return stay.error ? { error: stay.error } : { checkIn: a, checkOut: b };
}

module.exports = function ({ Listing, Booking, User, wrapAsync, Expresserror, isLoggedIn, requireVerified, setFlash, makeLimiter, VISIBLE }) {
    const router = express.Router();
    const sendLimiter = makeLimiter(30, 10 * 60 * 1000), readLimiter = makeLimiter(120, 60 * 1000);
    const nameOf = (u) => u ? (u.name || u.username) : "";

    // The stay, if it can be asked about right now
    const openListing = (id) => Listing.findOne({ _id: id, ...VISIBLE, owner: { $exists: true, $ne: null } }).populate("owner", "username name avatar disabled").lean();

    async function stayOr404(req) {
        const l = mongoose.isValidObjectId(req.params.id) ? await openListing(req.params.id) : null;
        if (!l || !l.owner || l.owner.disabled) throw new Expresserror("This stay can't be asked about right now", 404);
        return l;
    }

    // Where this guest already talks to the host: their booking's chat, or the question they asked before
    async function existing(l, uid) {
        const b = await Booking.findOne({ listing: l._id, guest: uid, status: "confirmed", checkOut: { $gte: new Date() } }).sort({ checkIn: 1 }).select("_id").lean();
        if (b) return `/bookings/${b._id}#chat`;
        const q = await Question.findOne({ listing: l._id, guest: uid }).select("_id").lean();
        return q && await Message.exists({ question: q._id }) ? `/questions/${q._id}` : "";
    }

    const askPage = (res, l, { values, error = "", status = 200 }) => res.status(status).render("bookings/ask.ejs", { pageTitle: "Ask the host", l, host: l.owner, image: sized(coverOf(l), 400), values, error, today: pricing.toISO(pricing.todayIST()) });

    // Saves a message, with a bell for the first one of each side and at most one email every 10 minutes
    async function send(req, q, body) {
        const isGuest = String(q.guest) === String(req.user._id), to = isGuest ? q.host : q.guest;
        const recent = await Message.exists({ question: q._id, from: req.user._id, createdAt: { $gt: new Date(Date.now() - EMAIL_GAP_MS) } });
        const m = await Message.create({ question: q._id, from: req.user._id, to, body });
        const from = nameOf(req.user), path = `/questions/${q._id}`;
        const bell = await notify(to, `question:${q._id}:${isGuest ? "asked" : "answered"}`, { kind: "listing", title: isGuest ? `${from} has a question` : "The host answered you", body: q.title, link: path })
            .catch(e => console.error("[question bell]", e.message));
        if (!bell) await pushMessage(to, from, body, path + "#chat");      // the first one of each side already went out with the bell
        if (!recent) {
            await User.findById(to).select("email").lean()
                .then(u => u && u.email && sendMail({ to: u.email, ...templates.question(q, from, body, baseUrl(req) + path, isGuest) }))
                .catch(e => console.error("[question mail]", e.message));
        }
        return m;
    }

    // Why this text can't be sent (or "")
    const textProblem = (body) => hasContact(body) ? "Phone numbers, emails and links can be shared after booking. Please take them out." : "";

    router.get("/listings/:id/ask", isLoggedIn, requireVerified, wrapAsync(async (req, res) => {
        const l = await stayOr404(req);
        if (String(l.owner._id) === String(req.user._id)) return res.redirect("/inbox");
        const there = await existing(l, req.user._id);
        if (there) return res.redirect(there);
        const d = datesFrom(req.query), g = parseInt(String(req.query.guests), 10);
        askPage(res, l, { values: { ...(d && !d.error ? d : {}), guests: g >= 1 && g <= 20 ? g : 1, body: "" } });
    }));

    router.post("/listings/:id/ask", isLoggedIn, requireVerified, sendLimiter, wrapAsync(async (req, res) => {
        const l = await stayOr404(req), uid = req.user._id;
        if (String(l.owner._id) === String(uid)) { setFlash(req, "error", "This is your own place."); return res.redirect("/inbox"); }
        const there = await existing(l, uid);
        if (there) { setFlash(req, "error", "You already have a conversation with this host. Please write your message here."); return res.redirect(there); }

        const d = datesFrom(req.body), g = parseInt(String(req.body.guests), 10), max = l.guests || 2;
        const values = { checkIn: String(req.body.checkIn || ""), checkOut: String(req.body.checkOut || ""), guests: g, body: typeof req.body.body === "string" ? req.body.body.slice(0, 1000) : "" };
        const { body, error } = readBody(req.body);
        const why = error || textProblem(body) || (d && d.error)
            || (!(g >= 1 && g <= max) ? `This place hosts up to ${max} guests.` : "")
            || (await Question.countDocuments({ guest: uid, createdAt: { $gt: new Date(Date.now() - 86400000) } }) >= NEW_PER_DAY ? "You have asked many hosts today. Please try again tomorrow." : "");
        if (why) return askPage(res, l, { values, error: why, status: 400 });

        // Two clicks at once: both find the same conversation, and the second message is not saved twice
        const fresh = { listing: l._id, guest: uid, host: l.owner._id, title: l.title, image: sized(coverOf(l), 400), ...(d || {}), guests: g };
        const r = await Question.updateOne({ listing: l._id, guest: uid }, { $setOnInsert: fresh }, { upsert: true }).catch(e => { if (e.code === 11000) return { upsertedCount: 0 }; throw e; });
        const q = await Question.findOne({ listing: l._id, guest: uid }).lean();
        const halfDone = Date.now() - new Date(q.createdAt).getTime() > 10000 && !(await Message.exists({ question: q._id }));   // an earlier try stopped half-way
        if (r.upsertedCount || halfDone) await send(req, q, body);
        setFlash(req, "success", "Your question was sent to the host. You get an email when they answer.");
        res.redirect(`/questions/${q._id}`);
    }));

    async function load(req) {
        const q = mongoose.isValidObjectId(req.params.id) ? await Question.findById(req.params.id).lean() : null;
        const uid = String(req.user._id), isGuest = !!q && String(q.guest) === uid, isHost = !!q && String(q.host) === uid;
        if (!q || (!isGuest && !isHost && req.user.role !== "admin")) throw new Expresserror("Conversation not found", 404);
        const l = await openListing(q.listing);
        const live = !!l && !!l.owner && String(l.owner._id) === String(q.host) && !l.owner.disabled;
        return { q, l, isGuest, isHost, open: (isGuest || isHost) && !q.closedAt && live, why: q.closedAt ? "The host has closed this conversation." : "This stay is not listed any more." };
    }

    router.get("/questions/:id", isLoggedIn, wrapAsync(async (req, res) => {
        const c = await load(req), { q, l } = c;
        const other = await User.findById(c.isHost ? q.guest : q.host).select("username name avatar disabled createdAt").lean();
        // Are the dates still free, and what would the stay cost?
        let stay = null;
        if (q.checkIn && l) {
            const s = pricing.validateStay(q.checkIn, q.checkOut);
            if (!s.error) {
                const free = s.nights >= (l.minNights || 1) && await bookingService.nightsFree(l._id, pricing.enumerateNights(s.checkIn, s.nights));
                stay = { nights: s.nights, free, total: pricing.quoteFor(l, s).total };
            }
        }
        res.render("bookings/question.ejs", { pageTitle: "Messages", ...c, other, otherName: nameOf(other) || "Stayora user", stay });
    }));

    router.get("/questions/:id/messages", isLoggedIn, readLimiter, wrapAsync(async (req, res) => {
        const { q, isGuest, isHost, open } = await load(req), filter = { question: q._id };
        if (typeof req.query.after === "string" && mongoose.isValidObjectId(req.query.after)) filter._id = { $gt: req.query.after };
        const rows = await Message.find(filter).sort({ _id: 1 }).limit(200).lean();
        if (isGuest || isHost) await Message.updateMany({ question: q._id, to: req.user._id, readAt: null }, { $set: { readAt: new Date() } });
        res.set("Cache-Control", "no-store");
        res.json({ ok: true, open, messages: rows.map(m => shape(m, String(req.user._id))) });
    }));

    router.post("/questions/:id/messages", isLoggedIn, requireVerified, sendLimiter, wrapAsync(async (req, res) => {
        const { q, isGuest, isHost, open, why } = await load(req);
        const json = req.get("x-requested-with") === "fetch", back = `/questions/${q._id}#chat`;
        const fail = (msg, code = 400) => json ? res.status(code).json({ ok: false, message: msg }) : (setFlash(req, "error", msg), res.redirect(back));
        if (!isGuest && !isHost) return fail("Only the guest and the host can send messages here.", 403);
        if (!open) return fail(why, 409);
        const { body, error } = readBody(req.body);
        if (error || textProblem(body)) return fail(error || textProblem(body));
        if (isGuest) {
            const last = await Message.find({ question: q._id }).sort({ _id: -1 }).limit(IN_A_ROW).select("from").lean();
            if (last.length === IN_A_ROW && last.every(m => String(m.from) === String(q.guest))) return fail("Please wait for the host to answer first.", 429);
        }
        const m = await send(req, q, body);
        if (json) return res.json({ ok: true, message: shape(m.toObject(), String(req.user._id)) });
        res.redirect(back);
    }));

    // The host ends the conversation, or opens it again
    router.post("/questions/:id/close", isLoggedIn, sendLimiter, wrapAsync(async (req, res) => {
        const { q, isHost } = await load(req);
        if (!isHost) throw new Expresserror("Only the host can do this", 403);
        const close = req.body.open !== "1";
        await Question.updateOne({ _id: q._id }, { $set: { closedAt: close ? new Date() : null } });
        setFlash(req, "success", close ? "The conversation is closed. This guest can't write to you about this stay." : "The conversation is open again.");
        res.redirect(`/questions/${q._id}`);
    }));

    return router;
};
module.exports.hasContact = hasContact;
module.exports.datesFrom = datesFrom;
module.exports.NEW_PER_DAY = NEW_PER_DAY;
