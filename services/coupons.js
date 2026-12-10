// Coupon codes: check, use (reserve) aur wapas (release).
//
// Ek coupon booking banate hi "use" ho jata hai (usedCount +1, atomic, maxUses se upar kabhi nahi).
// Booking bina stay ke khatam ho (payment ka time nikal gaya ya cancel), to use wapas mil jata hai.
// Har booking ka coupon sirf ek baar wapas hota hai (couponReleased flag), chahe sweeper aur cancel ek saath chalein.
const Coupon = require("../Models/coupon.js");
const Booking = require("../Models/booking.js");
const Expresserror = require("../utils/ExpressError.js");
const pricing = require("../utils/pricing.js");

const normalize = (code) => (typeof code === "string" ? code.trim().toUpperCase().replace(/\s+/g, "") : "");
const fail = (msg) => { throw new Expresserror(msg, 400); };

// Coupon is booking (room charges = subtotal, service fee) par lag sakta hai? Na lage to saaf wajah ke saath 400.
async function check(code, user, { subtotal, serviceFee }) {
    const c = normalize(code);
    if (!c) return null;
    if (!/^[A-Z0-9]{3,20}$/.test(c)) fail("That coupon code isn't valid.");
    const coupon = await Coupon.findOne({ code: c }).lean();
    if (!coupon || !coupon.active) fail("That coupon code isn't valid.");
    if (coupon.validUntil && new Date(coupon.validUntil) < new Date()) fail("That coupon has expired.");
    if (coupon.maxUses > 0 && coupon.usedCount >= coupon.maxUses) fail("That coupon has been fully used.");
    if (coupon.minAmount > 0 && subtotal < coupon.minAmount) fail(`This coupon needs room charges of at least ₹${coupon.minAmount.toLocaleString("en-IN")}.`);
    if (user) {
        const used = await Booking.exists({
            guest: user._id, couponCode: c,
            $or: [{ status: { $in: ["pending_payment", "confirmed"] } }, { status: { $in: ["cancelled", "expired"] }, couponReleased: { $ne: true } }]
        });
        if (used) fail("You have already used this coupon.");
    }
    if (!pricing.couponAmount(coupon, subtotal, serviceFee)) fail("This coupon gives no discount on this stay.");
    return coupon;
}

// Ek use pakka karo. Aakhri use ke liye do log ek saath aayein to sirf ek ko milega.
async function reserve(coupon) {
    const r = await Coupon.updateOne(
        { _id: coupon._id, active: true, $or: [{ maxUses: 0 }, { $expr: { $lt: ["$usedCount", "$maxUses"] } }] },
        { $inc: { usedCount: 1 } }
    );
    if (!r.modifiedCount) fail("That coupon has been fully used.");
}

// Booking bani hi nahi (dates chali gayi): seedha use wapas
const unreserve = (code) => Coupon.updateOne({ code, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 } });

// Cancel / expire hui bookings ke coupon wapas karo. filter: Booking ka filter (jaise { _id: { $in: ids } })
async function releaseFor(filter) {
    const rows = await Booking.find({ ...filter, couponCode: { $type: "string" }, couponReleased: { $ne: true }, status: { $in: ["cancelled", "expired"] } })
        .select("_id couponCode").lean();
    for (const b of rows) {
        const r = await Booking.updateOne({ _id: b._id, couponReleased: { $ne: true }, status: { $in: ["cancelled", "expired"] } }, { $set: { couponReleased: true } });
        if (r.modifiedCount) await unreserve(b.couponCode);
    }
}

// Expire hui booking ki payment der se aayi aur booking confirm ho gayi: coupon ka use dobara gino
async function reclaim(booking) {
    if (!booking.couponCode) return;
    const r = await Booking.updateOne({ _id: booking._id, couponReleased: true }, { $set: { couponReleased: false } });
    if (r.modifiedCount) await Coupon.updateOne({ code: booking.couponCode }, { $inc: { usedCount: 1 } });
}

module.exports = { normalize, check, reserve, unreserve, releaseFor, reclaim };
