// Reconciliation: compare our payment and refund records with Razorpay when the normal path (browser + webhook)
// didn't finish. Runs from the cron (/internal/cron) and from Admin > Operations ("Run now").
//
// Rules it never breaks:
//   * It only ASKS Razorpay (GET). It never creates an order, captures, charges or refunds by itself.
//   * A payment is confirmed only through settleRazorpay(), the same checks as the browser and the webhook:
//     our order, captured (not just authorized), full amount, INR. Anything that doesn't match is a "discrepancy"
//     for an admin, never a confirmed booking.
//   * A refund that got stuck is looked up at Razorpay (by our receipt "<code>-R"). If Razorpay has it, we record it.
//     If Razorpay has no such refund, no money moved: the refund is marked "failed" so an admin can send it again.
//     It is never sent again automatically.
//   * Every change goes through the same conditional updates as the rest of the app (status only moves forward),
//     so two runs at once, or a run racing a late webhook, change things once.
//   * Retries back off (15 min, 30, 1 h, 2 h ... at most 12 h) and stop after MAX_ATTEMPTS; then an admin is told.
const Payment = require("../Models/payment.js");
const Booking = require("../Models/booking.js");
const RefundPart = require("../Models/refundPart.js");
const payments = require("./payments.js");
const refunds = require("./refunds.js");
const refundParts = require("./refundParts.js");
const svc = require("./bookingService.js");
const { settleRazorpay } = require("./settlement.js");
const monitor = require("../utils/monitor.js");
const { withLock } = require("../utils/jobLock.js");

const MIN = 60 * 1000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const STALE = 15 * MIN;          // younger than this: the browser / webhook may still be on it
const MAX_AGE = 7 * DAY;         // Razorpay orders older than this are not chased
const MAX_ATTEMPTS = 6;
const BACKOFF = (n) => Math.min(12 * HOUR, 15 * MIN * 2 ** Math.max(0, n - 1));
const LEASE = 5 * MIN;
const REFUND_STUCK = 30 * MIN;   // a refund "requested" this long ago never got the gateway's answer saved
const REFUND_POLL = DAY;         // ask about refunds still with the bank once a day

const rupees = (paise) => "₹" + (Number(paise || 0) / 100).toLocaleString("en-IN");
const idOf = (x) => String(x && x._id || x);

// ---------- payments ----------
async function claim(p, now) {
    return Payment.findOneAndUpdate(
        { _id: p._id, $or: [{ "recon.lockedUntil": { $exists: false } }, { "recon.lockedUntil": { $lte: now } }] },
        { $set: { "recon.lockedUntil": new Date(now.getTime() + LEASE), "recon.state": "checking", "recon.lastAt": now }, $inc: { "recon.attempts": 1 } },
        { returnDocument: "after" }
    ).lean();
}
const finish = (p, set) => Payment.updateOne({ _id: p._id }, { $set: { ...set, "recon.lockedUntil": new Date(0) } });
const resolve = (p, note) => finish(p, { "recon.state": "resolved", "recon.note": note.slice(0, 300) });
async function discrepancy(p, note, out) {
    out.discrepancies++;
    await finish(p, { "recon.state": "discrepancy", "recon.note": note.slice(0, 300) });
    await monitor.event("reconcile", "Payment needs an admin: " + note, { level: "warning", meta: { payment: idOf(p), order: p.providerOrderId } });
}
// Not settled yet: try again later, or hand to an admin after MAX_ATTEMPTS
async function later(p, note, out, { uncertain = false, now }) {
    const attempts = (p.recon && p.recon.attempts) || 1;
    if (attempts >= MAX_ATTEMPTS) {
        if (uncertain) return discrepancy(p, `${note} (after ${attempts} checks)`, out);
        out.resolved++;
        return resolve(p, `${note}. Stopped checking after ${attempts} tries: no money was captured.`);
    }
    out.retry++;
    return finish(p, { "recon.state": "checking", "recon.note": note.slice(0, 300), "recon.nextAt": new Date(now.getTime() + BACKOFF(attempts)) });
}

// One unfinished Razorpay order: what does Razorpay say happened?
async function checkOrder(p0, { now, gateway, out }) {
    const p = await claim(p0, now);
    if (!p) return;                                    // another run is on it
    out.checked++;
    if (p.test && gateway.LIVE) { out.resolved++; return resolve(p, "Test-mode payment: the live gateway can't be asked about it, and no real money was involved."); }
    let items;
    try { items = await gateway.fetchOrderPayments(p.providerOrderId); }
    catch (e) { out.errors++; return later(p, "Couldn't reach Razorpay: " + String(e.message).slice(0, 120), out, { uncertain: true, now }); }
    if (items === null) { out.resolved++; return resolve(p, "Nothing to ask the gateway about (test checkout)."); }

    const captured = items.filter(x => x.status === "captured");
    if (captured.length) {
        const bad = [];
        let ok = 0;
        for (const c of captured) {
            const r = await settleRazorpay({ orderId: p.providerOrderId, paymentId: c.id, details: c });
            if (r) ok++; else bad.push(c);
        }
        if (bad.length) {
            const c = bad[0];
            return discrepancy(p, `Razorpay has a captured payment ${c.id} for this order that does not match it (${rupees(c.amountPaise)} ${c.currency || ""}, order ${c.orderId}). It was NOT used to confirm the booking.`, out);
        }
        out.confirmed += ok;
        out.resolved++;
        await resolve(p, `Settled from Razorpay: ${ok} captured payment(s) found without a webhook.`);
        const b = await Booking.findById(p.booking).select("code status").lean();
        await monitor.event("reconcile", `Booking ${b ? b.code : idOf(p.booking)} settled from Razorpay (no webhook arrived): ${b ? b.status : "?"}`, { meta: { payment: idOf(p), order: p.providerOrderId } });
        return;
    }
    if (items.some(x => x.status === "authorized")) {
        await Payment.updateOne({ _id: p._id, status: { $in: ["created", "pending", "failed"] } }, { $set: { status: "authorized" } });
        return later(p, "The bank authorized a payment but Razorpay has not captured it", out, { uncertain: true, now });
    }
    // For other dates (services/dateChange.js): the booking itself is fine, only this payment is open
    if (p.move) return later(p, "Nothing paid for the new dates yet", out, { now });
    const b = await Booking.findById(p.booking).select("status payment").lean();
    if (!b) { out.resolved++; return resolve(p, "The booking no longer exists and nothing was captured."); }
    if (b.status === "confirmed" && String(b.payment || "") !== idOf(p)) { out.resolved++; return resolve(p, "The booking was paid with another payment; nothing was captured on this order."); }
    if (["expired", "cancelled"].includes(b.status)) { out.resolved++; return resolve(p, `No money was captured, and the booking is ${b.status}.`); }
    return later(p, items.length ? "Only failed attempts so far" : "No payment attempt at Razorpay yet", out, { now });
}

// A captured payment that never got attached to its booking (the server stopped between the two steps)
// Only cases where nothing about a refund was tried yet: a refund that was tried and failed is an admin's call,
// never re-sent from here.
async function attachPaid(p, out) {
    const b = await Booking.findById(p.booking).select("status payment code cancel").lean();
    if (!b || String(b.payment || "") === idOf(p)) return;
    // Paid for other dates: used, or sent back in full. A refund that was saved already is followed in runRefunds.
    if (p.move && await RefundPart.exists({ payment: p._id, kind: "unused" })) return;
    const refundTried = !p.move && b.cancel && b.cancel.refundStatus && b.cancel.refundStatus !== "none";
    if (b.status === "cancelled" && refundTried) return;
    out.checked++;
    const r = await svc.confirmPaid(b._id, p);
    out.resolved++;
    const what = r && r.moved ? "used for the new dates" : r && r.refunded ? "refunded (dates were gone)" : r && r.duplicate ? "refunded as a duplicate" : r && r.already ? "already settled" : "confirmed";
    if (r && !r.already) out.confirmed++;
    await monitor.event("reconcile", `Captured payment ${p.providerPaymentId || idOf(p)} for ${b.code} was not attached to its booking: ${what}.`, { meta: { payment: idOf(p) } });
}

// A duplicate-payment refund that was claimed but never finished (crash between asking and saving)
async function finishDuplicateRefund(p, { gateway, out }) {
    let found = null;
    if (p.provider === "razorpay" && gateway.MODE === "razorpay" && !(p.test && gateway.LIVE)) {
        let list;
        try { list = await gateway.fetchPaymentRefunds(p.providerPaymentId); } catch (e) { out.errors++; return; }
        found = (list || []).find(r => r.status !== "failed" && Number(r.amountPaise) >= Math.round(p.amount * 100)) || null;
    }
    out.checked++;
    if (found) {
        await Payment.updateOne({ _id: p._id, status: "paid", "refunds.providerRefundId": { $ne: found.id } },
            { $set: { status: "refunded" }, $unset: { failureReason: 1 }, $push: { refunds: { providerRefundId: found.id, amount: p.amount, status: found.status, reason: p.refundReason || "Duplicate payment" } } });
        out.resolved++;
        return monitor.event("reconcile", `Duplicate-payment refund ${found.id} was made at Razorpay but not saved; recorded now.`, { meta: { payment: idOf(p) } });
    }
    // Razorpay has no refund for it: nothing was sent. Release the claim so an admin can send it (never automatic).
    await Payment.updateOne({ _id: p._id, status: "paid", refundClaimedAt: p.refundClaimedAt },
        { $unset: { refundClaimedAt: 1 }, $set: { failureReason: "Refund of duplicate payment never reached the payment provider. No money was sent; it can be sent again from Admin > Payments." } });
    out.discrepancies++;
    await monitor.event("reconcile", `Duplicate payment ${p.providerPaymentId} still needs its refund: nothing was sent.`, { level: "warning", meta: { payment: idOf(p) } });
}

async function runPayments({ now = new Date(), gateway = payments, limit = 50 } = {}) {
    const out = { checked: 0, confirmed: 0, resolved: 0, retry: 0, discrepancies: 0, errors: 0 };
    if (gateway.MODE === "razorpay") {
        const open = await Payment.find({
            provider: "razorpay", status: { $in: ["created", "pending", "authorized", "failed"] }, providerOrderId: { $exists: true },
            duplicateOf: { $exists: false }, createdAt: { $lt: new Date(+now - STALE), $gt: new Date(+now - MAX_AGE) },
            "recon.state": { $nin: ["resolved", "discrepancy"] },
            $or: [{ "recon.nextAt": { $exists: false } }, { "recon.nextAt": { $lte: now } }]
        }).sort({ createdAt: 1 }).limit(limit).lean();
        for (const p of open) {
            try { await checkOrder(p, { now, gateway, out }); }
            catch (e) { out.errors++; await monitor.capture(e, { area: "reconcile", meta: { payment: idOf(p) } }); await finish(p, { "recon.nextAt": new Date(now.getTime() + BACKOFF(2)) }).catch(() => { }); }
        }
    }
    // Only payments whose booking does NOT point at them (a plain find would fill the limit with normal, attached payments)
    const paid = await Payment.aggregate([
        { $match: { status: "paid", duplicateOf: { $exists: false }, refundClaimedAt: { $exists: false }, failureReason: { $exists: false },
            updatedAt: { $lt: new Date(+now - STALE), $gt: new Date(+now - MAX_AGE) } } },
        { $lookup: { from: Booking.collection.name, localField: "booking", foreignField: "_id", as: "b", pipeline: [{ $project: { payment: 1, extraPayments: 1 } }] } },
        // Also fine: a payment for new dates that the booking has (booking.extraPayments)
        { $match: { $expr: { $and: [{ $ne: [{ $first: "$b.payment" }, "$_id"] }, { $not: [{ $in: ["$_id", { $ifNull: [{ $first: "$b.extraPayments" }, []] }] }] }] } } },
        { $project: { b: 0 } },
        { $sort: { updatedAt: 1 } },
        { $limit: limit }
    ]);
    for (const p of paid) {
        try { await attachPaid(p, out); } catch (e) { out.errors++; await monitor.capture(e, { area: "reconcile", meta: { payment: idOf(p) } }); }
    }
    const claimed = await Payment.find({ status: "paid", refundClaimedAt: { $lt: new Date(+now - REFUND_STUCK) } }).limit(limit).lean();
    for (const p of claimed) {
        try { await finishDuplicateRefund(p, { gateway, out }); } catch (e) { out.errors++; await monitor.capture(e, { area: "reconcile", meta: { payment: idOf(p) } }); }
    }
    return out;
}

// ---------- refunds ----------
const OURS = (s) => s === "processed" ? "processed" : s === "failed" ? "failed" : "initiated";

// "requested" for too long: Razorpay may have made the refund while our save failed. Look it up by our receipt.
async function settleRequested(b, { now, gateway, out }) {
    out.checked++;
    const receipt = `${b.code}-R`;
    const pays = await Payment.find({ booking: b._id, providerPaymentId: { $exists: true } }).lean();
    let found = null, pay = null;
    for (const p of pays) {
        if (p.provider !== "razorpay" || gateway.MODE !== "razorpay" || (p.test && gateway.LIVE)) continue;
        let list;
        try { list = await gateway.fetchPaymentRefunds(p.providerPaymentId); }
        catch (e) { out.errors++; return; }   // couldn't ask: leave it for the next run, change nothing
        const hit = (list || []).find(r => r.receipt === receipt);
        if (hit) { found = hit; pay = p; break; }
    }
    if (found) {
        const st = OURS(found.status);
        const set = { "cancel.refundStatus": st, "cancel.refundId": found.id, "cancel.refundTest": !!found.test, "cancel.refundUpdatedAt": now, "cancel.refundInitiatedAt": b.cancel.refundRequestedAt || now,
            paymentStatus: Number(found.amountPaise) >= Math.round((b.total - refunds.others(b)) * 100) ? "refunded" : "partially_refunded" };
        if (st === "processed") set["cancel.refundProcessedAt"] = now;
        if (found.arn) set["cancel.refundArn"] = found.arn;
        const upd = await Booking.findOneAndUpdate({ _id: b._id, "cancel.refundStatus": "requested" }, { $set: set }, { returnDocument: "after" });
        if (!upd) return;
        await Payment.updateOne({ _id: pay._id, "refunds.providerRefundId": { $ne: found.id } },
            { $set: { status: set.paymentStatus === "refunded" ? "refunded" : "partial_refund" }, $push: { refunds: { providerRefundId: found.id, amount: Number(found.amountPaise) / 100, status: found.status, reason: (b.cancel && b.cancel.reason) || "Booking cancelled" } } });
        out.resolved++;
        await monitor.event("reconcile", `Refund ${found.id} for ${b.code} existed at Razorpay but was not saved; recorded as ${st}.`, { meta: { booking: idOf(b) } });
        return refunds.tell(upd);
    }
    // Razorpay has no refund with our receipt (or this was a test-checkout refund): no money left us.
    const upd = await Booking.findOneAndUpdate({ _id: b._id, "cancel.refundStatus": "requested" },
        { $set: { "cancel.refundStatus": "failed", "cancel.refundUpdatedAt": now, "cancel.refundError": "The refund never reached the payment provider, so no money was sent. It can be sent again safely from Admin > Payments." } },
        { returnDocument: "after" });
    if (!upd) return;
    out.discrepancies++;
    await monitor.event("reconcile", `Refund for ${b.code} was stuck before reaching the gateway; marked failed for an admin to resend.`, { level: "warning", meta: { booking: idOf(b) } });
    return refunds.tell(upd);
}

async function runRefunds({ now = new Date(), gateway = payments, limit = 50 } = {}) {
    const out = { checked: 0, resolved: 0, updated: 0, discrepancies: 0, errors: 0 };
    const stuck = await Booking.find({ "cancel.refundStatus": "requested", "cancel.refundUpdatedAt": { $lt: new Date(+now - REFUND_STUCK) } }).limit(limit).lean();
    for (const b of stuck) {
        try { await settleRequested(b, { now, gateway, out }); } catch (e) { out.errors++; await monitor.capture(e, { area: "reconcile", meta: { booking: idOf(b) } }); }
    }
    // The server stopped right after a cancellation, before its refund was even started: no money was sent. An admin sends it.
    const never = await Booking.find({ status: "cancelled", paymentStatus: "paid", "cancel.refundStatus": "none", "cancel.refundAmount": { $gt: 0 }, "cancel.at": { $lt: new Date(+now - REFUND_STUCK), $gt: new Date(+now - MAX_AGE) } }).select("_id").limit(limit).lean();
    for (const b of never) {
        const upd = await Booking.findOneAndUpdate({ _id: b._id, "cancel.refundStatus": "none" }, { $set: { "cancel.refundStatus": "failed", "cancel.refundUpdatedAt": now, "cancel.refundError": "The refund was never started, so no money was sent. It can be sent safely from Admin > Payments." } }, { returnDocument: "after" });
        if (!upd) continue;
        out.checked++; out.discrepancies++;
        await monitor.event("reconcile", `Refund for ${upd.code} was never started; marked failed for an admin to send.`, { level: "warning", meta: { booking: idOf(upd) } });
        await refunds.tell(upd);
    }
    // The other refunds: cheaper dates, extra payments of cancelled bookings, payments for dates that were gone
    try { await refundParts.sweep({ now, gateway, out, stuck: REFUND_STUCK, poll: REFUND_POLL, limit }); }
    catch (e) { out.errors++; await monitor.capture(e, { area: "reconcile" }); }
    // Refunds still with the bank: ask once a day (the 10-day "attention" sweep stays in refunds.sweepLate)
    if (gateway.MODE === "razorpay") {
        const waiting = await Booking.find({ "cancel.refundStatus": { $in: ["initiated", "attention"] }, "cancel.refundId": { $exists: true },
            $or: [{ "cancel.refundCheckedAt": { $exists: false } }, { "cancel.refundCheckedAt": { $lt: new Date(+now - REFUND_POLL) } }] }).limit(limit);
        for (const b of waiting) {
            try {
                out.checked++;
                const r = await refunds.check(b);
                if (r.error) out.errors++;
                else if (r.booking && r.booking.cancel && r.booking.cancel.refundStatus !== b.cancel.refundStatus) out.updated++;
            } catch (e) { out.errors++; }
        }
    }
    return out;
}

// What an admin must look at (Admin > Operations)
async function unresolved() {
    const [pays, refundsOpen] = await Promise.all([
        Payment.find({ "recon.state": "discrepancy" }).sort({ "recon.lastAt": -1 }).limit(50).lean(),
        Booking.find({ $or: [{ "cancel.refundStatus": { $in: ["failed", "attention"] } }, { "cancel.refundStatus": "requested", "cancel.refundUpdatedAt": { $lt: new Date(Date.now() - REFUND_STUCK) } }] })
            .sort({ "cancel.refundUpdatedAt": -1 }).limit(50).select("code guestName total cancel paymentStatus").lean()
    ]);
    const parts = await RefundPart.find({ $or: [{ status: { $in: ["failed", "attention"] } }, { status: { $in: ["due", "requested"] }, updatedAt: { $lt: new Date(Date.now() - REFUND_STUCK) } }] }).sort({ updatedAt: -1 }).limit(50).populate("booking", "code guestName").lean();
    const dupes = await Payment.find({ status: "paid", duplicateOf: { $exists: true }, refundClaimedAt: { $exists: false }, failureReason: { $exists: true } }).limit(50).lean();
    return { payments: pays, refunds: refundsOpen, parts, duplicates: dupes };
}

// An admin looked at a discrepancy and settled it by hand (with a note, kept on the payment and in the log)
async function markResolved(paymentId, admin, note) {
    const p = await Payment.findOneAndUpdate({ _id: paymentId, "recon.state": "discrepancy" },
        { $set: { "recon.state": "resolved", "recon.note": ("Resolved by an admin: " + note).slice(0, 300), "recon.resolvedBy": admin._id, "recon.lastAt": new Date() } }, { returnDocument: "after" });
    if (p) await monitor.event("reconcile", `Discrepancy on payment ${p.providerPaymentId || p.providerOrderId} resolved by an admin: ${note}`, { level: "warning", meta: { payment: idOf(p), admin: idOf(admin) } });
    return p;
}

// Full run under a lease (overlapping cron calls do it once)
async function run(opts = {}) {
    const r = await withLock("reconcile", 4 * MIN, async () => {
        const p = await runPayments(opts);
        const f = await runRefunds(opts);
        return { payments: p, refunds: f };
    });
    if (r && !r.skipped) {
        const need = r.payments.discrepancies + r.refunds.discrepancies;
        if (need) await monitor.alert("reconcile", `${need} payment/refund item(s) need an admin`, `Reconciliation found ${need} item(s) it could not settle safely by itself. Nothing was charged or refunded automatically.`, { area: "reconcile" });
    }
    return r;
}

module.exports = { run, runPayments, runRefunds, unresolved, markResolved, MAX_ATTEMPTS, BACKOFF, STALE, REFUND_STUCK };
