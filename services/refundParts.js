// @ts-check
// Money that goes back on one payment of a booking (Models/refundPart.js):
//   dates   the guest moved to cheaper dates: the difference
//   cancel  the booking was cancelled after the guest had paid extra for new dates: the part on that extra payment
//   unused  the guest paid for new dates, but the booking could not be moved any more: all of it
// The refund of a cancelled booking's first payment stays in services/refunds.js.
//
// The same rules as there: saved before it is sent, claimed before the gateway is asked, so it is never sent twice. When a
// try ended in an error, the gateway is asked first whether the money went out anyway, and only an admin tries again.
const RefundPart = require("../Models/refundPart.js");
const Payment = require("../Models/payment.js");
const Booking = require("../Models/booking.js");
const payments = require("./payments.js");
const refunds = require("./refunds.js");
const { sha256 } = require("../utils/crypto.js");

const REASON = { dates: "Moved to cheaper dates", cancel: "Booking cancelled", unused: "The new dates were not free any more" };
const OPEN = ["due", "requested", "initiated", "failed", "attention"];
// Which statuses news from the gateway may replace (it never goes backwards)
const FROM = { initiated: ["requested", "failed", "attention"], processed: ["requested", "initiated", "failed", "attention"], failed: ["requested", "initiated", "attention"] };
const sum = (list) => list.reduce((n, x) => n + x.amount, 0);
const same = (a, b) => String(a) === String(b);
// Who can be asked about this payment? Not the test checkout, and after going live not about test payments either.
const askable = (pay) => pay.provider === "razorpay" && !(pay.test && payments.LIVE) ? pay.providerPaymentId : null;

/** What the guest still has with us on each payment of this booking, the first payment first. A refund on its way counts as gone. */
async function lefts(b) {
    const ids = [b.payment, ...(b.extraPayments || [])].filter(Boolean);
    const [pays, parts] = await Promise.all([Payment.find({ _id: { $in: ids } }).lean(), RefundPart.find({ payment: { $in: ids } }).lean()]);
    return ids.map(id => pays.find(p => same(p._id, id))).filter(Boolean).map(pay => {
        const sent = (pay.refunds || []).filter(r => r.status !== "failed");
        const onTheWay = parts.filter(x => same(x.payment, pay._id) && !sent.some(r => r.providerRefundId === x.refundId));
        return { pay, left: pay.amount - sum(sent) - sum(onTheWay) };
    });
}

/** Take `amount` from the payments in this order. short: what they don't cover (always 0, unless a payment record is missing). */
function take(list, amount) {
    const parts = [];
    for (const { pay, left } of list) {
        const n = Math.min(left, amount);
        if (n > 0) { parts.push({ payment: pay._id, amount: n }); amount -= n; }
    }
    return { parts, short: amount };
}

// Cheaper dates: what was paid last goes back first. Cancelled: the first payment goes back first (booking.cancel is about that one).
const forDates = async (b, amount) => take((await lefts(b)).reverse(), amount);
const forCancel = async (b, amount) => take(await lefts(b), amount);

/**
 * Save these refunds, so that none is forgotten if the server stops now. The same refund (kind + what it is for + payment) is saved once.
 * @param {any} b @param {"dates"|"cancel"|"unused"} kind @param {any} ref @param {{ payment: any, amount: number }[]} parts
 */
async function save(b, kind, ref, parts) {
    const out = [];
    for (const { payment, amount } of parts) {
        const key = `${kind}:${ref}:${payment}`;
        try {
            await RefundPart.updateOne({ key }, { $setOnInsert: { kind, booking: b._id, payment, user: b.guest, amount, receipt: `${b.code}-P${sha256(key).slice(0, 12)}`, status: "due" } }, { upsert: true });
        } catch (e) { if (e.code !== 11000) throw e; }
        out.push(await RefundPart.findOne({ key }).lean());
    }
    return out;
}

/** Ask the gateway to send one saved refund. Safe to call twice: it has to be claimed first, from "due" or "failed". */
async function send(id) {
    const was = await RefundPart.findOneAndUpdate({ _id: id, status: { $in: ["due", "failed"] } }, { $set: { status: "requested", requestedAt: new Date() }, $unset: { error: 1 } }, { returnDocument: "before" }).lean();
    if (!was) return RefundPart.findById(id).lean();
    try {
        const pay = await Payment.findById(was.payment).lean();
        if (!pay || !pay.providerPaymentId) throw new Error("No payment found to refund");
        let r = null;
        if (was.status === "failed") {
            const list = await payments.fetchPaymentRefunds(askable(pay))
                .catch((e) => { throw new Error("Couldn't check whether the first refund went through, so nothing was sent. Try again later. (" + String(e.message).slice(0, 80) + ")"); });
            r = (list || []).find(x => x.receipt === was.receipt && x.status !== "failed") || null;
        }
        if (!r) r = await payments.refund({ provider: pay.provider, paymentId: pay.providerPaymentId, amountRupees: was.amount, receipt: was.receipt, testPayment: !!pay.test });
        if (r.status === "failed") throw new Error("The payment provider refused the refund");
        return await record(was, r);
    } catch (e) {
        console.error("[refund part] fail:", was.receipt, e.message);
        return fail(id, e.message);
    }
}

/** Save and send. Can run again after a stop: every refund is saved once and sent once. */
async function give(b, kind, ref, parts) {
    const out = [];
    // One that failed before is not sent again from here: that is an admin's decision
    for (const p of await save(b, kind, ref, parts)) out.push(p.status === "due" ? await send(p._id) : p);
    return out;
}

// The gateway has this refund: put it on the payment and on our record
async function record(part, r) {
    const now = new Date(), done = r.status === "processed";
    await Payment.updateOne({ _id: part.payment, "refunds.providerRefundId": { $ne: r.id } }, { $push: { refunds: { providerRefundId: r.id, amount: part.amount, status: r.status, reason: REASON[part.kind] } } });
    await markPayment(part.payment);
    const upd = await RefundPart.findOneAndUpdate({ _id: part._id, status: "requested" },
        { $set: { status: done ? "processed" : "initiated", refundId: r.id, test: !!r.test, initiatedAt: now, ...(done ? { processedAt: now } : {}), ...(r.arn ? { arn: r.arn } : {}) } }, { returnDocument: "after" }).lean();
    if (upd) await tell(upd);
    await require("./refundGuard.js").watch();   // surge alert (never throws)
    return upd || RefundPart.findById(part._id).lean();
}

async function fail(id, why) {
    const upd = await RefundPart.findOneAndUpdate({ _id: id, status: "requested" }, { $set: { status: "failed", error: String(why || "").slice(0, 200) } }, { returnDocument: "after" }).lean();
    if (upd) await tell(upd);
    return upd;
}

// The payment's own status, from everything that went back on it (one step in the database, so two refunds at once can't mix it up)
const markPayment = (id) => Payment.updateOne({ _id: id, status: { $in: ["paid", "partial_refund", "refunded"] } }, [
    { $set: { status: { $let: {
        vars: { back: { $sum: { $map: { input: { $filter: { input: { $ifNull: ["$refunds", []] }, cond: { $ne: ["$$this.status", "failed"] } } }, in: "$$this.amount" } } } },
        in: { $cond: [{ $gte: ["$$back", "$amount"] }, "refunded", { $cond: [{ $gt: ["$$back", 0] }, "partial_refund", "paid"] }] }
    } } } }
], { updatePipeline: true });

/** News from the gateway about one of these refunds (webhook, or asked by us). Returns our record if it changed. */
async function apply(r) {
    if (!r || !r.id) return null;
    const ours = r.status === "processed" ? "processed" : r.status === "failed" ? "failed" : "initiated", now = new Date();
    const upd = await RefundPart.findOneAndUpdate({ refundId: r.id, status: { $in: FROM[ours] } },
        { $set: { status: ours, checkedAt: now, ...(ours === "processed" ? { processedAt: now } : {}), ...(r.arn ? { arn: r.arn } : {}) } }, { returnDocument: "after" }).lean();
    if (!upd) return null;
    await Payment.updateOne({ "refunds.providerRefundId": r.id }, { $set: { "refunds.$.status": r.status } });
    await markPayment(upd.payment);
    await tell(upd);
    return upd;
}

/** Ask the gateway for the latest about one refund that is with the bank. */
async function check(part) {
    await RefundPart.updateOne({ _id: part._id }, { $set: { checkedAt: new Date() } });
    if (!part.refundId || /^rfnd_sbx_/.test(part.refundId) || (part.test && payments.LIVE)) return null;
    return apply(await payments.fetchRefund(part.refundId));
}

/** "My refund hasn't arrived" for one of these: like refunds.check(), with the same answer. */
async function checkOne(b, part) {
    let now = part, error = null;
    try { now = await check(part) || part; } catch (e) { error = "We couldn't reach the payment provider just now. Please try again in a few minutes."; }
    return { booking: asBooking(b, now), error };
}

/** One of these refunds in the shape of a cancelled booking, so the texts, pages and emails of services/refunds.js fit it too. */
const asBooking = (b, part) => ({
    _id: b._id, code: b.code, guest: part.user, guestName: b.guestName, guestEmail: b.guestEmail, snapshot: b.snapshot, payment: part.payment, part: String(part._id), kind: part.kind,
    cancel: { refundStatus: part.status === "due" ? "requested" : part.status, refundAmount: part.amount, refundId: part.refundId, refundTest: part.test, refundArn: part.arn, refundError: part.error,
        refundInitiatedAt: part.initiatedAt, refundProcessedAt: part.processedAt, refundUpdatedAt: part.updatedAt }
});

// Bell + email, once per refund and status
async function tell(part) {
    const b = await Booking.findById(part.booking).select("code snapshot guestName guestEmail").lean();
    if (b) await refunds.tell(asBooking(b, part)).catch(e => console.error("[refund part] tell:", e.message));
}

/** Put the other parts of their refund on cancelled bookings (only those paid in more than one payment have any). */
async function attach(list) {
    const ids = list.filter(b => b && b.cancel && (b.cancel.others || []).length).map(b => b._id);
    if (!ids.length) return list;
    const parts = await RefundPart.find({ booking: { $in: ids }, kind: "cancel" }).sort({ createdAt: 1 }).lean();
    for (const b of list) if (b) b.refundParts = parts.filter(p => same(p.booking, b._id));
    return list;
}

/** For services/reconcile.js: refunds whose end we never heard of. It sends only what was never tried. */
async function sweep({ now, gateway, out, stuck, poll, limit }) {
    const old = (ms) => new Date(+now - ms);
    // The server stopped right after a cancellation: its parts are written on the booking, but maybe not saved here yet
    for (const b of await Booking.find({ status: "cancelled", "cancel.others.0": { $exists: true }, "cancel.at": { $lt: old(stuck / 2), $gt: old(7 * 86400000) } }).select("code guest cancel").limit(limit).lean()) await give(b, "cancel", b._id, b.cancel.others);
    for (const p of await RefundPart.find({ status: "due", createdAt: { $lt: old(stuck / 2) } }).limit(limit).lean()) { out.checked++; out.resolved++; await send(p._id); }
    for (const p of await RefundPart.find({ status: "requested", requestedAt: { $lt: old(stuck) } }).limit(limit).lean()) {
        out.checked++;
        const pay = await Payment.findById(p.payment).lean();
        const list = pay && gateway.MODE === "razorpay" && pay.provider === "razorpay" && !(pay.test && gateway.LIVE) ? await gateway.fetchPaymentRefunds(pay.providerPaymentId) : [];
        const r = (list || []).find(x => x.receipt === p.receipt && x.status !== "failed");
        if (r) { await record(p, r); out.resolved++; continue; }
        out.discrepancies++;
        await fail(p._id, "The refund never reached the payment provider, so no money was sent. It can be sent again safely from Admin > Payments.");
    }
    await RefundPart.find({ status: "initiated", initiatedAt: { $lt: old(refunds.LATE_DAYS * 86400000) } }).limit(limit).lean().then(async late => {
        for (const p of late) {
            const upd = await RefundPart.findOneAndUpdate({ _id: p._id, status: "initiated" }, { $set: { status: "attention" } }, { returnDocument: "after" }).lean();
            if (upd) await tell(upd);
        }
    });
    if (gateway.MODE !== "razorpay") return;
    for (const p of await RefundPart.find({ status: { $in: ["initiated", "attention"] }, refundId: { $exists: true }, $or: [{ checkedAt: { $exists: false } }, { checkedAt: { $lt: old(poll) } }] }).limit(limit).lean()) {
        out.checked++;
        try { if (await check(p)) out.updated++; } catch (e) { out.errors++; }
    }
}

module.exports = { OPEN, lefts, forDates, forCancel, save, send, give, apply, check, checkOne, attach, asBooking, sweep };
