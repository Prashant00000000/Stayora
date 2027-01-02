// Change the dates of a paid booking, without cancelling it.
//
// Rules:
//   * Only the guest, only a paid booking that hasn't started, and only while cancelling would still give a full refund
//     (RULES.FULL_REFUND_HOURS). So nobody can push a late booking forward just to get a refund they had lost.
//   * The new dates cost what the listing costs today. Same price: nothing to pay. More: the new nights are held for
//     RULES.HOLD_MINUTES while the guest pays the difference, and the booking moves when that money has arrived.
//     Less: the booking moves and the difference goes back.
//   * At most MAX_CHANGES times per booking.
// booking.total is always what the guest has paid in the end: all payments minus what went back.
//
// Double booking: the UNIQUE {listing, night} index decides, like for a new booking. The order is
//   1. lock the nights we don't have yet, 2. move the booking (only if nothing else changed it), 3. free the old nights.
// If the server stops in the middle, two guests still can't get the same night. The worst case is a night that stays
// locked for nothing, and a background job (below) frees it a few minutes later.
//
// Money: a difference that was paid is used once (booking.extraPayments) or goes back in full. What goes back is decided and
// saved before the booking moves (DateMove.back), so a stop in the middle can't lose it or send it twice.
const mongoose = require("mongoose");
const Booking = require("../Models/booking.js");
const BookingNight = require("../Models/bookingNight.js");
const DateMove = require("../Models/dateMove.js");
const Listing = require("../Models/listing.js");
const Payment = require("../Models/payment.js");
const User = require("../Models/user.js");
const Expresserror = require("../utils/ExpressError.js");
const pricing = require("../utils/pricing.js");
const { inTurn } = require("../utils/jobLock.js");
const payments = require("./payments.js");
const refundParts = require("./refundParts.js");
const svc = require("./bookingService.js");
const jobs = require("./jobs.js");
const { notify } = require("./notify.js");
const stayGuide = require("./stayGuide.js");
const { sendMail, templates } = require("../utils/mailer.js");

const MAX_CHANGES = 3;
const PRICE = ["pricePerNight", "weekdayNights", "weekendNights", "weekendPrice", "baseAmount", "lengthDiscountRate", "lengthDiscount", "subtotal", "serviceFee", "taxRate", "tax", "couponDiscount", "total"];
const baseUrl = () => (process.env.BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const inr = (n) => "₹" + (Number(n) || 0).toLocaleString("en-IN");
const isDupKey = (e) => !!e && (e.code === 11000 || (Array.isArray(e.writeErrors) && e.writeErrors.some(w => w.code === 11000)));
const no409 = (text) => new Expresserror(text, 409);
const TAKEN = "Sorry, those dates were just taken. Please pick different dates.";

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
    const listing = await Listing.findById(b.listing).select("price weekendPrice weeklyDiscount minNights guests ownerSuspended hidden owner approval demo");
    if (!listing || !listing.owner || listing.ownerSuspended || listing.hidden || Listing.notApproved(listing) || await User.exists({ _id: listing.owner, disabled: true })) {
        return { no: "This place isn't taking bookings right now, so the dates can't be changed." };
    }
    if (b.guests > (listing.guests || 2)) return { no: `This place now hosts up to ${listing.guests || 2} guests, so your booking for ${b.guests} can't be moved.` };
    return { listing };
}

// Price of other dates for this booking, and the difference to what was paid. The coupon stays, but never gives more than it did,
// and gives less on a cheaper stay: otherwise a long stay with a coupon could be cut down to one night that is almost free.
function priceOf(b, listing, stay) {
    const q = pricing.quoteFor(listing, stay), had = b.couponDiscount || 0;
    const couponDiscount = Math.min(had, Math.round(had * q.subtotal / (b.subtotal || 1)), q.subtotal + q.serviceFee);
    const total = q.total - couponDiscount;
    return { q: { ...q, couponCode: b.couponCode, couponDiscount, total }, diff: total - b.total };
}
const costs = (diff) => diff ? `These dates cost ${inr(Math.abs(diff))} ${diff > 0 ? "more" : "less"} than your booking.` : "These dates cost the same as your booking.";

const nightsOf = (b) => pricing.enumerateNights(new Date(b.checkIn), b.nights);
const sameDay = (a, b) => +new Date(a) === +new Date(b);
const has = (nights, n) => nights.some(x => +x === +n);

// Nights taken by others (this booking's own nights count as free)
async function takenNights(b, from, to) {
    const rows = await BookingNight.find({ listing: b.listing, night: { $gte: from, $lt: to }, booking: { $ne: b._id }, ...svc.freeNow() }).select("night").lean();
    return rows.map(r => pricing.toISO(r.night));
}

/**
 * What would happen with these dates? Changes nothing.
 * @returns {Promise<{ ok: boolean, message?: string, stay?: any, q?: any, diff?: number }>}
 */
async function check(b, listing, checkIn, checkOut) {
    const stay = pricing.validateStay(checkIn, checkOut);
    if (stay.error) return { ok: false, message: stay.error };
    if (sameDay(stay.checkIn, b.checkIn) && sameDay(stay.checkOut, b.checkOut)) return { ok: false, message: "These are the dates you already have." };
    const minN = Number(listing.minNights) || 1;
    if (stay.nights < minN) return { ok: false, message: `This place needs a stay of at least ${minN} nights.` };
    if ((await takenNights(b, stay.checkIn, stay.checkOut)).length) return { ok: false, message: "Sorry, some of these nights are already booked. Please pick other dates." };
    const p = priceOf(b, listing, stay);
    if (p.q.total <= 0) return { ok: false, message: "These dates can't be booked. Please pick other dates." };
    return { ok: true, stay, ...p };
}

// Free dates with the same number of nights, close to the current ones: { checkIn, checkOut, nights, diff }. Up to half of them cost the
// same: with weekend prices those can be a week away, and the closest ones would push them out.
function suggest(b, listing, taken, limit = 6) {
    const busy = new Set(taken), today = pricing.todayIST(), out = [];
    if (b.nights < (Number(listing.minNights) || 1)) return out;
    for (let i = 1; i <= pricing.RULES.MAX_ADVANCE_DAYS; i++) {
        const checkIn = pricing.addDays(today, i);
        if (sameDay(checkIn, b.checkIn)) continue;
        if (pricing.enumerateNights(checkIn, b.nights).some(n => busy.has(pricing.toISO(n)))) continue;
        out.push({ checkIn, checkOut: pricing.addDays(checkIn, b.nights), nights: b.nights });
    }
    const far = (s) => Math.abs(+s.checkIn - +new Date(b.checkIn));
    const near = out.sort((x, y) => far(x) - far(y)).map(s => ({ ...s, diff: priceOf(b, listing, s).diff }));
    const same = near.filter(s => !s.diff).slice(0, limit / 2);
    return [...same, ...near.filter(s => !same.includes(s))].slice(0, limit).sort((x, y) => +x.checkIn - +y.checkIn);
}

// Everything that changes the dates of one booking runs one after the other (two windows, or the browser and the webhook together)
async function turn(bookingId, fn) {
    const r = await inTurn("dates:" + bookingId, fn);
    if (r && r.busy) throw no409("This booking is being changed right now. Please try again in a moment.");
    return r;
}

/**
 * Move the booking. `diff` is the price difference the guest has seen and agreed to (0: the same price). When the price is another
 * one by now, nothing happens. Costs more: returns { move }, and the booking moves when that is paid (settle). Else { booking }.
 */
const change = ({ bookingId, checkIn, checkOut, diff = 0 }) => turn(bookingId, async () => {
    const b = await Booking.findById(bookingId).lean();
    if (!b) throw new Expresserror("Booking not found", 404);
    const { no, listing } = await open(b);
    if (no || !listing) throw no409(no || "The dates can't be changed.");
    const c = await check(b, listing, checkIn, checkOut);
    if (!c.ok) throw no409(c.message);
    if (c.diff !== diff) throw no409(costs(c.diff) + " Please check the price and confirm again.");
    await dropWaiting(b._id);
    if (c.diff > 0) return { booking: b, move: await hold(b, c, listing) };
    if (!c.diff) { const upd = await apply(b, c); await tell(upd).catch(e => console.error("[notify]", e.message)); return { booking: upd }; }

    // Cheaper: what goes back is fixed and saved first, then the booking moves, then the money is sent
    const { parts, short } = await refundParts.forDates(b, -c.diff);
    if (short) throw no409("We can't change this booking to a cheaper stay online. Please contact our support, we'll do it for you.");
    const m = await DateMove.create({ ...moveOf(b, c), status: "moving", back: parts });
    await jobs.enqueue("date-move", { id: String(m._id) }, { runAt: new Date(Date.now() + 2 * SETTLED) });
    let upd;
    try { upd = await apply(b, c, { move: m }); }
    catch (e) {
        if (e.statusCode && e.statusCode < 500) await DateMove.updateOne({ _id: m._id }, { $set: { status: "dropped" } });   // nothing was moved
        throw e;   // anything else: the job looks later whether the booking moved
    }
    const refunds = await finish(upd, m);
    await tell(upd).catch(e => console.error("[notify]", e.message));
    return { booking: upd, refunds };
});

/** @param {any} b @param {any} c what check() said */
const moveOf = (b, { stay, q, diff }) => ({ booking: b._id, from: { checkIn: b.checkIn, checkOut: b.checkOut, total: b.total }, to: { checkIn: stay.checkIn, checkOut: stay.checkOut, nights: stay.nights }, price: q, diff });

// Costs more: hold the new nights and wait for the payment
async function hold(b, c, listing) {
    if (payments.UNAVAILABLE) throw no409("Payments are paused for a moment while we fix a problem. Please try again later.");
    if (payments.LIVE && !b.demo) {
        const first = b.payment && await Payment.findById(b.payment).select("test").lean();
        // Real money only for a booking that was paid with real money, and never on a sample listing
        if (!first || first.test || listing.demo) throw no409("This booking can only be moved to dates with the same price.");
    }
    const until = new Date(Date.now() + pricing.RULES.HOLD_MINUTES * 60000), had = nightsOf(b);
    const held = await lock(b, pricing.enumerateNights(c.stay.checkIn, c.stay.nights).filter(n => !has(had, n)), { until });
    if (!held) throw no409(TAKEN);
    return DateMove.create({ ...moveOf(b, c), status: "waiting", held, holdExpiresAt: until });
}

/**
 * Lock these nights for the booking: for good, or until a time. `held`: nights it holds already. Returns their ids, or null when somebody else has one.
 * @param {any} b @param {Date[]} nights @param {{ held?: any[], until?: Date }} [how]
 */
async function lock(b, nights, { held = [], until } = {}) {
    if (!nights.length) return [];
    await svc.clearStaleHolds(b.listing, nights);
    if (held.length) await BookingNight.updateMany({ _id: { $in: held }, booking: b._id }, { $unset: { expireAt: 1 } });   // held for a payment: now for good
    const mine = held.length ? await BookingNight.find({ _id: { $in: held }, booking: b._id }).select("night").lean() : [];
    const docs = nights.filter(n => !has(mine.map(x => x.night), n)).map(night => ({ _id: new mongoose.Types.ObjectId(), listing: b.listing, night, booking: b._id, ...(until ? { expireAt: until } : {}) }));
    const ids = [...mine, ...docs].map(x => x._id);
    try { if (docs.length) await BookingNight.insertMany(docs, { ordered: true }); }
    catch (e) {
        await BookingNight.deleteMany({ _id: { $in: ids } });
        if (isDupKey(e)) return null;
        throw e;
    }
    return ids;
}

/**
 * Steps 1 to 3 from the top of this file. Throws a 409 when the booking can't be moved any more; then nothing has changed.
 * @param {any} b @param {any} c what check() said @param {{ move?: any, pay?: any, held?: any[] }} [how]
 */
async function apply(b, { stay, q, diff }, { move, pay, held } = {}) {
    const had = nightsOf(b), want = pricing.enumerateNights(stay.checkIn, stay.nights);
    // Freed by id at the end, so a night that is locked again in the meantime is never touched
    const free = await BookingNight.find({ listing: b.listing, booking: b._id, night: { $in: had.filter(n => !has(want, n)) } }).select("_id").lean();
    await jobs.enqueue("booking-nights", { id: String(b._id) }, { runAt: new Date(Date.now() + 2 * SETTLED) });

    // 1. Lock the new nights
    const ids = await lock(b, want.filter(n => !has(had, n)), { held });
    if (!ids) throw no409(TAKEN);
    const undo = () => BookingNight.deleteMany({ _id: { $in: ids } });   // only what was locked for this change

    // 2. Move the booking, only if it is still exactly the one we read (not cancelled, not checked in, not moved in another tab)
    const entry = { at: new Date(), fromCheckIn: b.checkIn, fromCheckOut: b.checkOut, toCheckIn: stay.checkIn, toCheckOut: stay.checkOut, ...(move ? { diff, move: move._id } : {}) };
    let upd;
    try {
        upd = await Booking.findOneAndUpdate(
            { _id: b._id, status: "confirmed", paymentStatus: "paid", checkIn: b.checkIn, checkOut: b.checkOut, total: b.total, checkedInAt: { $exists: false }, [`dateChanges.${MAX_CHANGES - 1}`]: { $exists: false } },
            { $set: { checkIn: stay.checkIn, checkOut: stay.checkOut, nights: stay.nights, ...Object.fromEntries(PRICE.map(k => [k, q[k]])) },
              $unset: { remindedAt: 1 }, $push: { dateChanges: entry, ...(pay ? { extraPayments: pay._id } : {}) } },
            { returnDocument: "after" });
    } catch (e) {
        // The answer got lost: keep the nights unless we can see that the booking did not move
        const now = await Booking.findById(b._id).select("checkIn checkOut").lean().catch(() => null);
        if (now && sameDay(now.checkIn, b.checkIn) && sameDay(now.checkOut, b.checkOut)) await undo();
        throw e;
    }
    if (!upd) { await undo(); throw no409("This booking was just updated. Please refresh."); }

    // 3. Free the nights it no longer needs
    await BookingNight.deleteMany({ _id: { $in: free.map(x => x._id) } });
    return upd;
}

/** Cheaper dates, and the booking has moved: send the difference back. Can run again after a stop. */
async function finish(b, m) {
    const sent = await refundParts.give(b, "dates", m._id, m.back);
    await DateMove.updateOne({ _id: m._id }, { $set: { status: "done" } });
    return sent;
}

/** The change that waits for its payment, if the guest can still pay for it. */
async function waiting(b) {
    const m = await DateMove.findOne({ booking: b._id, status: "waiting", holdExpiresAt: { $gt: new Date() } }).lean();
    return m && payable(m, b) ? m : null;
}
const payable = (m, b, now = new Date()) => m.status === "waiting" && pricing.stageOf(b, now) === "confirmed" && !b.checkedInAt && sameDay(b.checkIn, m.from.checkIn) && sameDay(b.checkOut, m.from.checkOut)
    && b.total === m.from.total && new Date(m.to.checkIn) >= pricing.todayIST(now) && pricing.checkInMoment(new Date(b.checkIn)) > now;

/** The guest keeps the old dates: the held nights are open again. A payment that still arrives goes back. Returns whether a change was waiting. */
const keep = (bookingId) => turn(bookingId, () => dropWaiting(bookingId));
async function dropWaiting(bookingId) {
    const list = await DateMove.find({ booking: bookingId, status: "waiting" }).lean();
    for (const m of list) await drop(m);
    return list.length > 0;
}
async function drop(m) {
    await DateMove.updateOne({ _id: m._id, status: "waiting" }, { $set: { status: "dropped" } });
    await BookingNight.deleteMany({ _id: { $in: m.held }, expireAt: { $exists: true } });
    await Payment.updateMany({ move: m._id, status: { $in: ["created", "failed"] } }, { $set: { status: "cancelled" } });
}

/**
 * The difference was paid. The browser, the webhook and reconciliation can all come here with the same payment: it is used once.
 * When the booking can't be moved any more, it stays as it is and this payment goes back in full.
 */
const settle = (pay) => turn(pay.booking, async () => {
    const m = await DateMove.findById(pay.move).lean(), b = await Booking.findById(pay.booking).lean();
    if (!b) throw new Expresserror("Booking not found", 404);
    if ((b.extraPayments || []).some(id => String(id) === String(pay._id))) {
        await DateMove.updateOne({ _id: pay.move }, { $set: { status: "done" } });
        return { booking: b, moved: true, already: true };
    }
    if (m && payable(m, b) && Number(pay.amount) === m.diff) {
        try {
            const upd = await apply(b, { stay: m.to, q: m.price, diff: m.diff }, { move: m, pay, held: m.held });
            await DateMove.updateOne({ _id: m._id }, { $set: { status: "done" } });
            await tell(upd).catch(e => console.error("[notify]", e.message));
            return { booking: upd, moved: true };
        } catch (e) {
            if (!(e.statusCode && e.statusCode < 500)) throw e;   // our problem, not the guest's: it is tried again
        }
    }
    if (m) await drop(m);
    const [refund] = await refundParts.give(b, "unused", pay.move, [{ payment: pay._id, amount: pay.amount }]);
    await tellNotMoved(b, pay).catch(e => console.error("[notify]", e.message));
    return { booking: b, moved: false, refunded: true, refund };
});

// Safety net for a change that stopped half-way: frees the nights a booking holds outside its dates. Normally there are none.
// Left alone: nights held for a payment (they end by themselves) and nights locked in the last few minutes (that request may still run).
const SETTLED = 5 * 60 * 1000;
jobs.register("booking-nights", async ({ id }) => {
    const b = await Booking.findById(id).select("status checkIn nights").lean();
    const keepThese = b && b.status === "confirmed" ? nightsOf(b) : [];
    const extra = await BookingNight.find({ booking: id, night: { $nin: keepThese }, expireAt: null }).select("_id").lean();
    await BookingNight.deleteMany({ _id: { $in: extra.map(x => x._id).filter(x => x.getTimestamp().getTime() < Date.now() - SETTLED) } });
});
// The same for the money of a change to cheaper dates: did the booking move? Then the difference goes back now.
jobs.register("date-move", async ({ id }) => {
    const m = await DateMove.findById(id).lean();
    if (!m || m.status !== "moving") return;
    await turn(m.booking, async () => {
        const b = await Booking.findById(m.booking).lean();
        if (b && (b.dateChanges || []).some(x => String(x.move) === String(m._id))) await finish(b, m);
        else await DateMove.updateOne({ _id: m._id, status: "moving" }, { $set: { status: "dropped" } });
    });
});

// Guest: bell + email with the new e-ticket. Host: bell + email. (A failure here never undoes the change.)
async function tell(b) {
    const { buildSlip } = require("../utils/pdf.js");
    const [guest, host, pay, place] = await Promise.all([
        User.findById(b.guest).select("username email name").lean(),
        b.host ? User.findById(b.host).select("username email name").lean() : null,
        b.payment ? Payment.findById(b.payment).lean() : null,
        stayGuide.placeOf(b)
    ]);
    const n = b.dateChanges.length, moved = b.dateChanges[n - 1], diff = moved.diff || 0;
    const path = `/bookings/${b._id}`, url = baseUrl() + path;
    const d = (x) => new Date(x).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
    const body = `${b.code} · now ${d(b.checkIn)} to ${d(b.checkOut)}`;
    await notify(b.guest, `booking:${b._id}:dates:${n}`, { kind: "booking", title: "Booking dates changed", body: body + (diff > 0 ? ` · ${inr(diff)} paid` : diff < 0 ? ` · ${inr(-diff)} goes back to you` : ""), link: path });
    if (b.host) await notify(b.host, `booking:${b._id}:dates:${n}`, { kind: "booking", title: "A guest changed their dates", body, link: path });
    let pdf;
    try { pdf = await buildSlip(b.toObject(), pay, { hostName: host && (host.name || host.username), baseUrl: baseUrl(), address: place.address }); } catch (e) { console.error("[pdf]", e.message); }
    if (guest && guest.email) await sendMail({ to: guest.email, ...templates.datesChanged(b, moved, url), attachments: pdf ? [{ filename: `Stayora-${b.code}.pdf`, content: pdf, contentType: "application/pdf" }] : [] });
    if (host && host.email) await sendMail({ to: host.email, ...templates.datesChangedHost(b, moved, url) });
}

// Paid, but too late (or paid twice): the refund itself has its own messages (services/refundParts.js)
async function tellNotMoved(b, pay) {
    const first = await notify(b.guest, `payment:${pay._id}:not-moved`, { kind: "payment", title: "Your dates were not changed", body: `${b.code}: these dates could not be booked any more, so your ${inr(pay.amount)} goes back to you in full.`, link: `/bookings/${b._id}` });
    const user = first && await User.findById(b.guest).select("username email").lean();
    if (user && user.email) await sendMail({ to: user.email, ...templates.datesNotChanged(user, b, pay.amount, `${baseUrl()}/bookings/${b._id}`) });
}

module.exports = { MAX_CHANGES, blockedReason, open, takenNights, check, priceOf, costs, suggest, change, waiting, keep, settle };
