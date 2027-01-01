// Customer care pages: My refunds (with "My refund hasn't arrived") and the notification centre.
// Everything is the logged-in user's own: bookings are matched on guest = this user, notifications on user.
const express = require("express");
const mongoose = require("mongoose");
const refunds = require("../services/refunds.js");
const refundParts = require("../services/refundParts.js");
const notifySvc = require("../services/notify.js");
const Payment = require("../Models/payment.js");
const RefundPart = require("../Models/refundPart.js");
const DateMove = require("../Models/dateMove.js");

module.exports = function ({ Booking, wrapAsync, Expresserror, isLoggedIn, setFlash, makeLimiter, safePath, openTicket }) {
    const router = express.Router();
    const checkLimiter = makeLimiter(20, 10 * 60 * 1000);
    const complainLimiter = makeLimiter(5, 60 * 60 * 1000);
    const idOr404 = (id) => { if (!mongoose.isValidObjectId(id)) throw new Expresserror("Refund not found", 404); };
    const inr = (n) => "₹" + (Number(n) || 0).toLocaleString("en-IN");

    // Bookings of this guest that have (or had) a refund question: cancelled after paying
    const mine = (uid) => ({ guest: uid, status: "cancelled", paymentStatus: { $ne: "unpaid" } });
    // One card of the refunds page: a cancelled booking, or money from other dates (part, services/refundParts.js)
    async function myRefund(req) {
        idOr404(req.params.id);
        const b = await Booking.findOne({ _id: req.params.id, ...mine(req.user._id) });
        if (b) return { b, part: null };
        const part = await RefundPart.findOne({ _id: req.params.id, user: req.user._id, kind: { $in: ["dates", "unused"] } }).lean();
        const of = part && await Booking.findById(part.booking).lean();
        if (!of) throw new Expresserror("Refund not found", 404);
        return { b: of, part };
    }

    router.get("/refunds", isLoggedIn, wrapAsync(async (req, res) => {
        const rows = await Booking.find(mine(req.user._id)).sort({ "cancel.at": -1 }).limit(100)
            .select("code snapshot total cancel checkIn checkOut createdAt payment paymentStatus").lean();
        await refundParts.attach(rows);
        // Money that came back without a cancellation: cheaper dates, or a payment for dates that were gone
        const parts = await RefundPart.find({ user: req.user._id, kind: { $in: ["dates", "unused"] } }).sort({ createdAt: -1 }).limit(100).lean();
        const books = new Map((await Booking.find({ _id: { $in: parts.map(p => p.booking) } }).select("code snapshot checkIn checkOut guestName guestEmail").lean()).map(b => [String(b._id), b]));
        const items = [
            ...rows.map(b => ({ b, at: b.cancel && b.cancel.at, info: refunds.explain(b) })),
            ...parts.filter(p => books.has(String(p.booking))).map(p => { const b = books.get(String(p.booking)), x = refundParts.asBooking(b, p); return { b: { ...b, ...x }, part: p, at: p.createdAt, info: refunds.explain(x) }; })
        ].sort((x, y) => +new Date(y.at || 0) - +new Date(x.at || 0));
        res.render("care/refunds.ejs", { pageTitle: "Your refunds", items, checked: String(req.query.checked || "") });
    }));

    // Payment history: only this user's own payments (every attempt, newest first)
    router.get("/payments", isLoggedIn, wrapAsync(async (req, res) => {
        const pays = await Payment.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(100)
            .select("booking move provider test providerOrderId providerPaymentId amount method brand last4 status failureReason capturedAt duplicateOf refundReason refunds createdAt").lean();
        const books = await Booking.find({ _id: { $in: [...new Set(pays.map(p => String(p.booking)))] }, guest: req.user._id })
            .select("code snapshot status paymentStatus payment extraPayments holdExpiresAt checkIn checkOut checkedInAt total cancel listing").lean();
        await refundParts.attach(books);
        // What came back on each payment besides a cancellation, and which changes of dates can still be paid
        const [backs, moves] = await Promise.all([
            RefundPart.find({ payment: { $in: pays.map(p => p._id) } }).sort({ createdAt: 1 }).lean(),
            DateMove.find({ _id: { $in: pays.filter(p => p.move).map(p => p.move) }, status: "waiting", holdExpiresAt: { $gt: new Date() } }).select("_id").lean()
        ]);
        const bookOf = new Map(books.map(b => [String(b._id), b]));
        const now = Date.now();
        const retried = new Set();
        const items = pays.filter(p => bookOf.has(String(p.booking))).map(p => {
            const b = bookOf.get(String(p.booking));
            const main = String(b.payment || "") === String(p._id);
            // One "Retry payment" per booking, while its dates are still held
            const held = p.move ? moves.some(m => String(m._id) === String(p.move)) : b.status === "pending_payment" && b.holdExpiresAt && new Date(b.holdExpiresAt).getTime() > now;
            const canRetry = !retried.has(String(b._id)) && held && ["created", "failed", "cancelled"].includes(p.status);
            if (canRetry) retried.add(String(b._id));
            const refund = main && b.cancel && b.cancel.at && b.cancel.refundStatus && b.cancel.refundStatus !== "none" ? refunds.explain(b) : null;
            const extra = (b.extraPayments || []).some(id => String(id) === String(p._id));
            const back = backs.filter(x => String(x.payment) === String(p._id)).map(x => ({ part: x, info: refunds.explain(refundParts.asBooking(b, x)) }));
            return { p, b, main, extra, back, canRetry, refund, receipt: main && ["paid", "refunded", "partial_refund"].includes(p.status) && ["confirmed", "cancelled"].includes(b.status) };
        });
        res.render("care/payments.ejs", { pageTitle: "Your payments", items, LABEL: Payment.STATUS_LABEL, TONE: Payment.STATUS_TONE, inr });
    }));

    // "My refund hasn't arrived": ask the provider for the latest, then show it (and the next step)
    router.post("/refunds/:id/check", isLoggedIn, checkLimiter, wrapAsync(async (req, res) => {
        const { b, part } = await myRefund(req);
        const r = part ? await refundParts.checkOne(b, part) : await refunds.check(b);
        const info = refunds.explain(r.booking), id = part ? part._id : b._id;
        if (r.error) setFlash(req, "error", r.error);
        else setFlash(req, "success", `${b.code}: ${info.label}. ${info.next}`.trim());
        res.redirect(`/refunds?checked=${id}#${part ? "r" : "b"}-${id}`);
    }));

    // Raise a support request about this refund (everything we know is filled in for the team)
    router.post("/refunds/:id/complain", isLoggedIn, complainLimiter, wrapAsync(async (req, res) => {
        const { b, part } = await myRefund(req), booking = b.toObject ? b.toObject() : b;
        const shown = part ? refundParts.asBooking(b, part) : (await refundParts.attach([booking]))[0], c = /** @type {any} */ (shown.cancel || {});
        if (!(c.refundAmount > 0)) { setFlash(req, "error", "No refund was due for this booking, so there is nothing to chase. You can still contact support."); return res.redirect(`/support/new?booking=${b._id}&category=refund`); }
        const info = refunds.explain(shown);
        const lines = [
            `My refund for booking ${b.code} hasn't arrived.`,
            part ? (part.kind === "dates" ? "It is the difference for cheaper dates." : "I paid for other dates that could not be booked any more.") : "",
            `Refund amount: ${inr(c.refundAmount)}. Status on Stayora: ${info.label}.`,
            c.refundId ? `Refund reference: ${c.refundId}.` : "",
            c.refundArn ? `Bank reference (ARN): ${c.refundArn}.` : "",
            c.at ? `Cancelled on ${new Date(c.at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}.` : ""
        ].filter(Boolean).join("\n");
        const r = await openTicket(req, { category: "refund", subject: `Refund not received for ${b.code}`, body: lines, booking });
        if (r.error) { setFlash(req, "error", r.error); return res.redirect("/support"); }
        setFlash(req, "success", r.merged ? "You already have a request about this refund, so we added this to it." : "We've opened a support request with your refund details. Our team will check it with the payment provider and reply here.");
        res.redirect(`/support/${r.id}`);
    }));

    // ---------- Notification centre ----------
    router.get("/notifications", isLoggedIn, wrapAsync(async (req, res) => {
        const list = await notifySvc.list(req.user._id, 100);
        res.render("care/notifications.ejs", { pageTitle: "Notifications", list });
    }));

    router.post("/notifications/read-all", isLoggedIn, wrapAsync(async (req, res) => {
        await notifySvc.markAllRead(req.user._id);
        if (req.get("x-requested-with") === "fetch") return res.json({ ok: true });
        setFlash(req, "success", "All notifications marked as read.");
        res.redirect("/notifications");
    }));

    // Open one: mark it read, then go to what it is about (only our own site's paths)
    router.post("/notifications/:id/open", isLoggedIn, wrapAsync(async (req, res) => {
        if (!mongoose.isValidObjectId(req.params.id)) throw new Expresserror("Notification not found", 404);
        const n = await require("../Models/notification.js").findOne({ _id: req.params.id, user: req.user._id }).lean();
        if (!n) throw new Expresserror("Notification not found", 404);
        await notifySvc.markRead(req.user._id, n._id);
        res.redirect(n.link ? safePath(n.link) : "/notifications");
    }));

    return router;
};
