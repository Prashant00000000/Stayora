// Change the dates of a paid booking, without cancelling it.
//
// Rules (kept simple on purpose, so no money has to move):
//   * Only the guest, only a paid booking that hasn't started, and only while cancelling would still give a full refund
//     (RULES.FULL_REFUND_HOURS). So nobody can push a late booking forward just to get a refund they had lost.
//   * The new dates must cost exactly what was paid for the old ones, at the listing's price today.
//   * At most MAX_CHANGES times per booking.
//
// Double booking: the UNIQUE {listing, night} index decides, like for a new booking. The order is
//   1. lock the nights we don't have yet, 2. move the booking (only if nothing else changed it), 3. free the old nights.
// If the server stops in the middle, two guests still can't get the same night. The worst case is a night that stays
// locked for nothing, and a background job (below) frees it a few minutes later.
const mongoose = require("mongoose");
const Booking = require("../Models/booking.js");
const BookingNight = require("../Models/bookingNight.js");
const Listing = require("../Models/listing.js");
const Payment = require("../Models/payment.js");
const User = require("../Models/user.js");
const Expresserror = require("../utils/ExpressError.js");
const pricing = require("../utils/pricing.js");
const svc = require("./bookingService.js");
const jobs = require("./jobs.js");
const { notify } = require("./notify.js");
const { sendMail, templates } = require("../utils/mailer.js");

const MAX_CHANGES = 3;
const baseUrl = () => (process.env.BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const inr = (n) => "₹" + (Number(n) || 0).toLocaleString("en-IN");
const isDupKey = (e) => !!e && (e.code === 11000 || (Array.isArray(e.writeErrors) && e.writeErrors.some(w => w.code === 11000)));

// Why this booking's dates can't be changed, or null when they can
function blockedReason(b, now = new Date()) {
    if (pricing.stageOf(b, now) !== "confirmed" || b.paymentStatus !== "paid") return "Only a paid, upcoming booking can be moved to other dates.";
    if ((b.dateChanges || []).length >= MAX_CHANGES) return `The dates of this booking were already changed ${MAX_CHANGES} times, which is the limit.`;
    const hours = (pricing.checkInMoment(new Date(b.checkIn)).getTime() - now.getTime()) / 3600000;
    if (hours < pricing.RULES.FULL_REFUND_HOURS) return `Dates can be changed up to ${pricing.RULES.FULL_REFUND_HOURS / 24} days before check-in.`;
    return null;
}

// May this booking be moved at all? { no: "why not" } or { listing }
async function open(b) {
    const no = blockedReason(b);
    if (no) return { no };
    const listing = await Listing.findById(b.listing).select("price weekendPrice weeklyDiscount minNights guests ownerSuspended hidden owner approval");
    if (!listing || !listing.owner || listing.ownerSuspended || listing.hidden || Listing.notApproved(listing) || await User.exists({ _id: listing.owner, disabled: true })) {
        return { no: "This place isn't taking bookings right now, so the dates can't be changed." };
    }
    if (b.guests > (listing.guests || 2)) return { no: `This place now hosts up to ${listing.guests || 2} guests, so your booking for ${b.guests} can't be moved.` };
    return { listing };
}

// Same money for everybody? Room charges and GST equal means the fee, the coupon, the total and the host's earnings are equal too.
function samePrice(b, listing, stay) {
    const q = pricing.quoteFor(listing, stay);
    return { q, same: q.subtotal === b.subtotal && q.tax === b.tax && q.serviceFee === b.serviceFee, diff: q.total - (b.total + (b.couponDiscount || 0)) };
}

const nightsOf = (b) => pricing.enumerateNights(new Date(b.checkIn), b.nights);
const sameDay = (a, b) => +new Date(a) === +new Date(b);

// Nights taken by others (this booking's own nights count as free)
async function takenNights(b, from, to) {
    const rows = await BookingNight.find({ listing: b.listing, night: { $gte: from, $lt: to }, booking: { $ne: b._id }, ...svc.freeNow() }).select("night").lean();
    return rows.map(r => pricing.toISO(r.night));
}

// What would happen with these dates? Changes nothing. { ok, message?, stay, q }
async function check(b, listing, checkIn, checkOut) {
    const stay = pricing.validateStay(checkIn, checkOut);
    if (stay.error) return { ok: false, message: stay.error };
    if (sameDay(stay.checkIn, b.checkIn) && sameDay(stay.checkOut, b.checkOut)) return { ok: false, message: "These are the dates you already have." };
    const minN = Number(listing.minNights) || 1;
    if (stay.nights < minN) return { ok: false, message: `This place needs a stay of at least ${minN} nights.` };
    if ((await takenNights(b, stay.checkIn, stay.checkOut)).length) return { ok: false, message: "Sorry, some of these nights are already booked. Please pick other dates." };
    const p = samePrice(b, listing, stay);
    if (!p.same) {
        const what = p.diff ? `cost ${inr(Math.abs(p.diff))} ${p.diff > 0 ? "more" : "less"} than your booking` : "are priced differently from your booking";
        return { ok: false, message: `These dates ${what}. For now you can only move to dates with the same price.` };
    }
    return { ok: true, stay, q: p.q };
}

// Free dates with the same number of nights and the same price, the closest to the current dates first
function suggest(b, listing, taken, limit = 6) {
    const busy = new Set(taken), today = pricing.todayIST(), out = [];
    if (b.nights < (Number(listing.minNights) || 1)) return out;
    for (let i = 1; i <= pricing.RULES.MAX_ADVANCE_DAYS; i++) {
        const checkIn = pricing.addDays(today, i);
        if (sameDay(checkIn, b.checkIn)) continue;
        if (pricing.enumerateNights(checkIn, b.nights).some(n => busy.has(pricing.toISO(n)))) continue;
        const stay = { checkIn, checkOut: pricing.addDays(checkIn, b.nights), nights: b.nights };
        if (samePrice(b, listing, stay).same) out.push(stay);
    }
    const far = (s) => Math.abs(+s.checkIn - +new Date(b.checkIn));
    return out.sort((x, y) => far(x) - far(y)).slice(0, limit).sort((x, y) => +x.checkIn - +y.checkIn);
}

async function change({ bookingId, checkIn, checkOut }) {
    const b = await Booking.findById(bookingId).lean();
    if (!b) throw new Expresserror("Booking not found", 404);
    const { no, listing } = await open(b);
    if (no || !listing) throw new Expresserror(no || "The dates can't be changed.", 409);
    const c = await check(b, listing, checkIn, checkOut);
    if (!c.ok) throw new Expresserror(c.message, 409);
    const { stay, q } = c;

    const had = nightsOf(b), want = pricing.enumerateNights(stay.checkIn, stay.nights);
    const has = (list, n) => list.some(x => +x === +n);
    const add = want.filter(n => !has(had, n));
    // Freed by id at the end, so a night that is locked again in the meantime is never touched
    const free = await BookingNight.find({ listing: b.listing, booking: b._id, night: { $in: had.filter(n => !has(want, n)) } }).select("_id").lean();
    const docs = add.map(night => ({ _id: new mongoose.Types.ObjectId(), listing: b.listing, night, booking: b._id }));
    const undo = () => BookingNight.deleteMany({ _id: { $in: docs.map(d => d._id) } });   // only what this request locked

    await jobs.enqueue("booking-nights", { id: String(b._id) }, { runAt: new Date(Date.now() + 2 * SETTLED) });

    // 1. Lock the new nights
    if (docs.length) {
        await svc.clearStaleHolds(b.listing, add);
        try { await BookingNight.insertMany(docs, { ordered: true }); }
        catch (e) {
            await undo();
            if (isDupKey(e)) throw new Expresserror("Sorry, those dates were just taken. Please pick different dates.", 409);
            throw e;
        }
    }

    // 2. Move the booking, only if it is still exactly the one we read (not cancelled, not checked in, not moved in another tab)
    const n = (b.dateChanges || []).length;
    const moved = { at: new Date(), fromCheckIn: b.checkIn, fromCheckOut: b.checkOut, toCheckIn: stay.checkIn, toCheckOut: stay.checkOut };
    let upd;
    try {
        upd = await Booking.findOneAndUpdate(
            { _id: b._id, status: "confirmed", paymentStatus: "paid", checkIn: b.checkIn, checkOut: b.checkOut, checkedInAt: { $exists: false }, [`dateChanges.${MAX_CHANGES - 1}`]: { $exists: false } },
            { $set: { checkIn: stay.checkIn, checkOut: stay.checkOut, nights: stay.nights, pricePerNight: q.pricePerNight, weekdayNights: q.weekdayNights, weekendNights: q.weekendNights,
                weekendPrice: q.weekendPrice, baseAmount: q.baseAmount, lengthDiscountRate: q.lengthDiscountRate, lengthDiscount: q.lengthDiscount, taxRate: q.taxRate },
              $unset: { remindedAt: 1 }, $push: { dateChanges: moved } },
            { returnDocument: "after" });
    } catch (e) {
        // The answer got lost: keep the nights unless we can see that the booking did not move
        const now = await Booking.findById(b._id).select("checkIn checkOut").lean().catch(() => null);
        if (now && sameDay(now.checkIn, b.checkIn) && sameDay(now.checkOut, b.checkOut)) await undo();
        throw e;
    }
    if (!upd) { await undo(); throw new Expresserror("This booking was just updated. Please refresh.", 409); }

    // 3. Free the nights it no longer needs
    await BookingNight.deleteMany({ _id: { $in: free.map(x => x._id) } });

    await tell(upd, moved, n + 1).catch(e => console.error("[notify]", e.message));
    return upd;
}

// Safety net for a change that stopped half-way: frees the nights a booking holds outside its dates. Normally there are none.
// Nights locked in the last few minutes are left alone: the request that locked them may still be running.
const SETTLED = 5 * 60 * 1000;
jobs.register("booking-nights", async ({ id }) => {
    const b = await Booking.findById(id).select("status checkIn nights").lean();
    const keep = b && b.status === "confirmed" ? nightsOf(b) : [];
    const extra = await BookingNight.find({ booking: id, night: { $nin: keep } }).select("_id").lean();
    await BookingNight.deleteMany({ _id: { $in: extra.map(x => x._id).filter(x => x.getTimestamp().getTime() < Date.now() - SETTLED) } });
});

// Guest: bell + email with the new e-ticket. Host: bell + email. (A failure here never undoes the change.)
async function tell(b, moved, n) {
    const { buildSlip } = require("../utils/pdf.js");
    const [guest, host, pay] = await Promise.all([
        User.findById(b.guest).select("username email name").lean(),
        b.host ? User.findById(b.host).select("username email name").lean() : null,
        b.payment ? Payment.findById(b.payment).lean() : null
    ]);
    const path = `/bookings/${b._id}`, url = baseUrl() + path;
    const d = (x) => new Date(x).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
    const body = `${b.code} · now ${d(b.checkIn)} to ${d(b.checkOut)}`;
    await notify(b.guest, `booking:${b._id}:dates:${n}`, { kind: "booking", title: "Booking dates changed", body, link: path });
    if (b.host) await notify(b.host, `booking:${b._id}:dates:${n}`, { kind: "booking", title: "A guest changed their dates", body, link: path });
    let pdf;
    try { pdf = await buildSlip(b.toObject(), pay, { hostName: host && (host.name || host.username), baseUrl: baseUrl() }); } catch (e) { console.error("[pdf]", e.message); }
    if (guest && guest.email) await sendMail({ to: guest.email, ...templates.datesChanged(b, moved, url), attachments: pdf ? [{ filename: `Stayora-${b.code}.pdf`, content: pdf, contentType: "application/pdf" }] : [] });
    if (host && host.email) await sendMail({ to: host.email, ...templates.datesChangedHost(b, moved, url) });
}

module.exports = { MAX_CHANGES, blockedReason, open, takenNights, check, suggest, change };
