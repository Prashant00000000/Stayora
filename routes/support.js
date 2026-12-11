// Help & support: user seedha Stayora (admin) ko likhe, admin jawab de, aur ek saath hazaaron logon ko bhi.
//  - User:  /support (mere tickets), /support/new, /support/:id (baatcheet)
//  - Admin: /admin/support (queue + filters + bulk reply), /admin/support/:id, announcements (sabko banner)
// Lakh log ek hi problem likhein to: ek user + booking + category par ek hi khula ticket (dobara likhna usi mein judta hai),
// admin filter karke "sab matching tickets ko reply" karta hai (ek updateMany), aur upar banner laga deta hai.
const express = require("express");
const mongoose = require("mongoose");
const Joi = require("joi");
const SupportTicket = require("../Models/supportTicket.js");
const Announcement = require("../Models/announcement.js");
const announcements = require("../services/announcements.js");
const { clearCache } = require("../utils/cache.js");
const { escRx } = require("../utils/search.js");
const { sendMail, templates } = require("../utils/mailer.js");
const helpbot = require("../services/helpbot.js");
const { normalizePhone } = require("../utils/sms.js");
const { encrypt, decrypt } = require("../utils/crypto.js");
const alerts = require("../services/adminAlerts.js");
const callQueue = require("../services/callQueue.js");

const { CATEGORIES, URGENT, STATUSES, MAX_MESSAGES, LANGS } = SupportTicket;
const FORM_CATEGORIES = Object.fromEntries(Object.entries(CATEGORIES).filter(([k]) => k !== "callback"));   // "Call me" ka apna form hai
const MAX_OPEN_PER_USER = 5;
const BULK_MAX_IDS = 500;
const BULK_EMAIL_CAP = 25;      // Gmail din mein ~500 email hi bhejta hai; baaki ko site par badge + banner dikhta hai
const PAGE_SIZE = 50;

const baseUrl = (req) => (process.env.BASE_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "");
const clean = (s) => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").replace(/\n{3,}/g, "\n\n").trim();
const bodyRule = Joi.string().trim().min(2).max(2000).required().messages({
    "string.empty": "Write a message first", "string.min": "Write a message first",
    "string.max": "A message can be at most 2,000 characters", "any.required": "Write a message first"
});

const newSchema = Joi.object({
    category: Joi.string().valid(...Object.keys(FORM_CATEGORIES)).required().messages({ "any.only": "Choose what the problem is about", "any.required": "Choose what the problem is about" }),
    subject: Joi.string().trim().min(5).max(120).required().messages({ "string.min": "Subject: at least 5 characters", "string.empty": "Write a short subject", "string.max": "Subject: at most 120 characters", "any.required": "Write a short subject" }),
    booking: Joi.string().allow("").default(""),
    body: bodyRule
});
const replySchema = Joi.object({ body: bodyRule });
const calledSchema = Joi.object({ outcome: Joi.string().valid("reached", "no_answer").required(), note: Joi.string().trim().allow("").max(500).default("") });
const askSchema = Joi.object({ q: Joi.string().trim().allow("").max(500).default(""), intent: Joi.string().valid(...Object.keys(helpbot.INTENTS)).allow("").default("") });
const callbackSchema = Joi.object({
    lang: Joi.string().valid(...Object.keys(LANGS)).required().messages({ "any.only": "Choose English or Hindi", "any.required": "Choose English or Hindi" }),
    phone: Joi.string().trim().allow("").max(20).default(""),
    booking: Joi.string().allow("").default(""),
    note: Joi.string().trim().allow("").max(300).default("")
});
const adminReplySchema = Joi.object({ body: Joi.string().trim().allow("").max(2000).default(""), status: Joi.string().valid(...Object.keys(STATUSES)).default("answered") });
const bulkSchema = Joi.object({
    ids: Joi.alternatives().try(Joi.array().items(Joi.string()), Joi.string()).default([]),
    scope: Joi.string().valid("selected", "all").default("selected"),
    action: Joi.string().valid("reply", "reply_resolve", "resolve").required(),
    body: Joi.string().trim().allow("").max(2000).default(""),
    notifyEmail: Joi.any().optional(),
    closeCallbacks: Joi.any().optional(),
    // filters (scope=all)
    status: Joi.string().allow("").default(""),
    category: Joi.string().allow("").default(""),
    q: Joi.string().allow("").max(80).default("")
});
const annSchema = Joi.object({
    title: Joi.string().trim().min(3).max(100).required().messages({ "string.min": "Title: at least 3 characters", "string.empty": "Write a title", "any.required": "Write a title" }),
    body: Joi.string().trim().allow("").max(600).default(""),
    audience: Joi.string().valid(...Object.keys(Announcement.AUDIENCES)).default("all"),
    level: Joi.string().valid(...Object.keys(Announcement.LEVELS)).default("info"),
    days: Joi.number().integer().min(1).max(30).default(3)
});

// Admin ke ready jawab (form mein ek click se bhar jaate hain)
const CANNED = [
    { label: "Refund on the way", text: "Your refund has been started. Banks usually take 5 to 7 working days to show it in your account. If it is not there after 7 working days, reply here with your bank statement and we will check it." },
    { label: "Payment failed, not charged", text: "Your payment did not go through, so the booking was not made. If money was taken from your account, your bank will return it automatically within 5 to 7 working days. You can book again now." },
    { label: "Outage fixed", text: "The problem that stopped bookings is now fixed. Please try again. If it still does not work, reply here and tell us what you see on the screen." },
    { label: "We are looking into it", text: "Thank you for telling us. We are looking into this and will reply here as soon as we have an update." },
    { label: "Need booking code", text: "Please reply with your booking code (it starts with STY-, you can find it on your e-ticket) so we can check this for you." }
];

function adminFilter(src) {
    const f = {};
    if (STATUSES[src.status]) f.status = src.status;
    else if (src.status === "active" || !src.status) f.status = { $in: ["open", "answered"] };
    if (CATEGORIES[src.category]) f.category = src.category;
    else if (src.category === "urgent") f.urgent = true;
    const q = String(src.q || "").trim().slice(0, 80);
    if (q) {
        const rx = new RegExp(escRx(q), "i");
        f.$or = [{ ref: rx }, { subject: rx }, { userName: rx }, { userEmail: rx }, { bookingCode: rx }];
    }
    return f;
}

module.exports = function ({ User, Listing, Booking, wrapAsync, Expresserror, isLoggedIn, requireAdmin, setFlash, makeLimiter, safePath }) {
    const router = express.Router();
    const createLimiter = makeLimiter(5, 60 * 60 * 1000);      // ek ghante mein 5 naye ticket / IP
    const replyLimiter = makeLimiter(30, 10 * 60 * 1000);
    const parse = (schema, src) => schema.validate(src, { abortEarly: true, stripUnknown: true });
    const idOr404 = (id) => { if (!mongoose.isValidObjectId(id)) throw new Expresserror("Support request not found", 404); };
    const msg = (req, from, body, bulk = false) => ({ from, author: req.user._id, authorName: from === "admin" ? "Stayora support" : (req.user.name || req.user.username), body, bulk, at: new Date() });

    // User ki booking (guest ya host); kisi aur ki booking ho to null
    async function myBooking(req, id) {
        if (!id || !mongoose.isValidObjectId(id)) return null;
        const b = await Booking.findById(id).select("code guest host snapshot checkIn checkOut status paymentStatus").lean();
        if (!b) return null;
        const uid = String(req.user._id);
        return (String(b.guest) === uid || (b.host && String(b.host) === uid)) ? b : null;
    }

    // Admin ko email (agar SUPPORT_NOTIFY_EMAIL set hai) — sirf naye ticket par
    function notifyAdmin(req, t) {
        const to = process.env.SUPPORT_NOTIFY_EMAIL;
        if (!to) return;
        sendMail({ to, ...templates.supportNew(t, t.ref, CATEGORIES[t.category], `${baseUrl(req)}/admin/support/${t._id}`) })
            .catch(e => console.error("[support mail]", e.message));
    }

    // ---------------- User ----------------
    router.get("/support", isLoggedIn, wrapAsync(async (req, res) => {
        const tickets = await SupportTicket.find({ user: req.user._id }).sort({ lastMessageAt: -1 }).limit(100)
            .select("ref category subject status unreadUser lastMessageAt bookingCode urgent").lean();
        const waitingNow = await callQueue.waiting();
        res.render("support/list.ejs", {
            callInfo: { waiting: waitingNow, busy: waitingNow >= callQueue.BUSY_AT(), hours: callQueue.hoursText(), when: callQueue.whenText(callQueue.estimate(waitingNow + 1)) },
            pageTitle: "Help & support", tickets, CATEGORIES, STATUSES, CALL_LANGS: LANGS, INTENTS: helpbot.INTENTS,
            phoneLast4: req.user.phoneVerified ? (req.user.phoneLast4 || "") : ""
        });
    }));

    router.get("/support/new", isLoggedIn, wrapAsync(async (req, res) => {
        const [booking, recent] = await Promise.all([
            myBooking(req, req.query.booking),
            Booking.find({ $or: [{ guest: req.user._id }, { host: req.user._id }], status: { $in: ["pending", "confirmed", "cancelled"] } })
                .sort({ createdAt: -1 }).limit(20).select("code snapshot checkIn").lean()
        ]);
        const category = FORM_CATEGORIES[req.query.category] ? req.query.category : "";
        res.render("support/new.ejs", { pageTitle: "Contact Stayora support", booking, recent, category, CATEGORIES: FORM_CATEGORIES, URGENT, values: {} });
    }));

    router.post("/support", isLoggedIn, createLimiter, wrapAsync(async (req, res) => {
        const { error, value } = parse(newSchema, req.body);
        const again = (m) => { setFlash(req, "error", m); res.redirect("/support/new" + (req.body && mongoose.isValidObjectId(req.body.booking) ? `?booking=${req.body.booking}` : "")); };
        if (error) return again(error.details[0].message);
        const body = clean(value.body);
        if (body.length < 2) return again("Write a message first");
        let booking = null;
        if (value.booking) {
            booking = await myBooking(req, value.booking);
            if (!booking) return again("That booking was not found in your account.");
        }

        // Same problem dobara likha? Naya ticket mat banao, purane khule ticket mein jod do.
        const same = await SupportTicket.findOne({ user: req.user._id, category: value.category, booking: booking ? booking._id : null, status: { $ne: "resolved" } }).select("_id messages").lean();
        if (same) {
            await SupportTicket.updateOne({ _id: same._id }, {
                $push: { messages: { $each: [msg(req, "user", body)], $slice: -MAX_MESSAGES } },
                $set: { status: "open", unreadAdmin: true, lastMessageAt: new Date() }
            });
            setFlash(req, "success", "You already have an open request about this, so we added your message to it.");
            return res.redirect(`/support/${same._id}`);
        }
        const open = await SupportTicket.countDocuments({ user: req.user._id, status: { $ne: "resolved" } });
        if (open >= MAX_OPEN_PER_USER) return again(`You already have ${open} open requests. Please reply in one of them, or mark solved ones as solved.`);

        const t = await SupportTicket.create({
            user: req.user._id, userName: req.user.username, userEmail: req.user.email,
            category: value.category, urgent: URGENT.includes(value.category), subject: clean(value.subject),
            booking: booking ? booking._id : undefined, bookingCode: booking ? booking.code : undefined,
            messages: [msg(req, "user", body)]
        });
        notifyAdmin(req, t);
        if (t.category === "safety") await alerts.safetyRequest({ t, link: `${baseUrl(req)}/admin/support/${t._id}` });
        setFlash(req, "success", `Request ${t.ref} sent. Stayora support will reply here${t.urgent ? " (money and safety problems are answered first)" : ""}.`);
        res.redirect(`/support/${t._id}`);
    }));

    async function ownTicket(req) {
        idOr404(req.params.id);
        const t = await SupportTicket.findOne({ _id: req.params.id, user: req.user._id });
        if (!t) throw new Expresserror("Support request not found", 404);
        return t;
    }

    router.get("/support/:id", isLoggedIn, wrapAsync(async (req, res) => {
        const t = await ownTicket(req);
        if (t.unreadUser) { t.unreadUser = false; await t.save(); }
        const pos = await callQueue.positionOf(t);
        const queue = pos ? { pos, when: callQueue.whenText(callQueue.estimate(pos)), hours: callQueue.hoursText() } : null;
        res.render("support/thread.ejs", { queue, pageTitle: `${t.ref} · Support`, tk: t, CATEGORIES, STATUSES, admin: false });
    }));

    router.post("/support/:id/reply", isLoggedIn, replyLimiter, wrapAsync(async (req, res) => {
        const t = await ownTicket(req);
        const { error, value } = parse(replySchema, req.body);
        const body = error ? "" : clean(value.body);
        if (!body || body.length < 2) { setFlash(req, "error", error ? error.details[0].message : "Write a message first"); return res.redirect(`/support/${t._id}`); }
        await SupportTicket.updateOne({ _id: t._id }, {
            $push: { messages: { $each: [msg(req, "user", body)], $slice: -MAX_MESSAGES } },
            $set: { status: "open", unreadAdmin: true, lastMessageAt: new Date() }, $unset: { resolvedAt: 1 }
        });
        res.redirect(`/support/${t._id}#last`);
    }));

    router.post("/support/:id/resolve", isLoggedIn, wrapAsync(async (req, res) => {
        const t = await ownTicket(req);
        await SupportTicket.updateOne({ _id: t._id }, { $set: { status: "resolved", resolvedAt: new Date(), unreadAdmin: false } });
        setFlash(req, "success", "Marked as solved. Thank you! Reply anytime if the problem comes back.");
        res.redirect(`/support/${t._id}`);
    }));

    // ---------- Smart Help bot (free, bina AI) ----------
    const askLimiter = makeLimiter(60, 10 * 60 * 1000);
    router.post("/help/ask", askLimiter, wrapAsync(async (req, res) => {
        res.set("Cache-Control", "no-store");
        const { error, value } = parse(askSchema, req.body || {});
        if (error) return res.status(400).json({ ok: false, message: "Please type your question again." });
        const intent = value.intent || helpbot.detectIntent(value.q);
        const bookings = (req.user && intent) ? await Booking.find({ guest: req.user._id }).sort({ createdAt: -1 }).limit(10)
            .select("code status paymentStatus checkIn checkOut checkedInAt holdExpiresAt total subtotal tax cancel snapshot").lean() : [];
        const out = helpbot.answer(intent, { user: req.user || null, bookings });
        res.json({ ok: true, intent: intent || null, topic: intent ? helpbot.INTENTS[intent] : null, lines: out.lines, actions: out.actions });
    }));

    // ---------- "Call me" (Hindi / English): admin ke paas urgent ticket, number encrypted ----------
    const callbackLimiter = makeLimiter(5, 60 * 60 * 1000);   // ek ghante mein 5 call requests / IP
    router.post("/support/callback", isLoggedIn, callbackLimiter, wrapAsync(async (req, res) => {
        const back = "/support#callback";
        const fail = (m) => { setFlash(req, "error", m); res.redirect(back); };
        const { error, value } = parse(callbackSchema, req.body);
        if (error) return fail(error.details[0].message);
        let phone = value.phone ? normalizePhone(value.phone) : null;
        if (value.phone && !phone) return fail("Enter a valid 10 digit mobile number.");
        if (!phone) {
            const u = await User.findById(req.user._id).select("+phoneEnc phoneVerified").lean();
            phone = (u && u.phoneVerified && u.phoneEnc) ? decrypt(u.phoneEnc) : null;
        }
        if (!phone) return fail("Enter the mobile number we should call.");
        const booking = value.booking ? await myBooking(req, value.booking) : null;
        const lang = LANGS[value.lang];
        const body = clean(value.note) || `Please call me back in ${lang}.`;
        const fields = { callbackPhoneEnc: encrypt(phone), callbackLast4: phone.slice(-4), callbackLang: value.lang };

        const same = await SupportTicket.findOne({ user: req.user._id, category: "callback", status: { $ne: "resolved" } }).select("_id").lean();
        if (same) {
            await SupportTicket.updateOne({ _id: same._id }, {
                $set: { ...fields, status: "open", unreadAdmin: true, lastMessageAt: new Date() },
                $push: { messages: { $each: [msg(req, "user", body)], $slice: -MAX_MESSAGES } }
            });
            const pos = await callQueue.positionOf({ _id: same._id, category: "callback", status: "open" });
            setFlash(req, "success", `You are already in the call queue (#${pos}). We updated your request: we will call you in ${lang} on the number ending ${fields.callbackLast4}, ${callQueue.whenText(callQueue.estimate(pos))}.`);
            return res.redirect(`/support/${same._id}`);
        }
        const t = await SupportTicket.create({
            user: req.user._id, userName: req.user.username, userEmail: req.user.email, category: "callback", urgent: true,
            subject: `Please call me (${lang})`, booking: booking ? booking._id : undefined, bookingCode: booking ? booking.code : undefined,
            messages: [msg(req, "user", body)], ...fields
        });
        const [pos, waitingNow] = await Promise.all([callQueue.positionOf(t), callQueue.waiting()]);
        await alerts.callRequest({ t, phone, langLabel: lang, position: pos, waiting: waitingNow,
            link: `${baseUrl(req)}/admin/support/${t._id}`, queueLink: `${baseUrl(req)}/admin/support?category=callback` });
        setFlash(req, "success", `Call request ${t.ref} sent. You are #${pos} in the call queue. We expect to call you in ${lang} on the number ending ${fields.callbackLast4}, ${callQueue.whenText(callQueue.estimate(pos))}.`);
        res.redirect(`/support/${t._id}`);
    }));

    // Banner band karna (sirf is session ke liye)
    router.post("/announcements/:id/dismiss", (req, res) => {
        if (mongoose.isValidObjectId(req.params.id)) announcements.dismiss(req, String(req.params.id));
        if (req.get("x-requested-with") === "fetch") return res.json({ ok: true });
        res.redirect(safePath(req.body && req.body.next));
    });

    // ---------------- Admin ----------------
    const admin = [isLoggedIn, requireAdmin];

    router.get("/admin/support", ...admin, wrapAsync(async (req, res) => {
        const q = { status: String(req.query.status || ""), category: String(req.query.category || ""), q: String(req.query.q || "").slice(0, 80) };
        const page = Math.max(1, Math.min(200, parseInt(req.query.page, 10) || 1));
        const filter = adminFilter(q);
        const [tickets, total, byStatus, byCat] = await Promise.all([
            SupportTicket.find(filter).sort({ urgent: -1, lastMessageAt: 1 }).skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE)
                .select("ref userName userEmail category urgent subject bookingCode status unreadAdmin lastMessageAt createdAt callbackLang").lean(),
            SupportTicket.countDocuments(filter),
            SupportTicket.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]),
            SupportTicket.aggregate([{ $match: { status: { $ne: "resolved" } } }, { $group: { _id: "$category", n: { $sum: 1 } } }])
        ]);
        const counts = Object.fromEntries(byStatus.map(x => [x._id, x.n]));
        const catCounts = Object.fromEntries(byCat.map(x => [x._id, x.n]));
        res.render("admin/support.ejs", { alertStatus: alerts.status(), callsWaiting: await callQueue.waiting(),
            pageTitle: "Support requests", tickets, total, page, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)), q,
            counts, catCounts, CATEGORIES, STATUSES, CANNED, BULK_EMAIL_CAP
        });
    }));

    router.get("/admin/support/:id", ...admin, wrapAsync(async (req, res) => {
        idOr404(req.params.id);
        const t = await SupportTicket.findById(req.params.id).select("+callbackPhoneEnc");
        if (!t) throw new Expresserror("Support request not found", 404);
        if (t.unreadAdmin) { t.unreadAdmin = false; await t.save(); }
        let callPhone = null;
        try { callPhone = t.callbackPhoneEnc ? decrypt(t.callbackPhoneEnc) : null; } catch { callPhone = null; }
        const [booking, user, others] = await Promise.all([
            t.booking ? Booking.findById(t.booking).select("code status paymentStatus total checkIn checkOut snapshot cancel guestName").lean() : null,
            User.findById(t.user).select("username email disabled warnings createdAt").lean(),
            SupportTicket.find({ user: t.user, _id: { $ne: t._id } }).sort({ lastMessageAt: -1 }).limit(10).select("ref subject status").lean()
        ]);
        res.render("admin/ticket.ejs", { pageTitle: `${t.ref} · Support`, tk: t, booking, user, others, CATEGORIES, STATUSES, CANNED, CALL_LANGS: LANGS, callPhone, admin: true });
    }));

    router.post("/admin/support/:id/reply", ...admin, wrapAsync(async (req, res) => {
        idOr404(req.params.id);
        const { error, value } = parse(adminReplySchema, req.body);
        const back = `/admin/support/${req.params.id}`;
        if (error) { setFlash(req, "error", error.details[0].message); return res.redirect(back); }
        const body = clean(value.body);
        const update = { $set: { status: value.status, lastMessageAt: new Date(), unreadAdmin: false } };
        if (value.status === "resolved") update.$set.resolvedAt = new Date(); else update.$unset = { resolvedAt: 1 };
        if (body) { update.$push = { messages: { $each: [msg(req, "admin", body)], $slice: -MAX_MESSAGES } }; update.$set.unreadUser = true; }
        else if (value.status !== "resolved") { setFlash(req, "error", "Write a reply first"); return res.redirect(back); }
        const t = await SupportTicket.findOneAndUpdate({ _id: req.params.id }, update, { returnDocument: "after" }).lean();
        if (!t) throw new Expresserror("Support request not found", 404);
        if (body && t.userEmail) {
            sendMail({ to: t.userEmail, ...templates.supportReply(t, t.ref, body, `${baseUrl(req)}/support/${t._id}`) }).catch(e => console.error("[support mail]", e.message));
        }
        setFlash(req, "success", body ? `Reply sent to ${t.userName || "the user"}.` : `${t.ref} marked as solved.`);
        res.redirect(back);
    }));

    // Call ho gayi / nahi utha: ek click mein note + user ko site par khabar
    router.post("/admin/support/:id/called", ...admin, wrapAsync(async (req, res) => {
        idOr404(req.params.id);
        const back = `/admin/support/${req.params.id}`;
        const { error, value } = parse(calledSchema, req.body);
        if (error) { setFlash(req, "error", "Choose what happened on the call."); return res.redirect(back); }
        const now = new Date();
        const at = now.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
        const reached = value.outcome === "reached";
        const text = (reached ? `We called you on ${at}.` : `We tried to call you on ${at} but couldn't reach you. Reply here with a good time, or request a call again.`) + (value.note ? "\n\n" + clean(value.note) : "");
        const t = await SupportTicket.findOneAndUpdate({ _id: req.params.id, category: "callback" }, {
            $push: { messages: { $each: [msg(req, "admin", text)], $slice: -MAX_MESSAGES } },
            $set: { status: reached ? "resolved" : "answered", unreadUser: true, unreadAdmin: false, lastMessageAt: now, ...(reached ? { resolvedAt: now } : {}) }
        }, { returnDocument: "after" }).lean();
        if (!t) throw new Expresserror("Call request not found", 404);
        setFlash(req, "success", reached ? `${t.ref} marked as called and solved.` : `${t.ref}: noted that the user didn't answer.`);
        // Agla call request seedha kholo (line ka sabse purana)
        const next = await SupportTicket.findOne({ category: "callback", status: "open" }).sort({ _id: 1 }).select("_id").lean();
        res.redirect(next ? `/admin/support/${next._id}` : "/admin/support?category=callback");
    }));

    router.post("/admin/support/test-alert", ...admin, wrapAsync(async (req, res) => {
        const st = alerts.status();
        if (!st.telegram) { setFlash(req, "error", "Telegram is not set up yet. Add TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in Vercel, then redeploy."); return res.redirect("/admin/support"); }
        const r = await alerts.test(`${baseUrl(req)}/admin/support`);
        setFlash(req, r.ok ? "success" : "error", r.ok ? "Test alert sent. Check Telegram on your phone." : "Telegram did not accept the message. Check the bot token and chat id.");
        res.redirect("/admin/support");
    }));

    // Ek saath bahut saare tickets: chune hue (ids) ya filter se match hone wale SAARE (scope=all)
    router.post("/admin/support/bulk", ...admin, wrapAsync(async (req, res) => {
        const { error, value } = parse(bulkSchema, req.body);
        if (error) { setFlash(req, "error", error.details[0].message); return res.redirect("/admin/support"); }
        const backQs = new URLSearchParams({ status: value.status, category: value.category, q: value.q }).toString();
        const back = `/admin/support?${backQs}`;
        const fail = (m) => { setFlash(req, "error", m); res.redirect(back); };

        let filter;
        if (value.scope === "all") filter = adminFilter(value);
        else {
            const ids = [].concat(value.ids).filter(id => mongoose.isValidObjectId(id)).slice(0, BULK_MAX_IDS);
            if (!ids.length) return fail("Tick at least one request, or choose \"all matching\".");
            filter = { _id: { $in: ids } };
        }
        const body = clean(value.body);
        if (value.action !== "resolve" && body.length < 2) return fail("Write the reply that everyone will get.");

        const now = new Date();
        const update = { $set: { lastMessageAt: now, unreadAdmin: false } };
        if (value.action === "resolve") Object.assign(update.$set, { status: "resolved", resolvedAt: now });
        else {
            update.$push = { messages: { $each: [msg(req, "admin", body, true)], $slice: -MAX_MESSAGES } };
            Object.assign(update.$set, { unreadUser: true, status: value.action === "reply_resolve" ? "resolved" : "answered" });
            if (value.action === "reply_resolve") update.$set.resolvedAt = now;
        }
        // Email sirf pehle kuch logon ko (baaki ko site par badge dikh jayega)
        const emailTo = (value.notifyEmail && value.action !== "resolve")
            ? await SupportTicket.find(filter).sort({ urgent: -1, lastMessageAt: 1 }).limit(BULK_EMAIL_CAP).select("ref subject userEmail").lean() : [];

        const r = await SupportTicket.updateMany(filter, update);
        // Problem theek ho gayi: line mein lage call requests bhi band, user ko wahi jawab + note
        let closedCalls = 0;
        if (value.closeCallbacks && value.action !== "resolve") {
            const note = body + "\n\nWe are closing your call request because this has been fixed. If you still need a call, request one again or reply here.";
            const c = await SupportTicket.updateMany({ category: "callback", status: { $ne: "resolved" } }, {
                $push: { messages: { $each: [msg(req, "admin", note, true)], $slice: -MAX_MESSAGES } },
                $set: { status: "resolved", resolvedAt: now, unreadUser: true, unreadAdmin: false, lastMessageAt: now }
            });
            closedCalls = c.modifiedCount;
        }
        const link = `${baseUrl(req)}/support`;
        emailTo.filter(t => t.userEmail).forEach(t => {
            sendMail({ to: t.userEmail, ...templates.supportReply(t, t.ref, body, `${link}/${t._id}`) }).catch(e => console.error("[support mail]", e.message));
        });
        const n = r.modifiedCount;
        const what = value.action === "resolve" ? "marked as solved" : value.action === "reply_resolve" ? "replied to and marked as solved" : "replied to";
        setFlash(req, "success", `${n} request${n === 1 ? "" : "s"} ${what}.` + (closedCalls ? ` ${closedCalls} call request${closedCalls === 1 ? "" : "s"} closed with the same message.` : "") + (emailTo.length ? ` Email sent to ${emailTo.length}; everyone sees the reply on Stayora.` : ""));
        res.redirect(back);
    }));

    // ---------- Announcements (sabko ek saath, har page ke upar) ----------
    router.post("/admin/announcements", ...admin, wrapAsync(async (req, res) => {
        const { error, value } = parse(annSchema, req.body);
        if (error) { setFlash(req, "error", error.details[0].message); return res.redirect("/admin#announcements"); }
        await Announcement.create({
            title: value.title, body: value.body, audience: value.audience, level: value.level,
            endsAt: new Date(Date.now() + value.days * 86400000), createdBy: req.user._id
        });
        clearCache();
        setFlash(req, "success", `Announcement is live for ${Announcement.AUDIENCES[value.audience].toLowerCase()}.`);
        res.redirect("/admin#announcements");
    }));

    router.post("/admin/announcements/:id/toggle", ...admin, wrapAsync(async (req, res) => {
        if (!mongoose.isValidObjectId(req.params.id)) throw new Expresserror("Announcement not found", 404);
        const a = await Announcement.findById(req.params.id);
        if (!a) throw new Expresserror("Announcement not found", 404);
        a.active = !a.active;
        if (a.active && a.endsAt < new Date()) a.endsAt = new Date(Date.now() + 86400000);   // purana tha to 1 din aur
        await a.save();
        clearCache();
        setFlash(req, "success", a.active ? "Announcement is showing again." : "Announcement stopped.");
        res.redirect("/admin#announcements");
    }));

    return router;
};

module.exports.CANNED = CANNED;
module.exports.adminFilter = adminFilter;
