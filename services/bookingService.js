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
const cryptoUtil = require("../utils/crypto.js");   // cryptoUtil.bookingCode() module se bulate hain (tests stub kar sakein)
const { decrypt } = cryptoUtil;
const payments = require("./payments.js");
const { sendMail, templates } = require("../utils/mailer.js");
const { sendSms } = require("../utils/sms.js");
const coupons = require("./coupons.js");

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
    await coupons.releaseFor({ _id: { $in: ids } });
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

const isDupKey = (err) => !!err && (err.code === 11000 || (Array.isArray(err.writeErrors) && err.writeErrors.some(w => w.code === 11000)));

// Purani expired holds jo abhi TTL se nahi hati, unhe saaf karo taaki wo dates dobara mil sakein.
// keepBooking: is booking ki apni raatein mat hatao (confirmPaid unhe dobara permanent karega).
async function clearStaleHolds(listingId, nights, keepBooking) {
    const now = new Date();
    const filter = { listing: listingId, night: { $in: nights }, expireAt: { $lte: now }, ...(keepBooking ? { booking: { $ne: keepBooking } } : {}) };
    const stale = await BookingNight.find(filter).select("booking").lean();
    if (!stale.length) return;
    await BookingNight.deleteMany(filter);
    const ids = [...new Set(stale.map(s => s.booking).filter(Boolean).map(String))];
    if (ids.length) {
        await Booking.updateMany({ _id: { $in: ids }, status: "pending_payment" }, { status: "expired" });
        await coupons.releaseFor({ _id: { $in: ids } });
    }
}

// Raatein lock karo. Conflict ho to { conflict: true }. Hold hone par holdUntil do, permanent ke liye null.
// Sirf NAYI booking ke liye (bookingId kisi aur request ke paas nahi hota, isliye rollback mein poori booking hatana safe hai).
async function lockNights({ listingId, bookingId, nights, holdUntil }) {
    await clearStaleHolds(listingId, nights);
    const docs = nights.map(night => ({ listing: listingId, night, booking: bookingId, ...(holdUntil ? { expireAt: holdUntil } : {}) }));
    try {
        await BookingNight.insertMany(docs, { ordered: true });
        return { ok: true };
    } catch (err) {
        await BookingNight.deleteMany({ booking: bookingId });   // jo raatein lag gayi thi wapas hatao (all-or-nothing)
        if (isDupKey(err)) return { conflict: true };
        throw err;
    }
}

// Payment aane tak hold khatam ho gaya: raatein dobara PERMANENT lock karo.
// Browser aur webhook ye ek saath chala sakte hain, isliye kuch bhi delete nahi karte: har raat ka upsert
// filter mein isi booking ka id rakhta hai. Raat pehle se isi booking ki hai to bas match ho jaati hai;
// kisi aur booking ki hai to unique index duplicate-key deta hai = asli conflict.
async function relockNights(b) {
    const nights = pricing.enumerateNights(b.checkIn, b.nights);
    await clearStaleHolds(b.listing, nights, b._id);
    const ops = nights.map(night => ({
        updateOne: { filter: { listing: b.listing, night, booking: b._id }, update: { $unset: { expireAt: 1 } }, upsert: true }
    }));
    // Do requests ek hi raat ek saath upsert karein to dheemi wali ko bhi duplicate-key milta hai, jabki raat
    // isi booking ki hai. Dobara chalane par wo match ho jaati hai; kisi aur booking ki raat har baar fail hogi.
    for (let attempt = 1; ; attempt++) {
        try {
            await BookingNight.bulkWrite(ops, { ordered: true });
            return { ok: true };
        } catch (err) {
            if (!isDupKey(err)) throw err;
            if (attempt >= 3) return { conflict: true };
        }
    }
}

// confirmPaid haar gaya (booking ab pending/expired nahi rahi). Dekho paisa phansa to nahi.
async function settleLostRace(bookingId, payment) {
    const fresh = await Booking.findById(bookingId);
    if (fresh.status === "cancelled" && String(fresh.payment || "") !== String(payment._id)) {
        // Booking cancel ho gayi aur ye payment kabhi booking se judi hi nahi: cancelBooking ne iska refund nahi kiya
        await BookingNight.deleteMany({ booking: fresh._id });   // relock ne jo raatein pakdi thi, chhod do
        await autoRefund(fresh, payment, "Booking was cancelled before payment arrived");
        return { booking: await Booking.findById(fresh._id), refunded: true };
    }
    return { booking: fresh, already: true };   // dusri request ne pehle confirm kar diya
}

// Naya booking: dates hold karo aur pending_payment booking banao
async function createBooking({ listing, user, stay, guests, note, couponCode }) {
    if (listing.owner && String(listing.owner._id || listing.owner) === String(user._id)) throw new Expresserror("You can't book your own listing.", 400);
    if (guests > (listing.guests || 2)) throw new Expresserror(`This place hosts up to ${listing.guests || 2} guests.`, 400);
    // Suspended host ki listing par booking/payment nahi (User record hi asli source hai, flag peeche reh jaye tab bhi)
    const ownerId = listing.owner && (listing.owner._id || listing.owner);
    // Bina owner ki (seed/demo) listing: koi host nahi jo booking dekhe, check-in karaye ya paisa le
    if (!ownerId) throw new Expresserror("This is a demo listing and can't be booked.", 409);
    if (listing.ownerSuspended || listing.hidden || (ownerId && await User.exists({ _id: ownerId, disabled: true }))) {
        throw new Expresserror("This listing isn't taking bookings right now.", 409);
    }

    const minN = Number(listing.minNights) || 1;
    if (stay.nights < minN) throw new Expresserror(`This place needs a stay of at least ${minN} nights.`, 400);

    const plain = pricing.quoteFor(listing, stay);
    if (plain.total <= 0) throw new Expresserror("This listing has no price set, so it can't be booked yet.", 400);
    const coupon = couponCode ? await coupons.check(couponCode, user, plain) : null;
    const q = coupon ? pricing.quoteFor(listing, stay, coupon) : plain;
    if (q.total <= 0) throw new Expresserror("This coupon can't be used on this stay.", 400);

    const nights = pricing.enumerateNights(stay.checkIn, stay.nights);
    const _id = new mongoose.Types.ObjectId();
    const holdUntil = new Date(Date.now() + pricing.RULES.HOLD_MINUTES * 60000);

    const lock = await lockNights({ listingId: listing._id, bookingId: _id, nights, holdUntil });
    if (lock.conflict) throw new Expresserror("Sorry, those dates were just taken. Please pick different dates.", 409);
    if (coupon) {
        try { await coupons.reserve(coupon); } catch (e) { await BookingNight.deleteMany({ booking: _id }); throw e; }
    }

    const img = (Array.isArray(listing.images) && listing.images[0]) || (typeof listing.image === "string" ? listing.image : (listing.image && listing.image.url) || "");
    const doc = {
        _id,
        listing: listing._id, guest: user._id, host: listing.owner && (listing.owner._id || listing.owner),
        checkIn: stay.checkIn, checkOut: stay.checkOut, nights: stay.nights, guests,
        ...q, status: "pending_payment", paymentStatus: "unpaid", holdExpiresAt: holdUntil,
        guestName: user.name || user.username, guestEmail: user.email, note: note || undefined,
        snapshot: { title: listing.title, location: listing.location, country: listing.country, image: img }
    };
    // Booking code random hai (32^6); kabhi kisi purani booking se takra jaye to naya code lekar dobara
    for (let attempt = 1; ; attempt++) {
        try {
            return await Booking.create({ ...doc, code: cryptoUtil.bookingCode() });
        } catch (e) {
            const codeClash = e && e.code === 11000 && e.keyPattern && e.keyPattern.code;
            if (codeClash && attempt < 5) continue;
            await BookingNight.deleteMany({ booking: _id });
            if (coupon) await coupons.unreserve(coupon.code);
            throw e;
        }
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

    if (b.status === "cancelled") return settleLostRace(b._id, payment);   // cancel ho chuki booking par payment aayi: paisa wapas

    // Hold khatam ho gaya ho to raatein dobara lock karne ki koshish
    const have = await BookingNight.countDocuments({ booking: b._id, ...freeNow() });
    if (have < b.nights) {
        const lock = await relockNights(b);
        if (lock.conflict) {
            // Sirf tab cancel karo jab booking abhi bhi confirm nahi hui (dusri request ne confirm kar di ho to use mat todo)
            const lost = await Booking.findOneAndUpdate(
                { _id: b._id, status: { $in: ["pending_payment", "expired"] } },
                { status: "cancelled", $unset: { holdExpiresAt: 1 }, cancel: { at: new Date(), byRole: "system", reason: "Dates were taken while payment was processing", refundPercent: 100, refundAmount: b.total, refundStatus: "none" } },
                { returnDocument: "after" }
            );
            if (!lost) return settleLostRace(b._id, payment);
            await BookingNight.deleteMany({ booking: b._id });
            await coupons.releaseFor({ _id: b._id });
            await autoRefund(lost, payment, "Dates were taken while payment was processing");
            return { booking: await Booking.findById(b._id), refunded: true };
        }
    }

    const upd = await Booking.findOneAndUpdate(
        { _id: b._id, status: { $in: ["pending_payment", "expired"] } },
        { status: "confirmed", paymentStatus: "paid", payment: payment._id, $unset: { holdExpiresAt: 1 } },
        { returnDocument: "after" }
    );
    if (!upd) return settleLostRace(b._id, payment);

    await BookingNight.updateMany({ booking: b._id }, { $unset: { expireAt: 1 } });   // ab permanent lock
    await coupons.reclaim(upd);
    await Payment.updateOne({ _id: payment._id }, { status: "paid" });
    notifyConfirmed(upd._id).catch(e => console.error("[notify]", e.message));
    return { booking: upd };
}

async function autoRefund(booking, payment, reason) {
    // Browser aur webhook dono yahan pahunch sakte hain: payment ko pehle atomically "refunded" mark karo,
    // jo request ye jeete wahi gateway ko refund bhejegi (ek payment ka do baar refund nahi)
    const claimed = await Payment.findOneAndUpdate({ _id: payment._id, status: "paid" }, { status: "refunded" });
    if (!claimed) return;
    try {
        const r = await payments.refund({ provider: payment.provider, paymentId: payment.providerPaymentId, amountRupees: booking.total });
        await Payment.updateOne({ _id: payment._id }, { $push: { refunds: { providerRefundId: r.id, amount: booking.total, status: r.status } } });
        await Booking.updateOne({ _id: booking._id }, { paymentStatus: "refunded", "cancel.refundStatus": "processed" });
    } catch (e) {
        console.error("[refund] auto refund fail:", booking.code, reason, e.message);
        await Payment.updateOne({ _id: payment._id }, { status: "paid" });   // claim chhodo taaki dobara try ho sake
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
    // Refund upar padhi hui booking se nikla hai. Agar beech mein payment aa gayi (status/paymentStatus badal gaya)
    // to ye update match nahi karega, aur hum purani jaankari par "no refund" ke saath cancel nahi karenge.
    const upd = await Booking.findOneAndUpdate(
        { _id: b._id, status: b.status, paymentStatus: b.paymentStatus },
        { status: "cancelled", $unset: { holdExpiresAt: 1 },
          cancel: { at: new Date(), by: actor._id, byRole: role, reason: (reason || "").slice(0, 300), refundPercent: refund.percent, refundAmount: refund.amount, refundStatus: "none" } },
        { returnDocument: "after" }
    );
    if (!upd) throw new Expresserror("This booking was just updated. Please refresh.", 409);

    await BookingNight.deleteMany({ booking: b._id });   // raatein dobara bookable
    await coupons.releaseFor({ _id: b._id });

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

module.exports = { coupons, sweepExpired, clearStaleHolds, nightsFree, unavailableNights, lockNights, createBooking, recordPayment, confirmPaid, cancelBooking, notifyConfirmed, freeNow };
