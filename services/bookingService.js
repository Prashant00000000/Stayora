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
const { coverOf } = require("../utils/photos.js");
const cryptoUtil = require("../utils/crypto.js");   // cryptoUtil.bookingCode() module se bulate hain (tests stub kar sakein)
const { decrypt } = cryptoUtil;
const payments = require("./payments.js");
const { sendMail, templates } = require("../utils/mailer.js");
const { sendSms } = require("../utils/sms.js");
const coupons = require("./coupons.js");
const refunds = require("./refunds.js");
const refundParts = require("./refundParts.js");
const { notify } = require("./notify.js");
const stayGuide = require("./stayGuide.js");

const baseUrl = () => (process.env.BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const freeNow = () => ({ $or: [{ expireAt: { $exists: false } }, { expireAt: null }, { expireAt: { $gt: new Date() } }] });

// Expire ho chuki holds saaf karo (TTL index 60 second late ho sakta hai, isliye hum khud bhi dekhte hain)
async function sweepExpired() {
    const now = new Date();
    const stale = await Booking.find({ status: "pending_payment", holdExpiresAt: { $lte: now } }).select("_id").lean();
    if (!stale.length) return 0;
    const ids = stale.map(b => b._id);
    await Booking.updateMany({ _id: { $in: ids }, status: "pending_payment" }, { status: "expired" });
    // Nothing paid before the hold ended. A late capture is still handled (confirmPaid re-locks or refunds it).
    await Payment.updateMany({ booking: { $in: ids }, status: { $in: ["created", "failed"] } }, { status: "cancelled" });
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
    if (fresh.status === "confirmed" && fresh.payment && String(fresh.payment) !== String(payment._id)) {
        return { booking: fresh, already: true, duplicate: await refundDuplicate(payment, "Duplicate payment for a booking that was already paid") };
    }
    return { booking: fresh, already: true };   // dusri request ne pehle confirm kar diya
}

// A payment that is not the booking's payment (a duplicate) was captured: refund all of it with the gateway.
// Claimed first, so a webhook and the browser arriving together refund it once. If the gateway refuses,
// the claim is released and the error is saved, so an admin can retry from Admin > Payments.
async function refundDuplicate(payment, reason) {
    const pay = await Payment.findOneAndUpdate(
        { _id: payment._id, status: "paid", refundClaimedAt: { $exists: false } },
        { $set: { refundClaimedAt: new Date(), refundReason: String(reason || "").slice(0, 200) } },
        { returnDocument: "after" }
    );
    if (!pay || !pay.providerPaymentId) return null;
    const b = await Booking.findById(pay.booking).select("code guest guestEmail snapshot").lean();
    try {
        const receipt = `${(b && b.code) || "STY"}-D`;
        let r = null;
        // An earlier attempt failed with an error: it may still have reached Razorpay (a timeout after Razorpay accepted
        // it). Ask first, and record that refund instead of sending a second one.
        if (pay.failureReason) {
            const list = await payments.fetchPaymentRefunds(pay.provider === "razorpay" && !(pay.test && payments.LIVE) ? pay.providerPaymentId : null)
                .catch((e) => { throw new Error("couldn't check whether the earlier refund went through, so nothing was sent (" + String(e.message).slice(0, 60) + ")"); });
            r = (list || []).find(x => x.receipt === receipt && x.status !== "failed") || null;
        }
        if (!r) r = await payments.refund({ provider: pay.provider, paymentId: pay.providerPaymentId, amountRupees: pay.amount, receipt, testPayment: !!pay.test });
        if (r.status === "failed") throw new Error("The payment provider refused the refund");
        const upd = await Payment.findOneAndUpdate({ _id: pay._id },
            { $set: { status: "refunded" }, $unset: { failureReason: 1 }, $push: { refunds: { providerRefundId: r.id, amount: pay.amount, status: r.status, reason: pay.refundReason } } },
            { returnDocument: "after" });
        if (b) {
            const amt = "₹" + Number(pay.amount).toLocaleString("en-IN");
            const first = await notify(b.guest, `payment:${pay._id}:duplicate-refund`, { kind: "refund", title: "Extra payment refunded",
                body: `${b.code} was already paid, so the extra payment of ${amt} was sent back${r.test ? " (test mode, no real money)" : ""}.`, link: "/payments" });
            if (first) {
                const user = await User.findById(b.guest).select("username email").lean();
                const to = (user && user.email) || b.guestEmail;
                if (to) await sendMail({ to, ...templates.duplicateRefund(user || { username: "there" }, b, upd, r, `${baseUrl()}/payments`) }).catch(e => console.error("[mail]", e.message));
            }
        }
        await require("./refundGuard.js").watch();   // surge alert (never throws)
        return upd;
    } catch (e) {
        console.error("[refund] duplicate payment refund failed:", pay.providerPaymentId, e.message);
        await Payment.updateOne({ _id: pay._id }, { $unset: { refundClaimedAt: 1 }, $set: { failureReason: ("Refund of duplicate payment failed: " + e.message).slice(0, 200) } });
        return null;
    }
}

// Naya booking: dates hold karo aur pending_payment booking banao
async function createBooking({ listing, user, stay, guests, note, couponCode }) {
    if (listing.owner && String(listing.owner._id || listing.owner) === String(user._id)) throw new Expresserror("You can't book your own listing.", 400);
    if (guests > (listing.guests || 2)) throw new Expresserror(`This place hosts up to ${listing.guests || 2} guests.`, 400);
    // Suspended host ki listing par booking/payment nahi (User record hi asli source hai, flag peeche reh jaye tab bhi)
    const ownerId = listing.owner && (listing.owner._id || listing.owner);
    // Bina owner ki (seed/demo) listing: koi host nahi jo booking dekhe, check-in karaye ya paisa le
    if (!ownerId) throw new Expresserror("This is a demo listing and can't be booked.", 409);
    if (payments.UNAVAILABLE) throw new Expresserror("Bookings are paused for a moment while we fix payments. Please try again later.", 409);
    if (listing.ownerSuspended || listing.hidden || Listing.notApproved(listing) || (ownerId && await User.exists({ _id: ownerId, disabled: true }))) {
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

    const img = coverOf(listing);
    const doc = {
        _id,
        listing: listing._id, guest: user._id, host: listing.owner && (listing.owner._id || listing.owner),
        checkIn: stay.checkIn, checkOut: stay.checkOut, nights: stay.nights, guests,
        ...q, status: "pending_payment", paymentStatus: "unpaid", holdExpiresAt: holdUntil,
        // Sample listing: the booking works, but it is always paid with the test checkout, so no real money ever moves
        ...(listing.demo ? { demo: true } : {}),
        guestName: user.name || user.username, guestEmail: user.email, note: note || undefined,
        snapshot: { title: listing.title, location: listing.location, country: listing.country, image: img, ...(listing.houseRules && listing.houseRules.length ? { rules: [...listing.houseRules] } : {}), ...(listing.rulesNote ? { rulesNote: listing.rulesNote } : {}) }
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
// move: the payment is for other dates (services/dateChange.js), so it is the difference and not the whole booking
/** @param {{ booking: any, user: any, provider: string, orderId?: string, paymentId?: string, method?: string, brand?: string, last4?: string, status: string, failureReason?: string, move?: any }} p */
async function recordPayment({ booking, user, provider, orderId, paymentId, method, brand, last4, status, failureReason, move }) {
    if (paymentId) {
        const existing = await Payment.findOne({ providerPaymentId: paymentId });
        if (existing) return existing;
    }
    try {
        return await Payment.create({
            booking: booking._id, user: user._id || user, provider, providerOrderId: orderId, providerPaymentId: paymentId,
            amount: move ? move.diff : booking.total, ...(move ? { move: move._id } : {}), method: method || "other", brand, last4, status, failureReason,
            test: provider === "sandbox" ? true : payments.TEST, ...(status === "paid" ? { capturedAt: new Date() } : {})
        });
    } catch (e) {
        if (e.code === 11000 && paymentId) return await Payment.findOne({ providerPaymentId: paymentId });
        throw e;
    }
}

// Payment safal hui: booking confirm karo (browser verify aur webhook dono yahi call karte hain)
async function confirmPaid(bookingId, payment) {
    if (payment.move) return require("./dateChange.js").settle(payment);   // this one pays for other dates of a booking that is already confirmed
    let b = await Booking.findById(bookingId);
    if (!b) throw new Expresserror("Booking not found", 404);
    if (b.status === "confirmed") {
        // Paid twice (two tabs, or a retry after the first payment went through): give the extra payment back
        if (b.payment && String(b.payment) !== String(payment._id)) return { booking: b, already: true, duplicate: await refundDuplicate(payment, "Duplicate payment for a booking that was already paid") };
        return { booking: b, already: true };
    }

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
    await Payment.updateOne({ _id: payment._id }, { status: "paid", capturedAt: payment.capturedAt || new Date() });
    await notifyConfirmed(upd._id).catch(e => console.error("[notify]", e.message));
    return { booking: upd };
}

async function autoRefund(booking, payment, reason) {
    // Browser aur webhook dono yahan pahunch sakte hain: refunds.start booking ko pehle claim karta hai,
    // isliye ek payment ka do baar refund nahi hota. Status wahi jo gateway bataye.
    const r = await refunds.start(booking._id, { amount: booking.total, paymentId: payment._id, full: true });
    if (r && r.cancel && r.cancel.refundStatus === "failed") console.error("[refund] auto refund fail:", booking.code, reason);
}

// Guest/host/admin cancel. role: "guest" | "host" | "admin"
async function cancelBooking({ bookingId, actor, role, reason }) {
    const b = await Booking.findById(bookingId);
    if (!b) throw new Expresserror("Booking not found", 404);
    const stage = pricing.stageOf(b);
    if (!["pending_payment", "confirmed"].includes(stage)) throw new Expresserror("This booking can no longer be cancelled.", 409);

    const refund = pricing.refundFor(b, role);
    // Paid extra for new dates? Then the refund goes back on more than one payment. The plan is saved in the same step as the cancellation.
    const due = b.paymentStatus === "paid" && refund.amount > 0 && !!b.payment;
    const others = due && (b.extraPayments || []).length ? (await refundParts.forCancel(b, refund.amount)).parts.filter(p => String(p.payment) !== String(b.payment)) : [];
    const other = others.reduce((n, p) => n + p.amount, 0);
    // Refund upar padhi hui booking se nikla hai. Agar beech mein payment aa gayi (status/paymentStatus badal gaya)
    // to ye update match nahi karega, aur hum purani jaankari par "no refund" ke saath cancel nahi karenge.
    // The same when the guest changed the dates a moment ago: another check-in day can mean another refund.
    const upd = await Booking.findOneAndUpdate(
        { _id: b._id, status: b.status, paymentStatus: b.paymentStatus, checkIn: b.checkIn, total: b.total },
        { status: "cancelled", $unset: { holdExpiresAt: 1 },
          cancel: { at: new Date(), by: actor._id, byRole: role, reason: (reason || "").slice(0, 300), refundPercent: refund.percent, refundAmount: refund.amount, refundStatus: "none", ...(others.length ? { others } : {}) } },
        { returnDocument: "after" }
    );
    if (!upd) throw new Expresserror("This booking was just updated. Please refresh.", 409);

    await BookingNight.deleteMany({ booking: b._id });   // raatein dobara bookable
    await coupons.releaseFor({ _id: b._id });
    await Payment.updateMany({ booking: b._id, status: { $in: ["created", "failed"] } }, { status: "cancelled" });   // unpaid orders

    if (due) {
        const rest = await refundParts.save(b, "cancel", b._id, others);
        await refunds.start(b._id, { amount: refund.amount - other, paymentId: b.payment, full: refund.amount >= b.total });
        for (const p of rest) await refundParts.send(p._id);
    } else if (b.paymentStatus === "paid") {
        await Booking.updateOne({ _id: b._id, "cancel.refundStatus": "none" }, { $set: { "cancel.refundStatus": "not_eligible" } });
    }
    const fresh = await Booking.findById(b._id);
    await notifyCancelled(fresh, role).catch(e => console.error("[notify]", e.message));
    return { booking: fresh, refund };
}

// ---------- Notifications (fail ho to bhi booking par asar nahi) ----------
async function notifyConfirmed(bookingId) {
    const { buildSlip } = require("../utils/pdf.js");
    const b = await Booking.findById(bookingId);
    if (!b) return;
    const [guest, host, pay, place] = await Promise.all([
        User.findById(b.guest).select("+phoneEnc username email name phoneVerified"),
        b.host ? User.findById(b.host).select("username email name") : null,
        b.payment ? Payment.findById(b.payment) : null,
        stayGuide.placeOf(b)
    ]);
    const link = `${baseUrl()}/bookings/${b._id}`;
    // Bell: once per booking (browser + webhook can both get here)
    const first = await notify(b.guest, `booking:${b._id}:confirmed`, { kind: "booking", title: "Booking confirmed", body: `${b.code} · ${b.snapshot && b.snapshot.title || "your stay"}`, link: `/bookings/${b._id}` });
    if (b.host) await notify(b.host, `booking:${b._id}:new`, { kind: "booking", title: "New booking", body: `${b.code} · ${b.guestName || "a guest"}`, link: `/bookings/${b._id}` });
    if (b.host && place.missing) await stayGuide.askHost(b);
    if (!first) return;   // emails already went out for this booking
    let pdf;
    try { pdf = await buildSlip(b, pay, { hostName: host && (host.name || host.username), baseUrl: baseUrl(), address: place.address }); } catch (e) { console.error("[pdf]", e.message); }
    const gm = templates.bookingConfirmed(b, link, { pay, name: guest && (guest.name || guest.username), place });
    if (guest && guest.email) await sendMail({ to: guest.email, ...gm, attachments: pdf ? [{ filename: `Stayora-${b.code}.pdf`, content: pdf, contentType: "application/pdf" }] : [] });
    if (host && host.email) { const hm = templates.newBookingHost(b, `${baseUrl()}/host`, place.missing ? baseUrl() + stayGuide.editUrl(b.listing) : ""); await sendMail({ to: host.email, ...hm }); }
    if (guest && guest.phoneVerified && guest.phoneEnc) {
        const num = decrypt(guest.phoneEnc);
        if (num) await sendSms(num, `Stayora: booking ${b.code} confirmed for ${b.snapshot && b.snapshot.title}. Check-in ${pricing.toISO(b.checkIn)}. Details: ${link}`);
    }
}

// Payment did not go through: bell + one email per booking (card retries and webhook repeats don't send more)
async function notifyPaymentFailed(b, reason) {
    const fresh = await notify(b.guest, `payment:${b._id}:failed`, { kind: "payment", title: "Payment not completed", body: `${b.code}: no booking was confirmed. If money was deducted, contact support.`, link: `/bookings/${b._id}` });
    if (!fresh) return;
    const guest = await User.findById(b.guest).select("email username name").lean();
    const to = (guest && guest.email) || b.guestEmail;
    // Retry goes to the checkout while the dates are still held (the checkout itself checks again), else to the listing
    const held = b.status === "pending_payment" && b.holdExpiresAt && new Date(b.holdExpiresAt) > new Date();
    const retry = held ? `${baseUrl()}/bookings/${b._id}/checkout` : `${baseUrl()}/listings/${b.listing}`;
    if (to) await sendMail({ to, ...templates.paymentFailed(b, reason, retry, { name: guest && (guest.name || guest.username), held }) });
}

async function notifyCancelled(b, role) {
    await notify(b.guest, `booking:${b._id}:cancelled`, { kind: "booking", title: "Booking cancelled", body: `${b.code} · ${b.snapshot && b.snapshot.title || "your stay"}${b.cancel && b.cancel.refundAmount ? " · refund ₹" + Number(b.cancel.refundAmount).toLocaleString("en-IN") : ""}`, link: `/bookings/${b._id}` });
    if (b.host && role !== "host") await notify(b.host, `booking:${b._id}:cancelled`, { kind: "booking", title: "Booking cancelled", body: `${b.code} was cancelled by ${role === "guest" ? "the guest" : "Stayora"}`, link: `/bookings/${b._id}` });
    const [guest, host] = await Promise.all([User.findById(b.guest).select("email"), b.host ? User.findById(b.host).select("email") : null]);
    const m = templates.bookingCancelled(b, role === "guest" ? "the guest" : role === "host" ? "the host" : "Stayora", `${baseUrl()}/bookings/${b._id}`);
    if (guest && guest.email) await sendMail({ to: guest.email, ...m });
    if (host && host.email && role === "guest") await sendMail({ to: host.email, ...m });
}

module.exports = { refundDuplicate, notifyPaymentFailed, coupons, sweepExpired, clearStaleHolds, nightsFree, unavailableNights, lockNights, createBooking, recordPayment, confirmPaid, cancelBooking, notifyConfirmed, freeNow };
