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
}).custom((v, h) => (v.kind === "percent" && v.value > 90) ? h.message("A percent coupon can give at most 90% off") : v);

const reasonSchema = Joi.object({ reason: Joi.string().trim().min(5).max(300).required().messages({ "string.min": "Write a reason (at least 5 characters)", "string.empty": "Write a reason", "any.required": "Write a reason" }) });
const actSchema = Joi.object({ action: Joi.string().valid("dismiss", "remove", "hide", "warn").required(), reason: Joi.string().trim().allow("").max(300).default("") });

module.exports = function ({ User, Listing, Booking, ContactMessage, wrapAsync, Expresserror, isLoggedIn, requireAdmin, setFlash }) {
    const router = express.Router();
    router.use("/admin", isLoggedIn, requireAdmin);
    // Every admin change goes in the security log (who, what, when). GET pages are not logged.
    router.use("/admin", (req, res, next) => { if (req.method !== "GET") security.log(req, "admin_action", { user: req.user, meta: { action: req.method + " " + req.path.slice(0, 120) } }); next(); });
    const parse = (schema, src) => schema.validate(src, { abortEarly: true, stripUnknown: true });
    const idOr404 = (id, what) => { if (!mongoose.isValidObjectId(id)) throw new Expresserror(what + " not found", 404); };

    router.get("/admin", wrapAsync(async (req, res) => {
        const [users, listings, confirmed, gmv, recentBookings, recentUsers, messages, coupons, reports, hiddenListings, pendingListings, supportOpen, supportUrgent, failedRefunds, annList] = await Promise.all([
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
            Announcement.find().sort({ createdAt: -1 }).limit(10).lean()
        ]);
        const now = new Date();
        recentBookings.forEach(b => { b.stage = pricing.stageOf(b, now); });
        res.render("admin/dashboard.ejs", {
            pageTitle: "Admin", failedRefunds, annList, AUDIENCES: Announcement.AUDIENCES, LEVELS: Announcement.LEVELS, recentBookings, recentUsers, messages, coupons, reports, hiddenListings, pendingListings, REASONS: Report.REASONS,
            stats: { users, listings, confirmed, gmv: (gmv[0] && gmv[0].gmv) || 0, fees: (gmv[0] && gmv[0].fees) || 0, openReports: reports.length, supportOpen, supportUrgent }
        });
    }));

    // ---------- Users ----------
    router.post("/admin/users/:id/toggle", wrapAsync(async (req, res) => {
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

    router.post("/admin/users/:id/warn", wrapAsync(async (req, res) => {
        idOr404(req.params.id, "User");
        const { error, value } = parse(reasonSchema, req.body);
        if (error) { setFlash(req, "error", error.details[0].message); return res.redirect("/admin#users"); }
        if (String(req.params.id) === String(req.user._id)) { setFlash(req, "error", "You can't warn yourself."); return res.redirect("/admin#users"); }
        const u = await warnUser(req, req.params.id, value.reason);
        setFlash(req, "success", `Warning sent to ${u.username}.`);
        res.redirect("/admin#users");
    }));

    // ---------- Bookings CSV ----------
    router.get("/admin/bookings.csv", wrapAsync(async (req, res) => {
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
    router.post("/admin/coupons", wrapAsync(async (req, res) => {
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

    router.post("/admin/coupons/:id/toggle", wrapAsync(async (req, res) => {
        idOr404(req.params.id, "Coupon");
        const c = await Coupon.findById(req.params.id);
        if (!c) throw new Expresserror("Coupon not found", 404);
        c.active = !c.active;
        await c.save();
        setFlash(req, "success", `Coupon ${c.code} is now ${c.active ? "active" : "turned off"}.`);
        res.redirect("/admin#coupons");
    }));

    // ---------- Reports (flags) ----------
    router.post("/admin/reports/:id", wrapAsync(async (req, res) => {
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
            await Review.deleteOne({ _id: r.target });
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
        if (l.owner && l.owner.email) sendMail({ to: l.owner.email, ...templates.listingDecision(l.owner, l, approved, value.reason, link) }).catch(e => console.error("[listing decision mail]", e.message));
        setFlash(req, "success", approved ? `"${l.title}" is approved and now live.` : `"${l.title}" was rejected. The host has been told.`);
        res.redirect("/admin#approvals");
    }
    router.post("/admin/listings/:id/approve", wrapAsync((req, res) => decide(req, res, true)));
    router.post("/admin/listings/:id/reject", wrapAsync((req, res) => decide(req, res, false)));

    router.post("/admin/listings/:id/unhide", wrapAsync(async (req, res) => {
        idOr404(req.params.id, "Listing");
        await Listing.updateOne({ _id: req.params.id }, { $set: { hidden: false }, $unset: { hiddenReason: 1 } });
        setFlash(req, "success", "Listing is visible again.");
        res.redirect("/admin#reports");
    }));

    router.post("/admin/messages/:id/delete", wrapAsync(async (req, res) => {
        idOr404(req.params.id, "Message");
        await ContactMessage.deleteOne({ _id: req.params.id });
        setFlash(req, "success", "Message deleted.");
        res.redirect("/admin#messages");
    }));

    return router;
};
