// Guest <-> host messages (har booking ki apni baatcheet), aur /inbox.
// Sirf us booking ka guest aur host likh sakte hain. Naya message aane par dusre ko email (har 10 minute mein ek se zyada nahi).
const express = require("express");
const mongoose = require("mongoose");
const Joi = require("joi");
const Message = require("../Models/message.js");
const Question = require("../Models/question.js");
const pricing = require("../utils/pricing.js");
const { sendMail, templates } = require("../utils/mailer.js");
const push = require("../services/push.js");
const { afterResponse } = require("../utils/afterResponse.js");

const bodySchema = Joi.object({
    body: Joi.string().trim().min(1).max(1000).required().messages({ "string.empty": "Write a message first", "string.max": "A message can be at most 1,000 characters", "any.required": "Write a message first" })
});
const EMAIL_GAP_MS = 10 * 60 * 1000;
const OPEN_DAYS_AFTER = 60;   // checkout ke 60 din baad tak baat ho sakti hai
const baseUrl = (req) => (process.env.BASE_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "");
const clean = (s) => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").replace(/\n{3,}/g, "\n\n").trim();

// The text of a message: { body } or { error }
function readBody(src) {
    const { error, value } = bodySchema.validate(src || {}, { stripUnknown: true });
    if (error) return { body: "", error: error.details[0].message };
    const body = clean(value.body);
    return body ? { body, error: "" } : { body, error: "Write a message first" };
}
/** A chat message on the phone: a newer one of the same conversation takes the place of the last. */
const pushMessage = (to, fromName, body, link) => afterResponse("push", () => push.send(to, { title: `Message from ${fromName}`, body: body.slice(0, 160), link, tag: "chat:" + link }, { soon: true }));
const shape = (m, uid) => ({ id: String(m._id), mine: String(m.from) === uid, body: m.body, at: m.createdAt, read: !!m.readAt });

// Kya is booking par abhi baat ho sakti hai?
function canChat(b, now = new Date()) {
    if (!["confirmed", "cancelled"].includes(b.status)) return false;
    if (b.status === "cancelled" && b.paymentStatus === "unpaid") return false;
    return now.getTime() <= new Date(b.checkOut).getTime() + OPEN_DAYS_AFTER * 86400000;
}

module.exports = function ({ Booking, User, wrapAsync, Expresserror, isLoggedIn, setFlash, makeLimiter }) {
    const router = express.Router();
    const sendLimiter = makeLimiter(30, 10 * 60 * 1000);
    const readLimiter = makeLimiter(120, 60 * 1000);

    async function load(req) {
        if (!mongoose.isValidObjectId(req.params.id)) throw new Expresserror("Booking not found", 404);
        const b = await Booking.findById(req.params.id).lean();
        if (!b) throw new Expresserror("Booking not found", 404);
        const uid = String(req.user._id);
        const isGuest = String(b.guest) === uid, isHost = !!b.host && String(b.host) === uid;
        if (!isGuest && !isHost && req.user.role !== "admin") throw new Expresserror("Booking not found", 404);
        return { b, isGuest, isHost, other: isGuest ? b.host : isHost ? b.guest : null };
    }

    // Thread (JSON). ?after=<id> se sirf naye messages (page har kuch second mein poochta hai)
    router.get("/bookings/:id/messages", isLoggedIn, readLimiter, wrapAsync(async (req, res) => {
        const { b, isGuest, isHost } = await load(req);
        const uid = String(req.user._id);
        const filter = { booking: b._id };
        if (typeof req.query.after === "string" && mongoose.isValidObjectId(req.query.after)) filter._id = { $gt: req.query.after };
        const rows = await Message.find(filter).sort({ _id: 1 }).limit(200).lean();
        if (isGuest || isHost) await Message.updateMany({ booking: b._id, to: req.user._id, readAt: null }, { $set: { readAt: new Date() } });
        res.set("Cache-Control", "no-store");
        res.json({ ok: true, open: canChat(b) && (isGuest || isHost), messages: rows.map(m => shape(m, uid)) });
    }));

    router.post("/bookings/:id/messages", isLoggedIn, sendLimiter, wrapAsync(async (req, res) => {
        const { b, isGuest, other } = await load(req);
        const json = req.get("x-requested-with") === "fetch";
        const back = `/bookings/${b._id}#chat`;
        const fail = (msg, code = 400) => json ? res.status(code).json({ ok: false, message: msg }) : (setFlash(req, "error", msg), res.redirect(back));
        if (!other) return fail("Only the guest and the host can send messages here.", 403);
        if (!canChat(b)) return fail("Messages are closed for this booking.", 409);
        const { body, error } = readBody(req.body);
        if (error) return fail(error);

        // Email tabhi jab pichhle 10 minute mein isi booking par usko koi email-wala message na gaya ho
        const recent = await Message.exists({ booking: b._id, from: req.user._id, to: other, createdAt: { $gt: new Date(Date.now() - EMAIL_GAP_MS) } });
        const m = await Message.create({ booking: b._id, from: req.user._id, to: other, body });

        const fromName = isGuest ? (b.guestName || req.user.username) : (req.user.name || req.user.username);
        await pushMessage(other, fromName, body, back);
        if (!recent) {
            await User.findById(other).select("email").lean().then(u => {
                if (!u || !u.email) return;
                return sendMail({ to: u.email, ...templates.newMessage(b, fromName, body, `${baseUrl(req)}/bookings/${b._id}#chat`) });
            }).catch(e => console.error("[message mail]", e.message));
        }
        if (json) return res.json({ ok: true, message: shape(m.toObject(), String(req.user._id)) });
        res.redirect(back);
    }));

    // Saari baatcheet ek jagah
    router.get("/inbox", isLoggedIn, wrapAsync(async (req, res) => {
        const uid = req.user._id;
        const threads = await Message.aggregate([
            { $match: { $or: [{ from: uid }, { to: uid }] } },
            { $sort: { _id: -1 } },
            { $group: { _id: { $ifNull: ["$booking", "$question"] }, question: { $first: "$question" }, last: { $first: "$$ROOT" }, unread: { $sum: { $cond: [{ $and: [{ $eq: ["$to", uid] }, { $eq: ["$readAt", null] }] }, 1, 0] } } } },
            { $sort: { "last._id": -1 } },
            { $limit: 100 }
        ]);
        const [bookings, questions] = await Promise.all([
            Booking.find({ _id: { $in: threads.filter(t => !t.question).map(t => t._id) } }).select("code snapshot guest host guestName checkIn checkOut").lean(),
            Question.find({ _id: { $in: threads.filter(t => t.question).map(t => t._id) } }).select("title image guest host").lean()
        ]);
        const byId = new Map(bookings.map(b => [String(b._id), b])), askedById = new Map(questions.map(q => [String(q._id), q]));
        const people = [...bookings.map(b => b.host).filter(Boolean), ...questions.flatMap(q => [q.host, q.guest])];
        const hosts = await User.find({ _id: { $in: people } }).select("username name").lean();
        const hostName = new Map(hosts.map(h => [String(h._id), h.name || h.username]));
        const rows = threads.map(t => {
            const q = askedById.get(String(t._id));
            if (q) {
                const asGuest = String(q.guest) === String(uid);
                return { question: true, link: `/questions/${q._id}`, title: q.title, image: q.image, unread: t.unread, last: t.last, mine: String(t.last.from) === String(uid), withName: hostName.get(String(asGuest ? q.host : q.guest)) || (asGuest ? "Host" : "Guest"), asGuest };
            }
            const b = byId.get(String(t._id));
            if (!b) return null;
            const asGuest = String(b.guest) === String(uid);
            const snap = b.snapshot || {};
            return { link: `/bookings/${b._id}#chat`, title: snap.title, image: snap.image, unread: t.unread, last: t.last, mine: String(t.last.from) === String(uid), withName: asGuest ? (hostName.get(String(b.host)) || "Host") : (b.guestName || "Guest"), asGuest };
        }).filter(Boolean);
        res.render("bookings/inbox.ejs", { pageTitle: "Messages", rows });
    }));

    return router;
};

module.exports.canChat = canChat;
module.exports.readBody = readBody;
module.exports.shape = shape;
module.exports.pushMessage = pushMessage;
module.exports.baseUrl = baseUrl;
module.exports.EMAIL_GAP_MS = EMAIL_GAP_MS;
