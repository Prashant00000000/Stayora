// Help & support: user seedha Stayora (admin) ko likhe, admin jawab de, aur ek saath hazaaron logon ko bhi.
//  - User:  /support (mere tickets), /support/new, /support/:id (baatcheet, har kuch second mein naye message),
//           reopen, screenshot, "Call me", cancel, and remove finished requests from the own list
//  - Admin: /admin/support (queue + numbers + filters + bulk reply), /admin/support/:id (reply, status, priority,
//           assign, internal notes, escalate, resolve with a written resolution, close, delete, refund check), announcements
// Lakh log ek hi problem likhein to: ek user + booking + category par ek hi khula ticket (dobara likhna usi mein judta hai),
// admin filter karke "sab matching tickets ko reply" karta hai (ek updateMany), aur upar banner laga deta hai.
// Har jagah owner check server par hota hai: dusre ka ticket 404, admin ke routes requireAdmin ke peeche.
const express = require("express");
const mongoose = require("mongoose");
const Joi = require("joi");
const SupportTicket = require("../Models/supportTicket.js");
const Announcement = require("../Models/announcement.js");
const Payment = require("../Models/payment.js");
const announcements = require("../services/announcements.js");
const { clearCache } = require("../utils/cache.js");
const { escRx } = require("../utils/search.js");
const { sendMail, templates } = require("../utils/mailer.js");
const helpbot = require("../services/helpbot.js");
const { normalizePhone } = require("../utils/sms.js");
const { encrypt, decrypt } = require("../utils/crypto.js");
const alerts = require("../services/adminAlerts.js");
const callQueue = require("../services/callQueue.js");
const sla = require("../services/supportSla.js");
const refunds = require("../services/refunds.js");
const refundParts = require("../services/refundParts.js");
const { notify } = require("../services/notify.js");
const { uploadScreenshot, removeFiles } = require("../utils/upload.js");
const { persistFiles, removeStored, cloudOn } = require("../utils/storage.js");
const Notification = require("../Models/notification.js");
const security = require("../services/security.js");
const pricing = require("../utils/pricing.js");

const { CATEGORIES, URGENT, STATUSES, USER_STATUSES, ACTIVE, DONE, TONE, PRIORITIES, PRIORITY_OF, MAX_MESSAGES, LANGS } = SupportTicket;
const FORM_CATEGORIES = Object.fromEntries(Object.entries(CATEGORIES).filter(([k]) => k !== "callback"));   // "Call me" ka apna form hai
const MAX_OPEN_PER_USER = 5;
const BULK_MAX_IDS = 500;
const BULK_EMAIL_CAP = 25;      // Gmail din mein ~500 email hi bhejta hai; baaki ko site par badge + banner dikhta hai
const PAGE_SIZE = 50;
const ADMIN_SET = ["open", "assigned", "in_progress", "waiting_user", "waiting_provider", "escalated"];   // admin can pick these directly
const attachOk = () => cloudOn() || !process.env.VERCEL;   // screenshots only where they can be stored and shown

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
// "answered" is the old name for waiting_user (still accepted); "resolved" here needs the reply as the resolution
const adminReplySchema = Joi.object({ body: Joi.string().trim().allow("").max(2000).default(""), status: Joi.string().valid(...ADMIN_SET, "answered", "resolved").default("waiting_user") });
const updateSchema = Joi.object({
    status: Joi.string().valid(...ADMIN_SET, "closed").allow("").default(""),
    priority: Joi.string().valid(...Object.keys(PRIORITIES)).allow("").default(""),
    assign: Joi.string().allow("").max(40).default("")      // "me", "none" or an admin's id
});
const noteSchema = Joi.object({ body: Joi.string().trim().min(2).max(2000).required().messages({ "string.min": "Write the note first", "string.empty": "Write the note first", "any.required": "Write the note first" }) });
const resolveSchema = Joi.object({ resolution: Joi.string().trim().min(10).max(1000).required().messages({ "string.min": "Write what was done to solve it (at least 10 characters)", "string.empty": "Write what was done to solve it", "any.required": "Write what was done to solve it" }) });
const targetSchema = Joi.object(Object.fromEntries(Object.keys(sla.DEFAULT_TARGETS).map(k => [k, Joi.number().integer().min(1).max(720).required()])));
const bulkSchema = Joi.object({
    ids: Joi.alternatives().try(Joi.array().items(Joi.string()), Joi.string()).default([]),
    scope: Joi.string().valid("selected", "all").default("selected"),
    action: Joi.string().valid("reply", "reply_resolve", "resolve", "close", "delete").required(),
    body: Joi.string().trim().allow("").max(2000).default(""),
    notifyEmail: Joi.any().optional(),
    closeCallbacks: Joi.any().optional(),
    // filters (scope=all)
    status: Joi.string().allow("").default(""),
    category: Joi.string().allow("").default(""),
    priority: Joi.string().allow("").default(""),
    assigned: Joi.string().allow("").max(40).default(""),
    q: Joi.string().allow("").max(80).default("")
});
const annSchema = Joi.object({
    title: Joi.string().trim().min(3).max(100).required().messages({ "string.min": "Title: at least 3 characters", "string.empty": "Write a title", "any.required": "Write a title" }),
    body: Joi.string().trim().allow("").max(600).default(""),
    audience: Joi.string().valid(...Object.keys(Announcement.AUDIENCES)).default("all"),
    level: Joi.string().valid(...Object.keys(Announcement.LEVELS)).default("info"),
    days: Joi.number().integer().min(1).max(30).default(3)
});

// Admin ke ready jawab (form mein ek click se bhar jaate hain). No promises about days: the refund page shows
// what the payment provider says.
const CANNED = [
    { label: "Refund with the provider", text: "We checked your refund with our payment provider. You can see its latest status and reference number on your Refunds page. If your bank doesn't show it after the time mentioned there, reply here with a bank statement screenshot (hide your card number) and we will raise it with the provider." },
    { label: "Payment failed, not charged", text: "Your payment did not go through, so the booking was not confirmed. If money was taken from your account, please reply with the date, amount and a screenshot of the bank message (hide your card number), and we will check it with our payment provider." },
    { label: "Outage fixed", text: "The problem that stopped bookings is now fixed. Please try again. If it still does not work, reply here and tell us what you see on the screen." },
    { label: "We are looking into it", text: "Thank you for telling us. We are looking into this and will reply here as soon as we have an update." },
    { label: "Need booking code", text: "Please reply with your booking code (it starts with STY-, you can find it on your e-ticket) so we can check this for you." }
];

function adminFilter(src, extra = {}) {
    const f = {};
    if (STATUSES[src.status]) f.status = src.status;
    else if (src.status === "all") { /* everything */ }
    else if (src.status === "done") f.status = { $in: DONE };
    else if (src.status === "overdue" && extra.overdue) Object.assign(f, extra.overdue);
    else f.status = { $in: ACTIVE };          // "active" or empty
    if (CATEGORIES[src.category]) f.category = src.category;
    else if (src.category === "urgent") f.urgent = true;
    if (PRIORITIES[src.priority]) f.priority = src.priority;
    if (src.assigned === "none") f.assignedTo = null;
    else if (src.assigned && mongoose.isValidObjectId(src.assigned)) f.assignedTo = src.assigned;
    const q = String(src.q || "").trim().slice(0, 80);
    if (q) {
        const rx = new RegExp(escRx(q), "i");
        f.$and = [{ $or: [{ ref: rx }, { subject: rx }, { userName: rx }, { userEmail: rx }, { bookingCode: rx }] }];
    }
    return f;
}

module.exports = function ({ User, Listing, Booking, wrapAsync, Expresserror, isLoggedIn, requireAdmin, requirePermission, setFlash, makeLimiter, safePath }) {
    const router = express.Router();
    const createLimiter = makeLimiter(10, 60 * 60 * 1000);     // ek ghante mein 10 naye ticket / IP (college/office Wi-Fi share one IP; each user also has MAX_OPEN_PER_USER)
    const replyLimiter = makeLimiter(30, 10 * 60 * 1000);
    const pollLimiter = makeLimiter(240, 10 * 60 * 1000);
    const parse = (schema, src) => schema.validate(src, { abortEarly: true, stripUnknown: true });
    const idOr404 = (id) => { if (!mongoose.isValidObjectId(id)) throw new Expresserror("Support request not found", 404); };
    const msg = (req, from, body, extra = {}) => ({ from, author: req.user._id, authorName: from === "admin" ? "Stayora support" : (req.user.name || req.user.username), body, at: new Date(), ...extra });
    const sysMsg = (body) => ({ from: "admin", authorName: "Stayora", system: true, body, at: new Date() });

    // User ki booking (guest ya host); kisi aur ki booking ho to null
    async function myBooking(req, id) {
        if (!id || !mongoose.isValidObjectId(id)) return null;
        const b = await Booking.findById(id).select("code guest host snapshot checkIn checkOut status paymentStatus total createdAt cancel checkedInAt holdExpiresAt").lean();
        if (!b) return null;
        const uid = String(req.user._id);
        return (String(b.guest) === uid || (b.host && String(b.host) === uid)) ? (await refundParts.attach([b]))[0] : null;
    }

    // Admin ko email (agar SUPPORT_NOTIFY_EMAIL set hai) — sirf naye ticket par
    async function notifyAdmin(req, t) {
        const to = process.env.SUPPORT_NOTIFY_EMAIL;
        if (!to) return;
        await sendMail({ to, ...templates.supportNew(t, t.ref, CATEGORIES[t.category], `${baseUrl(req)}/admin/support/${t._id}`) })
            .catch(e => console.error("[support mail]", e.message));
    }

    // How urgent: from the category, raised when money is stuck or the guest is at the door
    function priorityFor(category, booking) {
        let p = PRIORITY_OF[category] || "normal";
        if (booking) {
            const c = booking.cancel || {};
            if (category === "refund" && ["failed", "attention"].includes(c.refundStatus)) p = "urgent";
            const soon = booking.status === "confirmed" && +new Date(booking.checkIn) - +pricing.todayIST() <= 2 * 86400000 && new Date(booking.checkOut) > pricing.todayIST();
            if (["listing", "host", "booking"].includes(category) && soon) p = "urgent";   // e.g. property unavailable right before / during the stay
        }
        return p;
    }

    // A screenshot that came with the form, stored like listing photos. Returns { url } or { error }.
    async function screenshotOf(req) {
        if (req.uploadError) return { error: req.uploadError };
        if (!req.file) return {};
        if (!attachOk()) { removeFiles([req.file]); return { error: "Screenshots can't be uploaded right now. Please describe the problem in words." }; }
        try { const [url] = await persistFiles([req.file]); return { url }; }
        catch (e) { return { error: "The screenshot could not be uploaded. Please try again." }; }
    }

    // New request, or add to the open one about the same thing. Used by the form, refunds and booking pages.
    async function openTicket(req, { category, subject, body, booking, attachment }) {
        const m = msg(req, "user", body, attachment ? { attachment } : {});
        const same = await SupportTicket.findOne({ user: req.user._id, category, booking: booking ? booking._id : null, status: { $in: ACTIVE } }).select("_id").lean();
        if (same) {
            await SupportTicket.updateOne({ _id: same._id }, {
                $push: { messages: { $each: [m], $slice: -MAX_MESSAGES } },
                $set: { status: "open", unreadAdmin: true, lastMessageAt: new Date() }
            });
            return { id: same._id, merged: true };
        }
        const open = await SupportTicket.countDocuments({ user: req.user._id, status: { $in: ACTIVE } });
        if (open >= MAX_OPEN_PER_USER) return { error: `You already have ${open} open requests. Please reply in one of them, or mark solved ones as solved.` };
        const priority = priorityFor(category, booking);
        const t = await SupportTicket.create({
            user: req.user._id, userName: req.user.username, userEmail: req.user.email,
            category, priority, urgent: ["urgent", "high"].includes(priority), subject: clean(subject).slice(0, 120),
            booking: booking ? booking._id : undefined, bookingCode: booking ? booking.code : undefined,
            messages: [m]
        });
        await notifyAdmin(req, t);
        await notify(req.user._id, `support:${t._id}:created`, { kind: "support", title: "Support request received", body: `${t.ref}: ${t.subject}`, link: `/support/${t._id}` });
        if (t.userEmail) await sendMail({ to: t.userEmail, ...templates.supportCreated(t, `${baseUrl(req)}/support/${t._id}`) }).catch(e => console.error("[support mail]", e.message));
        return { id: t._id, ticket: t };
    }

    // ---------------- User ----------------
    router.get("/support", isLoggedIn, wrapAsync(async (req, res) => {
        const tickets = await SupportTicket.find({ user: req.user._id, hiddenByUser: { $ne: true } }).sort({ lastMessageAt: -1 }).limit(100)
            .select("ref category subject status unreadUser lastMessageAt bookingCode urgent priority callbackLast4 callbackLang").lean();
        const waitingNow = await callQueue.waiting();
        // A call request that is still open is shown instead of an empty form, so nobody has to guess what happens to it
        const myCall = tickets.find(t => t.category === "callback" && ACTIVE.includes(t.status)) || null;
        const myPos = myCall ? await callQueue.positionOf(myCall) : null;
        res.render("support/list.ejs", {
            callInfo: { waiting: waitingNow, busy: waitingNow >= callQueue.BUSY_AT(), hours: callQueue.hoursText(), when: callQueue.whenText(callQueue.estimate(waitingNow + 1)) },
            myCall: myCall && { id: String(myCall._id), ref: myCall.ref, last4: myCall.callbackLast4, lang: LANGS[myCall.callbackLang] || "English", pos: myPos, when: myPos ? callQueue.whenText(callQueue.estimate(myPos)) : "" },
            openTickets: tickets.filter(t => ACTIVE.includes(t.status)), doneTickets: tickets.filter(t => DONE.includes(t.status)),
            pageTitle: "Help & support", tickets, CATEGORIES, STATUSES: USER_STATUSES, TONE, CALL_LANGS: LANGS, INTENTS: helpbot.INTENTS,
            phoneLast4: req.user.phoneVerified ? (req.user.phoneLast4 || "") : ""
        });
    }));

    router.get("/support/new", isLoggedIn, wrapAsync(async (req, res) => {
        const [booking, recent] = await Promise.all([
            myBooking(req, req.query.booking),
            Booking.find({ $or: [{ guest: req.user._id }, { host: req.user._id }], status: { $in: ["pending_payment", "confirmed", "cancelled"] } })
                .sort({ createdAt: -1 }).limit(20).select("code snapshot checkIn").lean()
        ]);
        const category = FORM_CATEGORIES[req.query.category] ? req.query.category : "";
        const ctx = booking ? { stage: pricing.stageOf(booking), refund: booking.cancel && booking.cancel.at ? refunds.explain(booking) : null, isGuest: String(booking.guest) === String(req.user._id) } : null;
        res.render("support/new.ejs", { pageTitle: "Contact Stayora support", booking, ctx, recent, category, CATEGORIES: FORM_CATEGORIES, URGENT, values: {}, attachOk: attachOk() });
    }));

    router.post("/support", isLoggedIn, createLimiter, uploadScreenshot, wrapAsync(async (req, res) => {
        const { error, value } = parse(newSchema, req.body);
        const again = (m) => { if (req.file) removeFiles([req.file]); setFlash(req, "error", m); res.redirect("/support/new" + (req.body && mongoose.isValidObjectId(req.body.booking) ? `?booking=${req.body.booking}` : "")); };
        if (error) return again(error.details[0].message);
        const body = clean(value.body);
        if (body.length < 2) return again("Write a message first");
        let booking = null;
        if (value.booking) {
            booking = await myBooking(req, value.booking);
            if (!booking) return again("That booking was not found in your account.");
        }
        const shot = await screenshotOf(req);
        if (shot.error) return again(shot.error);
        const r = await openTicket(req, { category: value.category, subject: value.subject, body, booking, attachment: shot.url });
        if (r.error) return again(r.error);
        if (r.merged) {
            setFlash(req, "success", "You already have an open request about this, so we added your message to it.");
            return res.redirect(`/support/${r.id}`);
        }
        const t = r.ticket;
        setFlash(req, "success", `Request ${t.ref} sent. Stayora support will reply here${t.urgent ? " (money and safety problems are answered first)" : ""}.`);
        res.redirect(`/support/${t._id}`);
    }));

    async function ownTicket(req) {
        idOr404(req.params.id);
        const t = await SupportTicket.findOne({ _id: req.params.id, user: req.user._id });
        if (!t) throw new Expresserror("Support request not found", 404);
        return t;
    }

    // Messages for the page (and for the 10-second refresh). Internal notes never leave the admin side.
    const view = (t) => ({
        status: t.status, label: USER_STATUSES[t.status] || t.status, tone: TONE[t.status] || "warn",
        seenByStayora: t.adminReadAt ? new Date(t.adminReadAt).toISOString() : null,
        count: t.messages.length, done: DONE.includes(t.status),
        messages: t.messages.map(m => ({ from: m.from, name: m.from === "admin" ? (m.system ? "Stayora" : "Stayora support") : "You", body: m.body, at: new Date(m.at).toISOString(), system: !!m.system, attachment: m.attachment || null }))
    });

    router.get("/support/:id", isLoggedIn, wrapAsync(async (req, res) => {
        const t = await ownTicket(req);
        await SupportTicket.updateOne({ _id: t._id }, { $set: { unreadUser: false, userReadAt: new Date() } });
        const pos = await callQueue.positionOf(t);
        const queue = pos ? { pos, when: callQueue.whenText(callQueue.estimate(pos)), hours: callQueue.hoursText() } : null;
        const booking = t.booking ? await myBooking(req, t.booking) : null;
        res.render("support/thread.ejs", { queue, pageTitle: `${t.ref} · Support`, tk: t, live: view(t), booking, refundInfo: booking && booking.cancel && booking.cancel.at ? refunds.explain(booking) : null,
            CATEGORIES, STATUSES: USER_STATUSES, TONE, admin: false, online: callQueue.isOpenNow(), hours: callQueue.hoursText(), attachOk: attachOk() });
    }));

    // Live refresh (polling): the page asks every few seconds while it is open
    router.get("/support/:id/live", isLoggedIn, pollLimiter, wrapAsync(async (req, res) => {
        res.set("Cache-Control", "no-store");
        idOr404(req.params.id);
        const t = await SupportTicket.findOneAndUpdate({ _id: req.params.id, user: req.user._id }, { $set: { unreadUser: false, userReadAt: new Date() } }, { returnDocument: "after" }).lean();
        if (!t) return res.status(404).json({ ok: false });
        res.json({ ok: true, ...view(t), online: callQueue.isOpenNow() });
    }));

    router.post("/support/:id/reply", isLoggedIn, replyLimiter, uploadScreenshot, wrapAsync(async (req, res) => {
        const t = await ownTicket(req);
        const back = `/support/${t._id}`;
        const fail = (m) => { if (req.file) removeFiles([req.file]); setFlash(req, "error", m); res.redirect(back); };
        if (t.status === "closed") return fail("This request is closed. Please open a new request.");
        const { error, value } = parse(replySchema, req.body);
        const body = error ? "" : clean(value.body);
        if (!body || body.length < 2) return fail(error ? error.details[0].message : "Write a message first");
        const shot = await screenshotOf(req);
        if (shot.error) return fail(shot.error);
        const reopening = t.status === "resolved";
        const upd = {
            $push: { messages: { $each: [msg(req, "user", body, shot.url ? { attachment: shot.url } : {})], $slice: -MAX_MESSAGES } },
            $set: { status: t.assignedTo && !reopening ? "in_progress" : "open", unreadAdmin: true, lastMessageAt: new Date(), userReadAt: new Date(), hiddenByUser: false },
            $unset: { resolvedAt: 1 }
        };
        if (reopening) upd.$inc = { reopenCount: 1 };
        await SupportTicket.updateOne({ _id: t._id }, upd);
        if (reopening) await sla.tellUser({ ...t.toObject(), status: "open" }, "reopened");
        res.redirect(`${back}#last`);
    }));

    // "My problem is solved"
    router.post("/support/:id/resolve", isLoggedIn, wrapAsync(async (req, res) => {
        const t = await ownTicket(req);
        if (DONE.includes(t.status)) return res.redirect(`/support/${t._id}`);
        await SupportTicket.updateOne({ _id: t._id, status: { $in: ACTIVE } }, { $set: { status: "resolved", resolvedAt: new Date(), unreadAdmin: false, resolution: "The user marked it as solved." } });
        setFlash(req, "success", "Marked as solved. Thank you! If the problem comes back, press \"Not solved, reopen\".");
        res.redirect(`/support/${t._id}`);
    }));

    // "I don't need this any more": cancels a call request or takes a message back. It leaves Stayora's queue at once.
    router.post("/support/:id/cancel", isLoggedIn, wrapAsync(async (req, res) => {
        const t = await ownTicket(req);
        const call = t.category === "callback", now = new Date();
        const upd = await SupportTicket.findOneAndUpdate({ _id: t._id, status: { $in: ACTIVE } }, {
            $set: { status: "closed", resolvedAt: now, lastMessageAt: now, unreadAdmin: false, unreadUser: false, resolution: call ? "The user cancelled the call." : "The user cancelled this request." },
            $push: { messages: { $each: [sysMsg(call ? "This call request was cancelled. Stayora will not call." : "This request was cancelled by the person who sent it.")], $slice: -MAX_MESSAGES } }
        }).select("_id").lean();
        setFlash(req, upd ? "success" : "error", !upd ? "This request is already finished." : call ? "Call request cancelled. We will not call you." : `Request ${t.ref} cancelled.`);
        res.redirect("/support#requests");
    }));

    // Remove finished requests from the user's own list. The conversation stays with Stayora (refunds, safety) until an admin deletes it.
    router.post("/support/remove-finished", isLoggedIn, wrapAsync(async (req, res) => {
        const r = await SupportTicket.updateMany({ user: req.user._id, status: { $in: DONE }, hiddenByUser: { $ne: true } }, { $set: { hiddenByUser: true, unreadUser: false } });
        setFlash(req, "success", r.modifiedCount ? "Finished requests removed from your list." : "There was nothing to remove.");
        res.redirect("/support#requests");
    }));

    router.post("/support/:id/remove", isLoggedIn, wrapAsync(async (req, res) => {
        const t = await ownTicket(req);
        const r = await SupportTicket.updateOne({ _id: t._id, status: { $in: DONE } }, { $set: { hiddenByUser: true, unreadUser: false } });
        if (!r.matchedCount) { setFlash(req, "error", "This request is still open. Cancel it or mark it as solved first."); return res.redirect(`/support/${t._id}`); }
        setFlash(req, "success", `${t.ref} removed from your list.`);
        res.redirect("/support#requests");
    }));

    // "Not solved, reopen": only a solved request (a closed one needs a new request), or a call we couldn't connect
    router.post("/support/:id/reopen", isLoggedIn, replyLimiter, wrapAsync(async (req, res) => {
        const t = await ownTicket(req);
        const missedCall = t.category === "callback" && t.status === "waiting_user";
        if (t.status !== "resolved" && !missedCall) { setFlash(req, "error", t.status === "closed" ? "This request is closed. Please open a new request." : "This request is already open."); return res.redirect(`/support/${t._id}`); }
        const why = clean((req.body && typeof req.body.body === "string" ? req.body.body : "").slice(0, 2000));
        const now = new Date();
        const upd = await SupportTicket.findOneAndUpdate({ _id: t._id, status: t.status }, {
            $set: { status: "open", unreadAdmin: true, lastMessageAt: now, hiddenByUser: false }, $unset: { resolvedAt: 1 }, $inc: { reopenCount: missedCall ? 0 : 1 },
            $push: { messages: { $each: [msg(req, "user", why.length >= 2 ? why : t.category === "callback" ? "Please call me again." : "The problem is not solved yet. I reopened this request.")], $slice: -MAX_MESSAGES } }
        }, { returnDocument: "after" }).lean();
        if (upd && !missedCall) await sla.tellUser(upd, "reopened");
        setFlash(req, "success", t.category === "callback" ? "You are back in the call queue. We will call you again." : "Request reopened. Our team will look at it again.");
        res.redirect(`/support/${t._id}#last`);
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

        const same = await SupportTicket.findOne({ user: req.user._id, category: "callback", status: { $in: ACTIVE } }).select("_id").lean();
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
            user: req.user._id, userName: req.user.username, userEmail: req.user.email, category: "callback", urgent: true, priority: "urgent",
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
    const admin = [isLoggedIn, requireAdmin, requirePermission("support.handle")];
    const annAdmin = [isLoggedIn, requireAdmin, requirePermission("announcements.manage")];

    const whoFilter = (req, v) => String(v || "") === "me" ? String(req.user._id) : String(v || "");
    // Where to go after an action: the list the admin came from, or the given page. Only support pages.
    const listOr = (req, other) => { const n = safePath(req.body && req.body.next); return /^\/admin\/support(\?|$)/.test(n) ? n : other; };

    router.get("/admin/support", ...admin, wrapAsync(async (req, res) => {
        await sla.sweep().catch(e => console.error("[support sweep]", e.message));
        const q = { status: String(req.query.status || ""), category: String(req.query.category || ""), priority: String(req.query.priority || ""), assigned: whoFilter(req, req.query.assigned), q: String(req.query.q || "").slice(0, 80) };
        const page = Math.max(1, Math.min(200, parseInt(req.query.page, 10) || 1));
        const targets = await sla.targets();
        const filter = adminFilter(q, { overdue: sla.overdueFilter(targets) });
        const [tickets, total, byStatus, byCat, stats, admins] = await Promise.all([
            SupportTicket.find(filter).sort(["all", "done", ...DONE].includes(q.status) ? { lastMessageAt: -1 } : { urgent: -1, lastMessageAt: 1 }).skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE)
                .select("ref userName userEmail category urgent priority subject bookingCode status unreadAdmin lastMessageAt createdAt callbackLang assignedName").lean(),
            SupportTicket.countDocuments(filter),
            SupportTicket.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]),
            SupportTicket.aggregate([{ $match: { status: { $in: ACTIVE } } }, { $group: { _id: "$category", n: { $sum: 1 } } }]),
            sla.stats(),
            User.find({ role: "admin" }).select("username").limit(50).lean()
        ]);
        const counts = Object.fromEntries(byStatus.map(x => [x._id, x.n]));
        const catCounts = Object.fromEntries(byCat.map(x => [x._id, x.n]));
        res.render("admin/support.ejs", { alertStatus: alerts.status(), callsWaiting: await callQueue.waiting(),
            pageTitle: "Support requests", tickets, total, page, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)), q: { ...q, assigned: String(req.query.assigned || "") },
            doneCount: DONE.reduce((n, s) => n + (counts[s] || 0), 0), DONE, counts, catCounts, CATEGORIES, STATUSES, PRIORITIES, TONE, CANNED, BULK_EMAIL_CAP, stats, admins
        });
    }));

    router.post("/admin/support/targets", ...admin, wrapAsync(async (req, res) => {
        const { error, value } = parse(targetSchema, req.body);
        if (error) { setFlash(req, "error", "Each target must be a whole number of hours from 1 to 720."); return res.redirect("/admin/support#targets"); }
        await sla.setTargets(value, req.user._id);
        setFlash(req, "success", "Response targets saved. Requests waiting longer than these are escalated.");
        res.redirect("/admin/support#targets");
    }));

    async function adminTicket(id, extra = "") {
        idOr404(id);
        const t = await SupportTicket.findById(id).select("+notes" + extra);
        if (!t) throw new Expresserror("Support request not found", 404);
        return t;
    }

    router.get("/admin/support/:id", ...admin, wrapAsync(async (req, res) => {
        const t = await adminTicket(req.params.id, " +callbackPhoneEnc");
        await SupportTicket.updateOne({ _id: t._id }, { $set: { unreadAdmin: false, adminReadAt: new Date() } });
        let callPhone = null;
        try { callPhone = t.callbackPhoneEnc ? decrypt(t.callbackPhoneEnc) : null; } catch { callPhone = null; }
        const [booking, user, others, admins] = await Promise.all([
            t.booking ? Booking.findById(t.booking).select("code status paymentStatus total checkIn checkOut snapshot cancel guestName payment createdAt").lean() : null,
            User.findById(t.user).select("username email disabled warnings createdAt").lean(),
            SupportTicket.find({ user: t.user, _id: { $ne: t._id } }).sort({ lastMessageAt: -1 }).limit(10).select("ref subject status").lean(),
            User.find({ role: "admin" }).select("username").limit(50).lean()
        ]);
        await refundParts.attach([booking]);
        const pay = booking && booking.payment ? await Payment.findById(booking.payment).select("provider providerPaymentId providerOrderId amount method brand last4 status failureReason createdAt refunds").lean() : null;
        res.render("admin/ticket.ejs", { pageTitle: `${t.ref} · Support`, tk: t, booking, pay, refundInfo: booking && booking.cancel && booking.cancel.at ? refunds.explain(booking) : null,
            user, others, admins, CATEGORIES, STATUSES, PRIORITIES, TONE, ADMIN_SET, CANNED, CALL_LANGS: LANGS, callPhone, admin: true });
    }));

    router.post("/admin/support/:id/reply", ...admin, wrapAsync(async (req, res) => {
        idOr404(req.params.id);
        const { error, value } = parse(adminReplySchema, req.body);
        const back = `/admin/support/${req.params.id}`;
        if (error) { setFlash(req, "error", error.details[0].message); return res.redirect(back); }
        const body = clean(value.body);
        if (!body) { setFlash(req, "error", "Write a reply first"); return res.redirect(back); }
        if (value.status === "resolved" && body.length < 10) { setFlash(req, "error", "To mark it solved, write what was done (at least 10 characters)."); return res.redirect(back); }
        const now = new Date();
        const m = msg(req, "admin", body);
        const update = { $set: { status: value.status, lastMessageAt: now, unreadAdmin: false, unreadUser: true, adminReadAt: now }, $push: { messages: { $each: [m], $slice: -MAX_MESSAGES } } };
        if (value.status === "resolved") Object.assign(update.$set, { resolvedAt: now, resolution: body }); else update.$unset = { resolvedAt: 1 };
        update.$set.hiddenByUser = false;
        const before = await SupportTicket.findOneAndUpdate({ _id: req.params.id, status: { $ne: "closed" } }, update).select("firstResponseAt").lean();
        if (!before) {
            if (!await SupportTicket.exists({ _id: req.params.id })) throw new Expresserror("Support request not found", 404);
            setFlash(req, "error", "This request is closed. Reopen it first if you want to reply.");
            return res.redirect(back);
        }
        if (!before.firstResponseAt) await SupportTicket.updateOne({ _id: req.params.id, firstResponseAt: null }, { $set: { firstResponseAt: now } });
        const t = await SupportTicket.findById(req.params.id).lean();
        // Solved: one "solved" email with the resolution (not a reply email as well)
        const fresh = value.status !== "resolved" && await notify(t.user, `support:${t._id}:reply:${now.getTime()}`, { kind: "support", title: "Stayora support replied", body: `${t.ref}: ${body.slice(0, 120)}`, link: `/support/${t._id}` });
        if (fresh && t.userEmail) await sendMail({ to: t.userEmail, ...templates.supportReply(t, t.ref, body, `${baseUrl(req)}/support/${t._id}`) }).catch(e => console.error("[support mail]", e.message));
        if (value.status === "resolved") await sla.tellUser(t, "resolved", body);
        setFlash(req, "success", `Reply sent to ${t.userName || "the user"}.`);
        res.redirect(back);
    }));

    // Close: finished without an answer (spam, a mistake, already handled). The user sees it in the conversation and as a notification.
    async function closeMany(req, filter) {
        const now = new Date();
        const list = await SupportTicket.find({ $and: [filter, { status: { $in: ACTIVE } }] }).limit(BULK_MAX_IDS).select("ref subject user category").lean();
        let n = 0;
        for (const t of list) {
            const r = await SupportTicket.updateOne({ _id: t._id, status: { $in: ACTIVE } }, {
                $set: { status: "closed", resolvedAt: now, lastMessageAt: now, resolution: "Closed by Stayora support.", unreadAdmin: false, unreadUser: true },
                $push: {
                    messages: { $each: [sysMsg(t.category === "callback" ? "This call request was closed. If you still need a call, please request one again." : "This request was closed. If you still need help, please open a new request.")], $slice: -MAX_MESSAGES },
                    notes: { author: req.user._id, authorName: req.user.username, body: "Closed without a reply", at: now }
                }
            });
            if (!r.modifiedCount) continue;
            n++;
            await notify(t.user, `support:${t._id}:closed:${now.getTime()}`, { kind: "support", title: "Support request closed", body: `${t.ref}: ${t.subject}`, link: `/support/${t._id}` });
        }
        return n;
    }
    async function closeOne(req, res, t, back) {
        const n = await closeMany(req, { _id: t._id });
        setFlash(req, n ? "success" : "error", n ? `${t.ref} closed. It is now under Finished.` : "This request is already finished.");
        res.redirect(back);
    }
    router.post("/admin/support/:id/close", ...admin, wrapAsync(async (req, res) => {
        const t = await adminTicket(req.params.id);
        await closeOne(req, res, t, listOr(req, `/admin/support/${t._id}`));
    }));

    // Delete forever: only finished requests, so an unanswered problem can't vanish. Also removes its screenshots and
    // notifications. The security log keeps who deleted which reference (never the text).
    async function deleteMany(req, filter) {
        const list = await SupportTicket.find({ $and: [filter, { status: { $in: DONE } }] }).limit(BULK_MAX_IDS).select("ref category messages.attachment").lean();
        let n = 0;
        for (const t of list) {
            const r = await SupportTicket.deleteOne({ _id: t._id, status: { $in: DONE } });
            if (!r.deletedCount) continue;
            n++;
            security.log(req, "admin_action", { user: req.user, meta: { action: "support request deleted", ref: t.ref, category: t.category } });
            await Notification.deleteMany({ link: `/support/${t._id}` });
            const files = (t.messages || []).map(m => m.attachment).filter(Boolean);
            if (files.length) await removeStored(files).catch(e => console.error("[support delete]", e.message));
        }
        return n;
    }
    router.post("/admin/support/:id/delete", ...admin, wrapAsync(async (req, res) => {
        const t = await adminTicket(req.params.id);
        if (!await deleteMany(req, { _id: t._id })) {
            setFlash(req, "error", "This request is still open. Solve or close it first, then you can delete it.");
            return res.redirect(`/admin/support/${t._id}`);
        }
        setFlash(req, "success", `${t.ref} deleted.`);
        res.redirect(listOr(req, "/admin/support?status=done"));
    }));

    // Status / priority / who handles it
    router.post("/admin/support/:id/update", ...admin, wrapAsync(async (req, res) => {
        const t = await adminTicket(req.params.id);
        const back = `/admin/support/${t._id}`;
        const { error, value } = parse(updateSchema, req.body);
        if (error) { setFlash(req, "error", "Choose a valid status, priority or person."); return res.redirect(back); }
        const set = {}, unset = {}, notes = [];
        const closing = value.status === "closed" && t.status !== "closed";
        if (value.priority && value.priority !== t.priority) { set.priority = value.priority; set.urgent = ["urgent", "high"].includes(value.priority); notes.push(`priority ${PRIORITIES[value.priority]}`); }
        if (value.assign) {
            if (value.assign === "none") { unset.assignedTo = 1; unset.assignedName = 1; notes.push("unassigned"); }
            else {
                const id = value.assign === "me" ? req.user._id : value.assign;
                const who = mongoose.isValidObjectId(id) ? await User.findOne({ _id: id, role: "admin" }).select("username").lean() : null;
                if (!who) { setFlash(req, "error", "You can only assign requests to an admin."); return res.redirect(back); }
                set.assignedTo = who._id; set.assignedName = who.username; notes.push(`assigned to ${who.username}`);
                if (!value.status && t.status === "open") set.status = "assigned";
            }
        }
        if (value.status && value.status !== t.status && !closing) {
            set.status = value.status; notes.push(`status ${STATUSES[value.status]}`);
            if (value.status === "escalated") { set.escalatedAt = new Date(); set.urgent = true; }
            if (DONE.includes(t.status)) { unset.resolvedAt = 1; unset.resolution = 1; set.hiddenByUser = false; set.lastMessageAt = new Date(); }   // open again
        }
        if (!notes.length && closing) return closeOne(req, res, t, back);
        if (!notes.length) { setFlash(req, "success", "Nothing changed."); return res.redirect(back); }
        const upd = { $push: { notes: { author: req.user._id, authorName: req.user.username, body: "Changed: " + notes.join(", "), at: new Date() } } };
        if (Object.keys(set).length) upd.$set = set;
        if (Object.keys(unset).length) upd.$unset = unset;
        const after = await SupportTicket.findOneAndUpdate({ _id: t._id }, upd, { returnDocument: "after" }).lean();
        if (closing) return closeOne(req, res, t, back);
        if (set.status === "escalated") await sla.tellUser(after, "escalated");
        setFlash(req, "success", "Saved: " + notes.join(", ") + ".");
        res.redirect(back);
    }));

    // Internal note: only admins ever see it
    router.post("/admin/support/:id/note", ...admin, wrapAsync(async (req, res) => {
        const t = await adminTicket(req.params.id);
        const { error, value } = parse(noteSchema, req.body);
        if (error) { setFlash(req, "error", error.details[0].message); return res.redirect(`/admin/support/${t._id}#notes`); }
        await SupportTicket.updateOne({ _id: t._id }, { $push: { notes: { author: req.user._id, authorName: req.user.username, body: clean(value.body), at: new Date() } } });
        setFlash(req, "success", "Note saved. The user can't see it.");
        res.redirect(`/admin/support/${t._id}#notes`);
    }));

    // Resolve: only with a written resolution (a reply alone doesn't close a complaint). The user can reopen it.
    router.post("/admin/support/:id/resolve", ...admin, wrapAsync(async (req, res) => {
        const t = await adminTicket(req.params.id);
        const back = `/admin/support/${t._id}`;
        const { error, value } = parse(resolveSchema, req.body);
        if (error) { setFlash(req, "error", error.details[0].message); return res.redirect(back + "#resolve"); }
        const now = new Date();
        const resolution = clean(value.resolution);
        const after = await SupportTicket.findOneAndUpdate({ _id: t._id, status: { $in: ACTIVE } }, {
            $set: { status: "resolved", resolution, resolvedAt: now, lastMessageAt: now, unreadUser: true, unreadAdmin: false, ...(t.firstResponseAt ? {} : { firstResponseAt: now }) },
            $push: { messages: { $each: [msg(req, "admin", "Resolved: " + resolution)], $slice: -MAX_MESSAGES } }
        }, { returnDocument: "after" }).lean();
        if (!after) { setFlash(req, "error", "This request is already solved or closed."); return res.redirect(back); }
        await sla.tellUser(after, "resolved", resolution);
        setFlash(req, "success", `${after.ref} resolved. The user was told and can reopen it if it isn't fixed.`);
        res.redirect(back);
    }));

    // Refund on this request's booking: ask the provider for the latest, or retry a failed one
    router.post("/admin/support/:id/refund", ...admin, wrapAsync(async (req, res) => {
        const t = await adminTicket(req.params.id);
        const back = `/admin/support/${t._id}`;
        const b = t.booking ? await Booking.findById(t.booking) : null;
        if (!b || !b.cancel || !b.cancel.at) { setFlash(req, "error", "This request has no cancelled booking with a refund."); return res.redirect(back); }
        const c = b.cancel;
        if (req.body && req.body.action === "retry") {
            if (c.refundStatus !== "failed" || !(c.refundAmount > 0) || !b.payment) { setFlash(req, "error", "Only a failed refund can be retried."); return res.redirect(back); }
            // Sending money needs the refunds permission; a large one goes through approval on Admin > Payments
            if (!require("../utils/roles.js").can(req.user, "refunds.issue")) { setFlash(req, "error", "Your admin role can't send refunds. Ask a finance admin to retry it from Admin > Payments."); return res.redirect(back); }
            if (require("../services/refundGuard.js").needsApproval(refunds.mainAmount(b))) { setFlash(req, "error", "This refund is large, so it needs a second admin's approval. Request it from Admin > Payments."); return res.redirect(back); }
            const upd = await refunds.retry(b);
            const st = upd && upd.cancel ? refunds.LABELS[upd.cancel.refundStatus] : "unchanged";
            await SupportTicket.updateOne({ _id: t._id }, { $push: { notes: { author: req.user._id, authorName: req.user.username, body: `Retried the refund: ${st}.`, at: new Date() } } });
            setFlash(req, upd && upd.cancel && upd.cancel.refundStatus !== "failed" ? "success" : "error", `Refund retry: ${st}.`);
        } else {
            const r = await refunds.check(b);
            setFlash(req, r.error ? "error" : "success", r.error || (r.asked ? `Payment provider says: ${refunds.LABELS[r.booking.cancel.refundStatus]}.` : `No newer information: ${refunds.LABELS[c.refundStatus] || c.refundStatus}.`));
        }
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
        const t = await SupportTicket.findOneAndUpdate({ _id: req.params.id, category: "callback", status: { $in: ACTIVE } }, {
            $push: { messages: { $each: [msg(req, "admin", text)], $slice: -MAX_MESSAGES } },
            $set: { status: reached ? "resolved" : "waiting_user", unreadUser: true, unreadAdmin: false, lastMessageAt: now, ...(reached ? { resolvedAt: now, resolution: text } : {}) }
        }, { returnDocument: "after" }).lean();
        if (!t) {
            if (!await SupportTicket.exists({ _id: req.params.id, category: "callback" })) throw new Expresserror("Call request not found", 404);
            setFlash(req, "error", "This call request is already finished (the user may have cancelled it).");
            return res.redirect(back);
        }
        await notify(t.user, `support:${t._id}:called:${now.getTime()}`, { kind: "support", title: reached ? "Your call request is done" : "We tried to call you", body: `${t.ref}: ${text.slice(0, 200)}`, link: `/support/${t._id}` });
        if (!reached && t.userEmail) await sendMail({ to: t.userEmail, ...templates.supportReply(t, t.ref, text, `${baseUrl(req)}/support/${t._id}`) }).catch(e => console.error("[support mail]", e.message));
        if (!t.firstResponseAt) await SupportTicket.updateOne({ _id: t._id, firstResponseAt: null }, { $set: { firstResponseAt: now } });
        setFlash(req, "success", reached ? `${t.ref} marked as called and solved.` : `${t.ref}: noted that the user didn't answer.`);
        // Agla call request seedha kholo (line ka sabse purana)
        const next = await callQueue.nextInLine();
        res.redirect(next ? `/admin/support/${next._id}` : "/admin/support?category=callback");
    }));


    // Ek saath bahut saare tickets: chune hue (ids) ya filter se match hone wale SAARE (scope=all)
    router.post("/admin/support/bulk", ...admin, wrapAsync(async (req, res) => {
        const { error, value } = parse(bulkSchema, req.body);
        if (error) { setFlash(req, "error", error.details[0].message); return res.redirect("/admin/support"); }
        const backQs = new URLSearchParams({ status: value.status, category: value.category, priority: value.priority, assigned: value.assigned, q: value.q }).toString();
        const back = `/admin/support?${backQs}`;
        const fail = (m) => { setFlash(req, "error", m); res.redirect(back); };

        let filter;
        if (value.action === "delete" && value.scope === "all") return fail("To delete, tick the requests you want to delete.");
        if (value.scope === "all") filter = adminFilter({ ...value, assigned: whoFilter(req, value.assigned) }, { overdue: sla.overdueFilter(await sla.targets()) });
        else {
            const ids = [].concat(value.ids).filter(id => mongoose.isValidObjectId(id)).slice(0, BULK_MAX_IDS);
            if (!ids.length) return fail("Tick at least one request, or choose \"all matching\".");
            filter = { _id: { $in: ids } };
        }
        const s = (k) => k === 1 ? "" : "s";
        if (value.action === "close") {
            const k = await closeMany(req, filter);
            setFlash(req, k ? "success" : "error", k ? `${k} request${s(k)} closed.` : "These requests are already finished.");
            return res.redirect(back);
        }
        if (value.action === "delete") {
            const k = await deleteMany(req, filter);
            setFlash(req, k ? "success" : "error", k ? `${k} finished request${s(k)} deleted.` : "Only solved or closed requests can be deleted. Close them first.");
            return res.redirect(back);
        }
        // Closed requests get no more replies; solved ones aren't solved a second time
        const solving = value.action !== "reply";
        filter = { $and: [filter, { status: solving ? { $in: ACTIVE } : { $ne: "closed" } }] };
        const body = clean(value.body);
        if (value.action === "resolve" && body.length < 10) return fail("To mark requests solved, write what was done (at least 10 characters). Everyone gets it as the resolution.");
        if (value.action !== "resolve" && body.length < 2) return fail("Write the reply that everyone will get.");

        const now = new Date();
        const update = { $set: { lastMessageAt: now, unreadAdmin: false, unreadUser: true, hiddenByUser: false } };
        if (solving) Object.assign(update.$set, { status: "resolved", resolvedAt: now, resolution: body.slice(0, 1000) });
        else { update.$set.status = "answered"; update.$unset = { resolvedAt: 1 }; }
        update.$push = { messages: { $each: [msg(req, "admin", value.action === "resolve" ? "Resolved: " + body : body, { bulk: true })], $slice: -MAX_MESSAGES } };
        // Email sirf pehle kuch logon ko (baaki ko site par badge dikh jayega)
        const emailTo = value.notifyEmail
            ? await SupportTicket.find(filter).sort({ urgent: -1, lastMessageAt: 1 }).limit(BULK_EMAIL_CAP).select("ref subject userEmail").lean() : [];

        await SupportTicket.updateMany({ $and: [filter, { firstResponseAt: null }] }, { $set: { firstResponseAt: now } });   // first: afterwards the status no longer matches the filter
        const r = await SupportTicket.updateMany(filter, update);
        // Problem theek ho gayi: line mein lage call requests bhi band, user ko wahi jawab + note
        let closedCalls = 0;
        if (value.closeCallbacks && value.action !== "resolve") {
            const note = body + "\n\nWe are closing your call request because this has been fixed. If you still need a call, request one again or reply here.";
            const c = await SupportTicket.updateMany({ category: "callback", status: { $in: ACTIVE } }, {
                $push: { messages: { $each: [msg(req, "admin", note, { bulk: true })], $slice: -MAX_MESSAGES } },
                $set: { status: "resolved", resolvedAt: now, resolution: body, unreadUser: true, unreadAdmin: false, lastMessageAt: now }
            });
            closedCalls = c.modifiedCount;
        }
        const link = `${baseUrl(req)}/support`;
        await Promise.all(emailTo.filter(t => t.userEmail).map(t =>
            sendMail({ to: t.userEmail, ...templates.supportReply(t, t.ref, body, `${link}/${t._id}`) }).catch(e => console.error("[support mail]", e.message))));
        const n = r.modifiedCount;
        const what = value.action === "resolve" ? "marked as solved" : value.action === "reply_resolve" ? "replied to and marked as solved" : "replied to";
        setFlash(req, "success", `${n} request${n === 1 ? "" : "s"} ${what}.` + (closedCalls ? ` ${closedCalls} call request${closedCalls === 1 ? "" : "s"} closed with the same message.` : "") + (emailTo.length ? ` Email sent to ${emailTo.length}; everyone sees the reply on Stayora.` : ""));
        res.redirect(back);
    }));

    // ---------- Announcements (sabko ek saath, har page ke upar) ----------
    router.post("/admin/announcements", ...annAdmin, wrapAsync(async (req, res) => {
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

    router.post("/admin/announcements/:id/toggle", ...annAdmin, wrapAsync(async (req, res) => {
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

    router.openTicket = openTicket;
    router.myBooking = myBooking;
    return router;
};

module.exports.CANNED = CANNED;
module.exports.adminFilter = adminFilter;
