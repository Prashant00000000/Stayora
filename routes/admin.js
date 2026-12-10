// Admin panel: platform stats, users (suspend), bookings, contact messages.
// Admin banane ke liye:  node scripts/make-admin.js <username>
const express = require("express");
const mongoose = require("mongoose");
const pricing = require("../utils/pricing.js");

module.exports = function ({ User, Listing, Booking, ContactMessage, wrapAsync, Expresserror, isLoggedIn, requireAdmin, setFlash }) {
    const router = express.Router();
    router.use("/admin", isLoggedIn, requireAdmin);

    router.get("/admin", wrapAsync(async (req, res) => {
        const [users, listings, confirmed, gmv, recentBookings, recentUsers, messages] = await Promise.all([
            User.estimatedDocumentCount(), Listing.estimatedDocumentCount(),
            Booking.countDocuments({ status: "confirmed" }),
            // Platform ke paas jo paisa ruka: confirmed ka poora total, aur cancel hui paid bookings ka (total - refund).
            // Service fee tabhi gini jaati hai jab wo refund mein wapas nahi gayi. Poora refund / unpaid bookings 0.
            Booking.aggregate([
                { $match: { $or: [{ status: "confirmed" }, { status: "cancelled", paymentStatus: { $in: ["paid", "partially_refunded"] } }] } },
                { $addFields: { kept: { $cond: [{ $eq: ["$status", "confirmed"] }, "$total", { $max: [0, { $subtract: ["$total", { $ifNull: ["$cancel.refundAmount", 0] }] }] }] } } },
                { $group: { _id: null, gmv: { $sum: "$kept" }, fees: { $sum: { $min: ["$serviceFee", "$kept"] } } } }
            ]),
            Booking.find({ status: { $in: ["confirmed", "cancelled"] } }).sort({ createdAt: -1 }).limit(15).lean(),
            User.find().sort({ createdAt: -1 }).limit(15).select("username email role disabled emailVerified phoneVerified createdAt").lean(),
            ContactMessage.find().sort({ createdAt: -1 }).limit(20).lean()
        ]);
        const now = new Date();
        recentBookings.forEach(b => { b.stage = pricing.stageOf(b, now); });
        res.render("admin/dashboard.ejs", {
            pageTitle: "Admin", recentBookings, recentUsers, messages,
            stats: { users, listings, confirmed, gmv: (gmv[0] && gmv[0].gmv) || 0, fees: (gmv[0] && gmv[0].fees) || 0 }
        });
    }));

    router.post("/admin/users/:id/toggle", wrapAsync(async (req, res) => {
        if (!mongoose.isValidObjectId(req.params.id)) throw new Expresserror("User not found", 404);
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

    router.post("/admin/messages/:id/delete", wrapAsync(async (req, res) => {
        if (!mongoose.isValidObjectId(req.params.id)) throw new Expresserror("Message not found", 404);
        await ContactMessage.deleteOne({ _id: req.params.id });
        setFlash(req, "success", "Message deleted.");
        res.redirect("/admin#messages");
    }));

    return router;
};
