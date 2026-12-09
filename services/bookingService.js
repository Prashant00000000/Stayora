// Booking ka dimaag: dates lock karna (double-booking se bachav), payment ke baad confirm, cancel + refund.
//
// Concurrency kaise handle hoti hai?
//   1. Har raat ek document (BookingNight) aur {listing, night} par UNIQUE index. Ek raat do logon ko mil hi nahi sakti.
//   2. Booking "pending_payment" mein 15 minute dates hold rehti hain (expireAt + TTL index).
//   3. Status badalne wale kaam atomic hain: findOneAndUpdate({status: "pending_payment"}) sirf ek hi request jeetegi,
//      isliye browser aur webhook dono se payment aaye to bhi booking ek hi baar confirm hogi.
const mongoose = require("mongoose");
const Booking = require("../Models/booking.js");
const BookingNight = require("../Models/bookingNight.js");
const Payment = require("../Models/payment.js");
const User = require("../Models/user.js");
const Listing = require("../Models/listing.js");
const Expresserror = require("../utils/ExpressError.js");
const pricing = require("../utils/pricing.js");
const { bookingCode, decrypt } = require("../utils/crypto.js");
const payments = require("./payments.js");
const { sendMail, templates } = require("../utils/mailer.js");
const { sendSms } = require("../utils/sms.js");

const baseUrl = () => (process.env.BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const freeNow = () => ({ $or: [{ expireAt: { $exists: false } }, { expireAt: null }, { expireAt: { $gt: new Date() } }] });

// Expire ho chuki holds saaf karo (TTL index 60 second late ho sakta hai, isliye hum khud bhi dekhte hain)
async function sweepExpired() {
    const now = new Date();
    const stale = await Booking.find({ status: "pending_payment", holdExpiresAt: { $lte: now } }).select("_id").lean();
    if (!stale.length) return 0;
    const ids = stale.map(b => b._id);
    await Booking.updateMany({ _id: { $in: ids }, status: "pending_payment" }, { status: "expired" });
    await BookingNight.deleteMany({ booking: { $in: ids }, expireAt: { $lte: now } });
    return ids.length;
}

// Kya ye raatein khaali hain? (sirf dekhne ke liye; asli guarantee unique index deta hai)
async function nightsFree(listingId, nights) {
    const clash = await BookingNight.exists({ listing: listingId, night: { $in: nights }, ...freeNow() });
    return !clash;
}

// Booked/blocked raatein calendar ke liye
async function unavailableNights(listingId, from, to) {
    const rows = await BookingNight.find({ listing: listingId, night: { $gte: from, $lt: to }, ...freeNow() }).select("night").lean();
    return rows.map(r => pricing.toISO(r.night));
}

// Raatein lock karo. Conflict ho to { conflict: true }. Hold hone par holdUntil do, permanent ke liye null.
async function lockNights({ listingId, bookingId, nights, holdUntil }) {
    const now = new Date();
    // Purani expired holds jo abhi TTL se nahi hati, unhe saaf karo taaki wo dates dobara mil sakein
    const stale = await BookingNight.find({ listing: listingId, night: { $in: nights }, expireAt: { $lte: now } }).select("booking").lean();
    if (stale.length) {
        await BookingNight.deleteMany({ listing: listingId, night: { $in: nights }, expireAt: { $lte: now } });
        const ids = [...new Set(stale.map(s => s.booking).filter(Boolean).map(String))];
        if (ids.length) await Booking.updateMany({ _id: { $in: ids }, status: "pending_payment" }, { status: "expired" });
    }
    const docs = nights.map(night => ({ listing: listingId, night, booking: bookingId, ...(holdUntil ? { expireAt: holdUntil } : {}) }));
    try {
        await BookingNight.insertMany(docs, { ordered: true });
        return { ok: true };
    } catch (err) {
        await BookingNight.deleteMany({ booking: bookingId });   // jo raatein lag gayi thi wapas hatao (all-or-nothing)
        if (err && (err.code === 11000 || (err.writeErrors && err.writeErrors.some(w => w.code === 11000)))) return { conflict: true };
        throw err;
    }
}

// Naya booking: dates hold karo aur pending_payment booking banao
async function createBooking({ listing, user, stay, guests, note }) {
    if (listing.owner && String(listing.owner._id || listing.owner) === String(user._id)) throw new Expresserror("You can't book your own listing.", 400);
    if (guests > (listing.guests || 2)) throw new Expresserror(`This place hosts up to ${listing.guests || 2} guests.`, 400);

    const q = pricing.quote(listing.price, stay.nights);
    if (q.total <= 0) throw new Expresserror("This listing has no price set, so it can't be booked yet.", 400);

    const nights = pricing.enumerateNights(stay.checkIn, stay.nights);
    const _id = new mongoose.Types.ObjectId();
    const holdUntil = new Date(Date.now() + pricing.RULES.HOLD_MINUTES * 60000);

    const lock = await lockNights({ listingId: listing._id, bookingId: _id, nights, holdUntil });
    if (lock.conflict) throw new Expresserror("Sorry, those dates were just taken. Please pick different dates.", 409);

    const img = (Array.isArray(listing.images) && listing.images[0]) || (typeof listing.image === "string" ? listing.image : (listing.image && listing.image.url) || "");
    try {
        return await Booking.create({
            _id, code: bookingCode(),
            listing: listing._id, guest: user._id, host: listing.owner && (listing.owner._id || listing.owner),
            checkIn: stay.checkIn, checkOut: stay.checkOut, nights: stay.nights, guests,
            ...q, status: "pending_payment", paymentStatus: "unpaid", holdExpiresAt: holdUntil,
            guestName: user.name || user.username, guestEmail: user.email, note: note || undefined,
            snapshot: { title: listing.title, location: listing.location, country: listing.country, image: img }
        });
    } catch (e) {
        await BookingNight.deleteMany({ booking: _id });
        throw e;
    }
}

// Payment record banao ya wahi wapas do (idempotent: same payment id dobara aaye to duplicate nahi banega)
async function recordPayment({ booking, user, provider, orderId, paymentId, method, brand, last4, status, failureReason }) {
    if (paymentId) {
        const existing = await Payment.findOne({ providerPaymentId: paymentId });
        if (existing) return existing;
    }
    try {
        return await Payment.create({
            booking: booking._id, user: user._id || user, provider, providerOrderId: orderId, providerPaymentId: paymentId,
            amount: booking.total, method: method || "other", brand, last4, status, failureReason
        });
    } catch (e) {
        if (e.code === 11000 && paymentId) return await Payment.findOne({ providerPaymentId: paymentId });
        throw e;
    }
}

// Payment safal hui: booking confirm karo (browser verify aur webhook dono yahi call karte hain)
async function confirmPaid(bookingId, payment) {
    let b = await Booking.findById(bookingId);
    if (!b) throw new Expresserror("Booking not found", 404);
    if (b.status === "confirmed") return { booking: b, already: true };

    if (b.status === "cancelled") {
        // Cancel ho chuki booking par payment aayi: paisa wapas
        await autoRefund(b, payment, "Booking was cancelled before payment arrived");
        return { booking: b, refunded: true };
    }

    // Hold khatam ho gaya ho to raatein dobara lock karne ki koshish
    const have = await BookingNight.countDocuments({ booking: b._id });
    if (have < b.nights) {
        await BookingNight.deleteMany({ booking: b._id });
        const lock = await lockNights({ listingId: b.listing, bookingId: b._id, nights: pricing.enumerateNights(b.checkIn, b.nights), holdUntil: null });
        if (lock.conflict) {
            await Booking.updateOne({ _id: b._id }, { status: "cancelled", paymentStatus: "paid", cancel: { at: new Date(), byRole: "system", reason: "Dates were taken while payment was processing", refundPercent: 100, refundAmount: b.total } });
            await autoRefund(b, payment, "Dates were taken while payment was processing");
            return { booking: await Booking.findById(b._id), refunded: true };
        }
    }

    const upd = await Booking.findOneAndUpdate(
        { _id: b._id, status: { $in: ["pending_payment", "expired"] } },
        { status: "confirmed", paymentStatus: "paid", payment: payment._id, $unset: { holdExpiresAt: 1 } },
        { new: true }
    );
    if (!upd) return { booking: await Booking.findById(b._id), already: true };   // dusri request ne pehle confirm kar diya

    await BookingNight.updateMany({ booking: b._id }, { $unset: { expireAt: 1 } });   // ab permanent lock
    await Payment.updateOne({ _id: payment._id }, { status: "paid" });
    notifyConfirmed(upd._id).catch(e => console.error("[notify]", e.message));
    return { booking: upd };
}

async function autoRefund(booking, payment, reason) {
    try {
        const r = await payments.refund({ provider: payment.provider, paymentId: payment.providerPaymentId, amountRupees: booking.total });
        await Payment.updateOne({ _id: payment._id }, { status: "refunded", $push: { refunds: { providerRefundId: r.id, amount: booking.total, status: r.status } } });
        await Booking.updateOne({ _id: booking._id }, { paymentStatus: "refunded", "cancel.refundStatus": "processed" });
    } catch (e) {
        console.error("[refund] auto refund fail:", booking.code, e.message);
        await Booking.updateOne({ _id: booking._id }, { "cancel.refundStatus": "failed" });
    }
}

// Guest/host/admin cancel. role: "guest" | "host" | "admin"
async function cancelBooking({ bookingId, actor, role, reason }) {
    const b = await Booking.findById(bookingId);
    if (!b) throw new Expresserror("Booking not found", 404);
    const stage = pricing.stageOf(b);
    if (!["pending_payment", "confirmed"].includes(stage)) throw new Expresserror("This booking can no longer be cancelled.", 409);

    const refund = pricing.refundFor(b, role);
    const upd = await Booking.findOneAndUpdate(
        { _id: b._id, status: { $in: ["pending_payment", "confirmed"] } },
        { status: "cancelled", $unset: { holdExpiresAt: 1 },
          cancel: { at: new Date(), by: actor._id, byRole: role, reason: (reason || "").slice(0, 300), refundPercent: refund.percent, refundAmount: refund.amount, refundStatus: "none" } },
        { new: true }
    );
    if (!upd) throw new Expresserror("This booking was just updated. Please refresh.", 409);

    await BookingNight.deleteMany({ booking: b._id });   // raatein dobara bookable

    if (b.paymentStatus === "paid" && refund.amount > 0 && b.payment) {
        const pay = await Payment.findById(b.payment);
        try {
            const r = await payments.refund({ provider: pay.provider, paymentId: pay.providerPaymentId, amountRupees: refund.amount });
            const full = refund.amount >= b.total;
            await Payment.updateOne({ _id: pay._id }, { status: full ? "refunded" : "partial_refund", $push: { refunds: { providerRefundId: r.id, amount: refund.amount, status: r.status } } });
            await Booking.updateOne({ _id: b._id }, { paymentStatus: full ? "refunded" : "partially_refunded", "cancel.refundStatus": "processed" });
        } catch (e) {
            console.error("[refund] fail:", b.code, e.message);
            await Booking.updateOne({ _id: b._id }, { "cancel.refundStatus": "failed" });
        }
    }
    const fresh = await Booking.findById(b._id);
    notifyCancelled(fresh, role).catch(e => console.error("[notify]", e.message));
    return { booking: fresh, refund };
}

// ---------- Notifications (fail ho to bhi booking par asar nahi) ----------
async function notifyConfirmed(bookingId) {
    const { buildSlip } = require("../utils/pdf.js");
    const b = await Booking.findById(bookingId);
    if (!b) return;
    const [guest, host, pay] = await Promise.all([
        User.findById(b.guest).select("+phoneEnc username email name phoneVerified"),
        b.host ? User.findById(b.host).select("username email name") : null,
        b.payment ? Payment.findById(b.payment) : null
    ]);
    const link = `${baseUrl()}/bookings/${b._id}`;
    let pdf;
    try { pdf = await buildSlip(b, pay, { hostName: host && (host.name || host.username), baseUrl: baseUrl() }); } catch (e) { console.error("[pdf]", e.message); }
    const gm = templates.bookingConfirmed(b, link);
    if (guest && guest.email) await sendMail({ to: guest.email, ...gm, attachments: pdf ? [{ filename: `Stayora-${b.code}.pdf`, content: pdf, contentType: "application/pdf" }] : [] });
    if (host && host.email) { const hm = templates.newBookingHost(b, `${baseUrl()}/host`); await sendMail({ to: host.email, ...hm }); }
    if (guest && guest.phoneVerified && guest.phoneEnc) {
        const num = decrypt(guest.phoneEnc);
        if (num) await sendSms(num, `Stayora: booking ${b.code} confirmed for ${b.snapshot && b.snapshot.title}. Check-in ${pricing.toISO(b.checkIn)}. Details: ${link}`);
    }
}

async function notifyCancelled(b, role) {
    const [guest, host] = await Promise.all([User.findById(b.guest).select("email"), b.host ? User.findById(b.host).select("email") : null]);
    const m = templates.bookingCancelled(b, role === "guest" ? "the guest" : role === "host" ? "the host" : "Stayora", `${baseUrl()}/bookings/${b._id}`);
    if (guest && guest.email) await sendMail({ to: guest.email, ...m });
    if (host && host.email && role === "guest") await sendMail({ to: host.email, ...m });
}

module.exports = { sweepExpired, nightsFree, unavailableNights, lockNights, createBooking, recordPayment, confirmPaid, cancelBooking, notifyConfirmed, freeNow };
