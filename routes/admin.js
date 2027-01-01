// Admin panel: platform stats, users (suspend / warn), bookings (CSV), coupons, reports (flags), contact messages.
// Admin banane ke liye:  node scripts/make-admin.js <username>
const express = require("express");
const security = require("../services/security.js");
const mongoose = require("mongoose");
const Joi = require("joi");
const pricing = require("../utils/pricing.js");
const Coupon = require("../Models/coupon.js");
const Report = require("../Models/report.js");
const Review = require("../Models/reviews.js");
const { sendCsv } = require("../utils/csv.js");
const SupportTicket = require("../Models/supportTicket.js");
const Announcement = require("../Models/announcement.js");
const { sendMail, templates } = require("../utils/mailer.js");
const { clearCache } = require("../utils/cache.js");
const { removeStored } = require("../utils/storage.js");
const { afterResponse } = require("../utils/afterResponse.js");
const Payment = require("../Models/payment.js");
const WebhookEvent = require("../Models/paymentWebhookEvent.js");
const payments = require("../services/payments.js");
const refunds = require("../services/refunds.js");
const refundParts = require("../services/refundParts.js");
const RefundPart = require("../Models/refundPart.js");
const bookingSvc = require("../services/bookingService.js");
const RefundApproval = require("../Models/refundApproval.js");
const refundGuard = require("../services/refundGuard.js");
const reconcile = require("../services/reconcile.js");
const monitor = require("../utils/monitor.js");
const roles = require("../utils/roles.js");
const OpsEvent = require("../Models/opsEvent.js");
const jobLock = require("../utils/jobLock.js");
const escRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const baseUrl = (req) => (process.env.BASE_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "");

const couponSchema = Joi.object({
    code: Joi.string().trim().uppercase().pattern(/^[A-Z0-9]{3,20}$/).required().messages({ "string.pattern.base": "Code: 3 to 20 letters or numbers, no spaces", "string.empty": "Enter a code", "any.required": "Enter a code" }),
    kind: Joi.string().valid("percent", "flat").required(),
    value: Joi.number().integer().min(1).max(100000).required().messages({ "number.base": "Enter the discount", "number.min": "The discount must be at least 1" }),
    maxDiscount: Joi.number().integer().min(0).max(1000000).empty("").default(0),
    minAmount: Joi.number().integer().min(0).max(10000000).empty("").default(0),
    maxUses: Joi.number().integer().min(0).max(1000000).empty("").default(0),
    validUntil: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).empty("").default(null),
    note: Joi.string().trim().allow("").max(120).default("")
}).custom((v, h) => (v.kind === "percent" && v.value > 90) ? h.message(/** @type {any} */ ("A percent coupon can give at most 90% off")) : v);

const reasonSchema = Joi.object({ reason: Joi.string().trim().min(5).max(300).required().messages({ "string.min": "Write a reason (at least 5 characters)", "string.empty": "Write a reason", "any.required": "Write a reason" }) });
const actSchema = Joi.object({ action: Joi.string().valid("dismiss", "remove", "hide", "warn").required(), reason: Joi.string().trim().allow("").max(300).default("") });

module.exports = function ({ User, Listing, Booking, ContactMessage, wrapAsync, Expresserror, isLoggedIn, requireAdmin, requirePermission, setFlash }) {
    const perm = requirePermission;
    const router = express.Router();
    router.use("/admin", isLoggedIn, requireAdmin);
    // Every admin change goes in the security log (who, what, when). GET pages are not logged.
    router.use("/admin", (req, res, next) => { if (req.method !== "GET") security.log(req, "admin_action", { user: req.user, meta: { action: req.method + " " + req.path.slice(0, 120) } }); next(); });
    const parse = (schema, src) => schema.validate(src, { abortEarly: true, stripUnknown: true });
    const idOr404 = (id, what) => { if (!mongoose.isValidObjectId(id)) throw new Expresserror(what + " not found", 404); };

    router.get("/admin", perm("admin.view"), wrapAsync(async (req, res) => {
        const [users, listings, confirmed, gmv, recentBookings, recentUsers, messages, coupons, reports, hiddenListings, pendingListings, supportOpen, supportUrgent, failedRefunds, failedParts, annList] = await Promise.all([
            User.estimatedDocumentCount(), Listing.estimatedDocumentCount(),
            Booking.countDocuments({ status: "confirmed" }),
            // Platform ke paas jo paisa ruka: confirmed ka poora total, aur cancel hui paid bookings ka (total - refund).
            // Fees = service fee minus coupon ki chhoot (coupon platform deta hai), aur jo refund mein wapas gaya wo nahi.
            Booking.aggregate([
                { $match: { $or: [{ status: "confirmed" }, { status: "cancelled", paymentStatus: { $in: ["paid", "partially_refunded"] } }] } },
                { $addFields: { kept: { $cond: [{ $eq: ["$status", "confirmed"] }, "$total", { $max: [0, { $subtract: ["$total", { $ifNull: ["$cancel.refundAmount", 0] }] }] }] } } },
                { $group: { _id: null, gmv: { $sum: "$kept" }, fees: { $sum: { $min: [{ $subtract: ["$serviceFee", { $ifNull: ["$couponDiscount", 0] }] }, "$kept"] } } } }
            ]),
            Booking.find({ status: { $in: ["confirmed", "cancelled"] } }).sort({ createdAt: -1 }).limit(15).lean(),
            User.find().sort({ createdAt: -1 }).limit(15).select("username email role disabled emailVerified phoneVerified createdAt warnings").lean(),
            ContactMessage.find().sort({ createdAt: -1 }).limit(20).lean(),
            Coupon.find().sort({ createdAt: -1 }).limit(50).lean(),
            Report.find({ status: "open" }).sort({ createdAt: -1 }).limit(50).populate("reporter", "username").populate("targetOwner", "username").lean(),
            Listing.find({ hidden: true }).select("title location hiddenReason").limit(50).lean(),
            // New listings waiting for approval, oldest first
            Listing.find({ approval: "pending" }).sort({ createdAt: 1 }).limit(50).select("title location country price images image category guests createdAt owner").populate("owner", "username").lean(),
            SupportTicket.countDocuments({ status: "open" }),
            SupportTicket.countDocuments({ status: "open", urgent: true }),
            // Refund jo bank/Razorpay mein fail hua: admin ko khud dekhna hai
            Booking.find({ "cancel.refundStatus": "failed" }).sort({ "cancel.at": -1 }).limit(30).select("code guestName total cancel snapshot").lean(),
            RefundPart.find({ status: "failed" }).sort({ updatedAt: -1 }).limit(30).populate("booking", "code guestName snapshot").lean(),
            Announcement.find().sort({ createdAt: -1 }).limit(10).lean()
        ]);
        // Photos in a reported review: the admin has to see them to decide
        const flagged = reports.filter(r => r.kind === "review");
        const withPhotos = flagged.length ? await Review.find({ _id: { $in: flagged.map(r => r.target) }, "photos.0": { $exists: true } }).select("photos").lean() : [];
        for (const r of flagged) r.photos = (withPhotos.find(x => String(x._id) === String(r.target)) || {}).photos;
        const now = new Date();
        recentBookings.forEach(b => { b.stage = pricing.stageOf(b, now); });
        res.render("admin/dashboard.ejs", {
            pageTitle: "Admin", failedRefunds, failedParts: failedParts.filter(p => p.booking), annList, AUDIENCES: Announcement.AUDIENCES, LEVELS: Announcement.LEVELS, recentBookings, recentUsers, messages, coupons, reports, hiddenListings, pendingListings, REASONS: Report.REASONS,
            stats: { users, listings, confirmed, gmv: (gmv[0] && gmv[0].gmv) || 0, fees: (gmv[0] && gmv[0].fees) || 0, openReports: reports.length, supportOpen, supportUrgent }
        });
    }));

    // ---------- Users ----------
    router.post("/admin/users/:id/toggle", perm("users.suspend"), wrapAsync(async (req, res) => {
        idOr404(req.params.id, "User");
        if (String(req.params.id) === String(req.user._id)) { setFlash(req, "error", "You can't suspend yourself."); return res.redirect("/admin#users"); }
        const u = await User.findById(req.params.id).select("disabled role username");
        if (!u) throw new Expresserror("User not found", 404);
        if (u.role === "admin") { setFlash(req, "error", "Admins can't be suspended from here."); return res.redirect("/admin#users"); }
        u.disabled = !u.disabled;
        await u.save();
        await Listing.updateMany({ owner: u._id }, { $set: { ownerSuspended: u.disabled } });   // listings bhi chhupao / wapas dikhao
        setFlash(req, "success", `${u.username} is now ${u.disabled ? "suspended" : "active"}.`);
        res.redirect("/admin#users");
    }));

    async function warnUser(req, userId, reason) {
        const u = await User.findOneAndUpdate({ _id: userId }, { $push: { warnings: { reason, at: new Date(), by: req.user._id } } }, { returnDocument: "after" }).select("username email");
        if (!u) throw new Expresserror("User not found", 404);
        if (u.email) await sendMail({ to: u.email, ...templates.accountWarning(u, reason, `${baseUrl(req)}/terms`) });
        return u;
    }

    router.post("/admin/users/:id/warn", perm("users.warn"), wrapAsync(async (req, res) => {
        idOr404(req.params.id, "User");
        const { error, value } = parse(reasonSchema, req.body);
        if (error) { setFlash(req, "error", error.details[0].message); return res.redirect("/admin#users"); }
        if (String(req.params.id) === String(req.user._id)) { setFlash(req, "error", "You can't warn yourself."); return res.redirect("/admin#users"); }
        const u = await warnUser(req, req.params.id, value.reason);
        setFlash(req, "success", `Warning sent to ${u.username}.`);
        res.redirect("/admin#users");
    }));

    // ---------- Bookings CSV ----------
    router.get("/admin/bookings.csv", perm("bookings.export"), wrapAsync(async (req, res) => {
        const rows = await Booking.find({ status: { $in: ["confirmed", "cancelled"] }, paymentStatus: { $ne: "unpaid" } }).sort({ createdAt: -1 }).limit(20000).lean();
        const now = new Date();
        sendCsv(res, `stayora-bookings-${pricing.toISO(now)}.csv`,
            ["Booking code", "Booked on", "Status", "Listing", "Location", "Guest", "Guest email", "Check-in", "Checkout", "Nights", "Guests",
             "Room charges", "Service fee", "GST", "Coupon", "Coupon discount", "Total", "Payment", "Refund", "Cancelled by"],
            rows.map(b => [b.code, b.createdAt, pricing.stageOf(b, now), b.snapshot && b.snapshot.title, b.snapshot && b.snapshot.location, b.guestName, b.guestEmail,
                pricing.toISO(b.checkIn), pricing.toISO(b.checkOut), b.nights, b.guests, b.subtotal, b.serviceFee, b.tax, b.couponCode || "", b.couponDiscount || 0,
                b.total, b.paymentStatus, (b.cancel && b.cancel.refundAmount) || 0, (b.cancel && b.cancel.byRole) || ""]));
    }));

    // ---------- Coupons ----------
    router.post("/admin/coupons", perm("coupons.manage"), wrapAsync(async (req, res) => {
        const { error, value } = parse(couponSchema, req.body);
        if (error) { setFlash(req, "error", error.details[0].message); return res.redirect("/admin#coupons"); }
        const until = value.validUntil ? pricing.parseISODate(value.validUntil) : null;
        if (value.validUntil && !until) { setFlash(req, "error", "Choose a valid end date."); return res.redirect("/admin#coupons"); }
        try {
            await Coupon.create({
                ...value, maxDiscount: value.kind === "percent" ? value.maxDiscount : 0,
                // Aakhri din poora chale: agle din 00:00 IST tak
                validUntil: until ? new Date(pricing.addDays(until, 1).getTime() - 330 * 60000) : undefined,
                createdBy: req.user._id
            });
        } catch (e) {
            if (e.code === 11000) { setFlash(req, "error", "A coupon with that code already exists."); return res.redirect("/admin#coupons"); }
            throw e;
        }
        setFlash(req, "success", `Coupon ${value.code} created.`);
        res.redirect("/admin#coupons");
    }));

    router.post("/admin/coupons/:id/toggle", perm("coupons.manage"), wrapAsync(async (req, res) => {
        idOr404(req.params.id, "Coupon");
        const c = await Coupon.findById(req.params.id);
        if (!c) throw new Expresserror("Coupon not found", 404);
        c.active = !c.active;
        await c.save();
        setFlash(req, "success", `Coupon ${c.code} is now ${c.active ? "active" : "turned off"}.`);
        res.redirect("/admin#coupons");
    }));

    // ---------- Reports (flags) ----------
    router.post("/admin/reports/:id", perm("reports.handle"), wrapAsync(async (req, res) => {
        idOr404(req.params.id, "Report");
        const { error, value } = parse(actSchema, req.body);
        if (error) { setFlash(req, "error", "Choose an action."); return res.redirect("/admin#reports"); }
        const r = await Report.findById(req.params.id);
        if (!r) throw new Expresserror("Report not found", 404);
        if (r.status !== "open") { setFlash(req, "error", "This report was already handled."); return res.redirect("/admin#reports"); }
        const reason = value.reason || Report.REASONS[r.reason];
        let status, msg;

        if (value.action === "dismiss") {
            status = "dismissed"; msg = "Report dismissed.";
        } else if (value.action === "remove") {
            if (r.kind !== "review") { setFlash(req, "error", "Only reviews can be removed. Hide a listing instead."); return res.redirect("/admin#reports"); }
            await Listing.updateOne({ reviews: r.target }, { $pull: { reviews: r.target } });
            const gone = await Review.findByIdAndDelete(r.target).lean();
            if (gone && gone.photos) await afterResponse("removed review's photos", () => removeStored(gone.photos));
            status = "removed"; msg = "Review removed.";
        } else if (value.action === "hide") {
            if (r.kind !== "listing") { setFlash(req, "error", "Only listings can be hidden. Remove a review instead."); return res.redirect("/admin#reports"); }
            await Listing.updateOne({ _id: r.target }, { $set: { hidden: true, hiddenReason: reason } });
            status = "hidden"; msg = "Listing hidden from search and bookings.";
        } else {
            if (!r.targetOwner) { setFlash(req, "error", "This content has no owner to warn."); return res.redirect("/admin#reports"); }
            await warnUser(req, r.targetOwner, reason);
            status = "warned"; msg = "Warning sent.";
        }
        // Isi cheez ki baaki khuli reports bhi band (ek hi faisla)
        const scope = value.action === "dismiss" ? { _id: r._id } : { kind: r.kind, target: r.target, status: "open" };
        await Report.updateMany(scope, { $set: { status, resolvedBy: req.user._id, resolvedAt: new Date() } });
        setFlash(req, "success", msg);
        res.redirect("/admin#reports");
    }));

    // ---------- New listings: approve or reject ----------
    const decideSchema = Joi.object({ reason: Joi.string().trim().allow("").max(300).default("") });
    async function decide(req, res, approved) {
        idOr404(req.params.id, "Listing");
        const { error, value } = parse(decideSchema, req.body);
        if (error) { setFlash(req, "error", error.details[0].message); return res.redirect("/admin#approvals"); }
        // Only a listing that is still waiting (two admins clicking at once: the second sees "already decided")
        const set = approved
            ? { $set: { approval: "approved", reviewedAt: new Date() }, $unset: { rejectReason: 1 } }
            : { $set: { approval: "rejected", reviewedAt: new Date(), ...(value.reason ? { rejectReason: value.reason } : {}) } };
        const l = await Listing.findOneAndUpdate({ _id: req.params.id, approval: "pending" }, set, { returnDocument: "after" }).select("title owner").populate("owner", "username email");
        if (!l) { setFlash(req, "error", "This listing was already approved or rejected."); return res.redirect("/admin#approvals"); }
        clearCache();
        const link = `${baseUrl(req)}/listings/${l._id}${approved ? "" : "/edit"}`;
        if (l.owner && l.owner.email) await sendMail({ to: l.owner.email, ...templates.listingDecision(l.owner, l, approved, value.reason, link) }).catch(e => console.error("[listing decision mail]", e.message));
        setFlash(req, "success", approved ? `"${l.title}" is approved and now live.` : `"${l.title}" was rejected. The host has been told.`);
        res.redirect("/admin#approvals");
    }
    // ---------- Payments (test mode) ----------
    // Filters: what the admin picks in the Status box
    const PAY_FILTERS = {
        paid: { status: "paid" }, failed: { status: "failed" }, pending: { status: { $in: ["created", "pending", "authorized"] } },
        refunded: { status: { $in: ["refunded", "partial_refund"] } }, cancelled: { status: "cancelled" },
        duplicate: { duplicateOf: { $exists: true } }, problem: { failureReason: /^Refund/ }
    };
    router.get("/admin/payments", perm("payments.view"), wrapAsync(async (req, res) => {
        const q = { q: String(req.query.q || "").trim().slice(0, 80), status: String(req.query.status || ""), page: Math.max(1, Math.min(200, parseInt(req.query.page, 10) || 1)) };
        const filter = { ...(PAY_FILTERS[q.status] || {}) };
        // Refund errors: also a refund for other dates that failed
        if (q.status === "problem") { delete filter.failureReason; filter.$and = [{ $or: [PAY_FILTERS.problem, { _id: { $in: await RefundPart.distinct("payment", { status: "failed" }) } }] }]; }
        if (q.q) {
            // Search by payment / order / refund id, booking ID (STY-...), or the customer's username or email
            if (/^(pay|order|rfnd)_[A-Za-z0-9_]+$/.test(q.q)) filter.$or = [{ providerPaymentId: q.q }, { providerOrderId: q.q }, { "refunds.providerRefundId": q.q }];
            else if (/^STY-/i.test(q.q)) filter.booking = { $in: (await Booking.find({ code: q.q.toUpperCase() }).select("_id").lean()).map(b => b._id) };
            else filter.user = { $in: (await User.find({ $or: [{ username: new RegExp("^" + escRe(q.q), "i") }, { email: new RegExp("^" + escRe(q.q), "i") }] }).select("_id").limit(50).lean()).map(u => u._id) };
        }
        const PER = 30;
        const [rows, found, byStatus, money, refundedSum, hooksFailed, lateRefunds, lateParts] = await Promise.all([
            Payment.find(filter).sort({ createdAt: -1 }).skip((q.page - 1) * PER).limit(PER).lean(),
            Payment.countDocuments(filter),
            Payment.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]),
            Payment.aggregate([{ $match: { status: { $in: ["paid", "refunded", "partial_refund"] } } }, { $group: { _id: null, sum: { $sum: "$amount" }, n: { $sum: 1 } } }]),
            Payment.aggregate([{ $unwind: "$refunds" }, { $group: { _id: null, sum: { $sum: "$refunds.amount" }, n: { $sum: 1 } } }]),
            WebhookEvent.find({ status: "failed" }).sort({ createdAt: -1 }).limit(10).lean(),
            Booking.countDocuments({ "cancel.refundStatus": { $in: ["failed", "attention"] } }),
            RefundPart.countDocuments({ status: { $in: ["failed", "attention"] } })
        ]);
        const [books, users, parts] = await Promise.all([
            Booking.find({ _id: { $in: rows.map(r => r.booking) } }).select("code snapshot status paymentStatus payment extraPayments total cancel checkIn checkOut").lean(),
            User.find({ _id: { $in: rows.map(r => r.user) } }).select("username email").lean(),
            RefundPart.find({ payment: { $in: rows.map(r => r._id) } }).sort({ createdAt: 1 }).lean()
        ]);
        await refundParts.attach(books);
        const bookOf = new Map(books.map(b => [String(b._id), b])), userOf = new Map(users.map(u => [String(u._id), u]));
        const count = Object.fromEntries(byStatus.map(s => [s._id, s.n]));
        const items = rows.map(p => {
            const b = bookOf.get(String(p.booking)) || null;
            const main = !!b && String(b.payment || "") === String(p._id);
            const own = parts.filter(x => String(x.payment) === String(p._id)), plan = refundPlan(p, b, own.find(x => x.status === "failed"));
            return { p, b, u: userOf.get(String(p.user)) || null, main, parts: own, back: main && b.cancel ? refunds.mainAmount(b) : 0, action: plan && plan.action, amount: plan && plan.amount, refund: b && main && b.cancel && b.cancel.at ? refunds.explain(b) : null };
        });
        const stats = {
            total: Object.values(count).reduce((a, n) => a + n, 0), captured: (money[0] && money[0].n) || 0, capturedSum: (money[0] && money[0].sum) || 0,
            failed: count.failed || 0, pending: (count.created || 0) + (count.pending || 0) + (count.authorized || 0),
            refunds: (refundedSum[0] && refundedSum[0].n) || 0, refundedSum: (refundedSum[0] && refundedSum[0].sum) || 0, refundsFailed: lateRefunds + lateParts
        };
        // Open refund requests first, then the last few decided ones
        const approvals = [
            ...await RefundApproval.find({ status: { $in: ["pending", "approved"] } }).sort({ createdAt: 1 }).limit(50).lean(),
            ...await RefundApproval.find({ status: { $nin: ["pending", "approved"] } }).sort({ updatedAt: -1 }).limit(10).lean()
        ];
        res.render("admin/payments.ejs", { pageTitle: "Payments", approvals, approvalThreshold: refundGuard.threshold(), q, items, found, pages: Math.max(1, Math.ceil(found / PER)), stats, count, hooksFailed,
            LABEL: Payment.STATUS_LABEL, TONE: Payment.STATUS_TONE, gateway: { mode: payments.MODE, test: payments.TEST, live: payments.LIVE, liveRefused: payments.LIVE_KEY_REFUSED, unavailable: payments.UNAVAILABLE, webhook: !!process.env.RAZORPAY_WEBHOOK_SECRET } });
    }));

    // Refund one payment (test mode). What happens depends on the payment, never on what the form says:
    //   duplicate payment            -> refund it in full
    //   paid, booking confirmed      -> cancel the booking as Stayora (full refund, guest and host told)
    //   booking cancelled, refund failed -> send the same refund again
    //   a refund for other dates failed (services/refundParts.js) -> send that one again
    // The extra payment for new dates has no button of its own: it goes back when the booking is cancelled.
    // Money leaves the business here, so the admin must have logged in within the last 30 minutes:
    // an old or stolen admin session can't send refunds.
    const recentForMoney = (req, res, next) => {
        if (security.recentAuth(req)) return next();
        req.logout(() => {
            req.session.returnTo = "/admin/payments";
            setFlash(req, "error", "For your safety, please log in again before sending a refund.");
            res.redirect("/login");
        });
    };
    // What the refund button would do for this payment right now, and how much it would send back
    /** @param {any} pay @param {any} b @param {any} [failed] a failed refund of this payment that is not a booking's main refund */
    function refundPlan(pay, b, failed) {
        const main = !!b && String(b.payment || "") === String(pay._id);
        if (failed) return { action: "part", amount: failed.amount, part: failed._id };
        if (pay.status === "paid" && (pay.duplicateOf || (b && b.payment && !main && !pay.move))) return { action: "duplicate", amount: pay.amount };
        if (main && b.status === "confirmed" && ["paid", "partial_refund"].includes(pay.status)) return { action: "cancel", amount: b.total };
        if (main && b.status === "cancelled" && b.cancel && b.cancel.refundStatus === "failed" && refunds.mainAmount(b) > 0) return { action: "retry", amount: refunds.mainAmount(b) };
        return null;
    }
    const planFor = async (pay, b) => refundPlan(pay, b, await RefundPart.findOne({ payment: pay._id, status: "failed" }).sort({ createdAt: 1 }).lean());
    // Send it. Returns { ok, msg }. Every path below claims the payment / booking first, so it can't run twice.
    async function runRefund(plan, pay, b, reason, actor) {
        if (plan.action === "duplicate") {
            const r = await bookingSvc.refundDuplicate(pay, reason);
            if (!r) return { ok: false, msg: "The refund could not be sent. " + ((await Payment.findById(pay._id).lean()).failureReason || "It may already be in progress.") };
            return { ok: true, msg: `Refund of ₹${pay.amount.toLocaleString("en-IN")} sent to the payment provider (${r.refunds.at(-1).providerRefundId}).` };
        }
        if (plan.action === "cancel") {
            const r = await bookingSvc.cancelBooking({ bookingId: b._id, actor, role: "admin", reason });
            const c = (r.booking && r.booking.cancel) || {};
            return { ok: c.refundStatus !== "failed", msg: `Booking ${b.code} cancelled. Refund: ${refunds.LABELS[c.refundStatus] || c.refundStatus}${c.refundId ? " (" + c.refundId + ")" : ""}.` };
        }
        if (plan.action === "part") {
            const x = await refundParts.send(plan.part);
            return { ok: x.status !== "failed", msg: x.status === "failed" ? "The refund could not be sent. " + (x.error || "") : `Refund sent again: ${refunds.LABELS[x.status]}.` };
        }
        const r = await refunds.retry(b);
        return { ok: !!r && r.cancel.refundStatus !== "failed", msg: r ? `Refund sent again: ${refunds.LABELS[r.cancel.refundStatus]}.` : "The refund is already being handled." };
    }

    router.post("/admin/payments/:id/refund", perm("refunds.issue"), recentForMoney, wrapAsync(async (req, res) => {
        idOr404(req.params.id, "Payment");
        const { error, value } = parse(reasonSchema, req.body);
        const back = String(req.body.back || "").startsWith("/admin/payments") ? String(req.body.back).slice(0, 300) : "/admin/payments";
        if (error) { setFlash(req, "error", error.details[0].message); return res.redirect(back); }
        const pay = await Payment.findById(req.params.id);
        if (!pay) throw new Expresserror("Payment not found", 404);
        const b = await Booking.findById(pay.booking);
        const plan = await planFor(pay, b);
        if (!plan) { setFlash(req, "error", "There is nothing to refund on this payment."); return res.redirect(back); }
        // Maker-checker: a large refund waits for a second admin
        if (refundGuard.needsApproval(plan.amount)) {
            try {
                await RefundApproval.create({ payment: pay._id, booking: b && b._id, bookingCode: b && b.code, action: plan.action, amount: plan.amount, reason: value.reason, requestedBy: req.user._id, requestedName: req.user.username });
            } catch (e) {
                if (e.code === 11000) { setFlash(req, "error", "A refund request for this payment is already waiting for approval."); return res.redirect(back); }
                throw e;
            }
            security.log(req, "refund_requested", { user: req.user, meta: { payment: String(pay._id), amount: plan.amount, action: plan.action } });
            await monitor.alert("refund-approval", "A refund is waiting for approval", `${req.user.username} asked to refund ₹${plan.amount.toLocaleString("en-IN")} (${plan.action}${b ? ", " + b.code : ""}). Another finance or super admin must approve it in Admin > Payments.`, { area: "refund" });
            setFlash(req, "success", `This refund (₹${plan.amount.toLocaleString("en-IN")}) is at or above ₹${refundGuard.threshold().toLocaleString("en-IN")}, so it needs a second admin's approval. Nothing has been sent yet.`);
            return res.redirect(back);
        }
        const r = await runRefund(plan, pay, b, value.reason, req.user);
        setFlash(req, r.ok ? "success" : "error", r.msg + (pay.test ? " Test mode: no real money moved." : ""));
        res.redirect(back);
    }));

    // ---------- Refund approvals (maker-checker) ----------
    // Approve: only a different admin than the one who asked. The request is claimed (pending -> approved) before
    // anything is sent, so two approvers clicking together send it once. If the payment changed since it was asked
    // (already refunded, booking cancelled by the guest...), nothing is sent.
    router.post("/admin/refund-approvals/:id/approve", perm("refunds.approve"), recentForMoney, wrapAsync(async (req, res) => {
        idOr404(req.params.id, "Refund request");
        const back = "/admin/payments#approvals";
        const a = await RefundApproval.findOneAndUpdate({ _id: req.params.id, status: "pending", requestedBy: { $ne: req.user._id } },
            { $set: { status: "approved", decidedBy: req.user._id, decidedName: req.user.username, decidedAt: new Date() } }, { returnDocument: "after" });
        if (!a) {
            const x = await RefundApproval.findById(req.params.id).lean();
            setFlash(req, "error", !x ? "Refund request not found." : String(x.requestedBy) === String(req.user._id) && x.status === "pending" ? "You asked for this refund, so a different admin has to approve it." : "This request was already decided.");
            return res.redirect(back);
        }
        const pay = await Payment.findById(a.payment);
        const b = pay && await Booking.findById(pay.booking);
        const plan = pay && await planFor(pay, b);
        let r;
        if (!plan || plan.action !== a.action || plan.amount !== a.amount) r = { ok: false, msg: "The payment changed since this refund was requested, so nothing was sent. Check it and ask again if needed." };
        else r = await runRefund(plan, pay, b, a.reason, req.user);
        await RefundApproval.updateOne({ _id: a._id, status: "approved" }, { $set: { status: r.ok ? "executed" : "failed", result: r.msg.slice(0, 300) } });
        security.log(req, "refund_approved", { user: req.user, meta: { approval: String(a._id), amount: a.amount, ok: r.ok } });
        setFlash(req, r.ok ? "success" : "error", r.msg + (pay && pay.test ? " Test mode: no real money moved." : ""));
        res.redirect(back);
    }));
    // Reject (an approver) or withdraw (the admin who asked)
    router.post("/admin/refund-approvals/:id/reject", perm("refunds.issue"), wrapAsync(async (req, res) => {
        idOr404(req.params.id, "Refund request");
        const note = String(req.body.note || "").trim().slice(0, 300);
        const a = await RefundApproval.findById(req.params.id).lean();
        if (!a) throw new Expresserror("Refund request not found", 404);
        const own = String(a.requestedBy) === String(req.user._id);
        if (!own && !roles.can(req.user, "refunds.approve")) throw new Expresserror("Your admin role doesn't include this.", 403);
        const upd = await RefundApproval.updateOne({ _id: a._id, status: "pending" },
            { $set: { status: own ? "cancelled" : "rejected", decidedBy: req.user._id, decidedName: req.user.username, decidedAt: new Date(), decisionNote: note } });
        setFlash(req, upd.modifiedCount ? "success" : "error", upd.modifiedCount ? (own ? "Refund request withdrawn." : "Refund request rejected. Nothing was sent.") : "This request was already decided.");
        res.redirect("/admin/payments#approvals");
    }));

    // ---------- Operations: errors, scheduled jobs, reconciliation ----------
    const OPS_AREAS = OpsEvent.schema.path("area").enumValues, OPS_LEVELS = OpsEvent.schema.path("level").enumValues;
    router.get("/admin/operations", perm("ops.view"), wrapAsync(async (req, res) => {
        const f = { area: OPS_AREAS.includes(req.query.area) ? req.query.area : "", level: OPS_LEVELS.includes(req.query.level) ? req.query.level : "" };
        const filter = { ...(f.area ? { area: f.area } : {}), ...(f.level ? { level: f.level } : {}) };
        const since = new Date(Date.now() - 24 * 3600 * 1000);
        const [events, open, runs, counts, jobStats] = await Promise.all([
            OpsEvent.find(filter).sort({ at: -1 }).limit(100).lean(),
            reconcile.unresolved(),
            jobLock.lastRuns(),
            OpsEvent.aggregate([{ $match: { at: { $gte: since } } }, { $group: { _id: "$level", n: { $sum: 1 } } }]),
            require("../services/jobs.js").stats()
        ]);
        const env = (k) => !!String(process.env[k] || "").trim();
        res.render("admin/operations.ejs", {
            pageTitle: "Operations", f, events, open, runs, jobStats, AREAS: OPS_AREAS, LEVELS: OPS_LEVELS,
            last24: Object.fromEntries(counts.map(c => [c._id, c.n])),
            // Only whether each setting is present, never its value
            config: [
                ["Error tracking (SENTRY_DSN)", env("SENTRY_DSN"), "Optional. Without it, errors are still kept here and in the server log."],
                ["Ops alert email (OPS_ALERT_EMAIL or SUPPORT_NOTIFY_EMAIL)", env("OPS_ALERT_EMAIL") || env("SUPPORT_NOTIFY_EMAIL"), "Where alerts are emailed. Admins also get a bell notification."],
                ["Scheduler secret (CRON_SECRET)", env("CRON_SECRET"), "Needed for /internal/cron (reconciliation, reminders)."],
                ["Razorpay webhook secret", env("RAZORPAY_WEBHOOK_SECRET"), "Without webhooks, reconciliation is the only way late payments get confirmed."],
                ["Content Security Policy", true, "Mode: " + (process.env.CSP_MODE === "report-only" ? "report-only (old policy enforced, strict one reported)" : "enforce (strict, nonce-based)")],
                ["Large refund approval", true, "Refunds of ₹" + refundGuard.threshold().toLocaleString("en-IN") + " or more need a second admin."],
                ["Bot check (TURNSTILE_SECRET_KEY)", env("TURNSTILE_SECRET_KEY") && env("TURNSTILE_SITE_KEY"), "Optional. Shown only to risky login / signup attempts."]
            ]
        });
    }));
    router.post("/admin/operations/reconcile", perm("reconcile.run"), wrapAsync(async (req, res) => {
        const r = await reconcile.run();
        if (r && r.skipped) setFlash(req, "error", "A reconciliation run is already in progress. Try again in a few minutes.");
        else setFlash(req, "success", `Reconciliation done. Payments: ${r.payments.checked} checked, ${r.payments.confirmed} confirmed, ${r.payments.discrepancies} need you. Refunds: ${r.refunds.checked} checked, ${r.refunds.resolved + r.refunds.updated} updated, ${r.refunds.discrepancies} need you.${r.payments.errors + r.refunds.errors ? " Some checks couldn't reach the gateway and will be retried." : ""}`);
        res.redirect("/admin/operations");
    }));
    // Sends one test email to the alert address, so an admin can check alerts really arrive.
    // It is not an incident (nothing is logged as critical) and is limited to 3 per 10 minutes.
    router.post("/admin/operations/test-alert", perm("ops.view"), wrapAsync(async (req, res) => {
        const to = String(process.env.OPS_ALERT_EMAIL || process.env.SUPPORT_NOTIFY_EMAIL || "").trim();
        if (!to) { setFlash(req, "error", "No alert email is set. Add OPS_ALERT_EMAIL in Vercel (Production), redeploy, then try again."); return res.redirect("/admin/operations"); }
        const g = await require("../services/adminAlerts.js").gate("test-alert");
        if (g.count > 3) { setFlash(req, "error", "Test alerts were sent a moment ago. Please wait 10 minutes before sending another."); return res.redirect("/admin/operations"); }
        const { sendMail } = require("../utils/mailer.js");
        const base = (process.env.BASE_URL || "").replace(/\/$/, "");
        const r = await sendMail({ to, subject: "[Stayora alert] Test alert", text: `This is a test alert sent by ${req.user.username} from Admin > Operations. If you can read this, Stayora's alert emails reach you.\n\nOpen: ${base}/admin/operations` });
        if (r && r.ok) setFlash(req, "success", "Test alert sent. Check the alert inbox (and its spam folder).");
        else if (r && r.queued) setFlash(req, "error", "The mail server didn't accept it right now. It will be retried automatically.");
        else setFlash(req, "error", "The test alert couldn't be sent: email (SMTP) isn't working. Check SMTP_HOST, SMTP_USER and SMTP_PASS.");
        require("../utils/monitor.js").event("other", "Test alert email sent", { level: "info", req, meta: { ok: !!(r && r.ok) } }).catch(() => { });
        res.redirect("/admin/operations");
    }));
    router.post("/admin/operations/payments/:id/resolve", perm("reconcile.run"), wrapAsync(async (req, res) => {
        idOr404(req.params.id, "Payment");
        const { error, value } = parse(reasonSchema, { reason: req.body.note });
        if (error) { setFlash(req, "error", "Write what you checked and decided (at least 5 characters)."); return res.redirect("/admin/operations#open"); }
        const p = await reconcile.markResolved(req.params.id, req.user, value.reason);
        setFlash(req, p ? "success" : "error", p ? "Marked as resolved. Nothing was charged or refunded by this." : "This item was already resolved.");
        res.redirect("/admin/operations#open");
    }));

    // ---------- Admin roles (super admins only) ----------
    router.get("/admin/roles", perm("roles.manage"), wrapAsync(async (req, res) => {
        const admins = await User.find({ role: "admin" }).select("username email adminRole totpEnabled createdAt").sort({ username: 1 }).limit(200).lean();
        res.render("admin/roles.ejs", { pageTitle: "Admin roles", admins, ROLES: roles.ROLES, LABELS: roles.LABELS, PERMISSIONS: roles.PERMISSIONS, roleOf: roles.roleOf });
    }));
    router.post("/admin/roles/:id", perm("roles.manage"), recentForMoney, wrapAsync(async (req, res) => {
        idOr404(req.params.id, "User");
        const role = String(req.body.adminRole || "");
        if (!roles.ROLES.includes(role)) { setFlash(req, "error", "Choose a role."); return res.redirect("/admin/roles"); }
        // You can't change your own role: a super admin can't lock themselves (or the last super admin) out by mistake
        if (String(req.params.id) === String(req.user._id)) { setFlash(req, "error", "You can't change your own role. Ask another super admin."); return res.redirect("/admin/roles"); }
        const u = await User.findOne({ _id: req.params.id, role: "admin" }).select("username adminRole role");
        if (!u) throw new Expresserror("Admin not found", 404);
        const before = roles.roleOf(u);
        if (before === "super" && role !== "super") {
            const supers = await User.countDocuments({ role: "admin", $or: [{ adminRole: "super" }, { adminRole: { $exists: false } }, { adminRole: null }] });
            if (supers <= 1) { setFlash(req, "error", "There must always be at least one super admin."); return res.redirect("/admin/roles"); }
        }
        u.adminRole = role;
        await u.save();
        security.log(req, "admin_role_changed", { user: req.user, meta: { target: String(u._id), from: before, to: role } });
        setFlash(req, "success", `${u.username} is now: ${roles.LABELS[role]}.`);
        res.redirect("/admin/roles");
    }));

    router.post("/admin/listings/:id/approve", perm("listings.review"), wrapAsync((req, res) => decide(req, res, true)));
    router.post("/admin/listings/:id/reject", perm("listings.review"), wrapAsync((req, res) => decide(req, res, false)));

    // Mark a listing as a sample (demo) or a real property. Demo listings can't be booked when real payments are on.
    router.post("/admin/listings/:id/demo", perm("listings.moderate"), wrapAsync(async (req, res) => {
        idOr404(req.params.id, "Listing");
        const demo = req.body.demo === "yes";
        const r = await Listing.updateOne({ _id: req.params.id }, { $set: { demo } });
        if (!r.matchedCount) throw new Expresserror("Listing not found", 404);
        clearCache();
        setFlash(req, "success", demo ? "Marked as a demo listing. Its bookings use the test checkout, so no real money is taken." : "Marked as a real property. New bookings are paid with real money when real payments are on.");
        res.redirect(`/listings/${req.params.id}#demo`);
    }));

    router.post("/admin/listings/:id/unhide", perm("listings.moderate"), wrapAsync(async (req, res) => {
        idOr404(req.params.id, "Listing");
        await Listing.updateOne({ _id: req.params.id }, { $set: { hidden: false }, $unset: { hiddenReason: 1 } });
        setFlash(req, "success", "Listing is visible again.");
        res.redirect("/admin#reports");
    }));

    router.post("/admin/messages/:id/delete", perm("messages.handle"), wrapAsync(async (req, res) => {
        idOr404(req.params.id, "Message");
        await ContactMessage.deleteOne({ _id: req.params.id });
        setFlash(req, "success", "Message deleted.");
        res.redirect("/admin#messages");
    }));

    return router;
};
