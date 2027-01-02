// Refunds: start one with the payment gateway, follow its status (webhooks, "check now"), and tell the guest.
// The status on the booking only moves when the gateway tells us something:
//   requested  -> we saved the refund and are about to ask the gateway
//   initiated  -> the gateway accepted the refund (Razorpay "pending": it is with the bank)
//   processed  -> the gateway says it has sent the money back (Razorpay "processed")
//   failed     -> the gateway refused it, or we could not reach it; the team is told and can retry
//   attention  -> still not processed long after it started: an admin has to look
// "credited" exists for gateways that confirm the money reached the account; Razorpay does not, so it is never set.
// Sandbox (no Razorpay keys): the refund is a test, marked refundTest, and the pages say no real money moved.
const Booking = require("../Models/booking.js");
const Payment = require("../Models/payment.js");
const User = require("../Models/user.js");
const payments = require("./payments.js");
const { notify } = require("./notify.js");
const { sendMail, templates } = require("../utils/mailer.js");

const LABELS = {
    none: "No refund",
    not_eligible: "Not eligible",
    requested: "Refund requested",
    pending: "Refund pending",
    initiated: "Refund initiated",
    processing: "Refund processing",
    processed: "Refund processed",
    credited: "Refund credited",
    failed: "Refund failed",
    attention: "Being checked by our team"
};
// Badge colour for each status
const TONE = { none: "done", not_eligible: "done", requested: "warn", pending: "warn", initiated: "warn", processing: "warn", processed: "ok", credited: "ok", failed: "bad", attention: "bad" };

// Razorpay: "normal speed refunds take 5-7 working days to reach the customer" (Razorpay refund docs).
// Only shown for real Razorpay refunds, never for test ones.
const PROVIDER_DAYS = { razorpay: "Razorpay says normal refunds usually reach your account in 5 to 7 working days. The exact time depends on your bank." };
const LATE_DAYS = 10;   // initiated but not processed after this many days: an admin looks at it

const baseUrl = () => (process.env.BASE_URL || "http://localhost:" + (process.env.PORT || 8080)).replace(/\/$/, "");

// Which statuses a gateway update may replace (it never goes backwards: a late "pending" can't undo "processed")
const FROM = {
    initiated: ["requested", "pending", "failed", "attention"],
    processed: ["requested", "pending", "initiated", "processing", "failed", "attention"],
    failed: ["requested", "pending", "initiated", "processing", "attention"]
};

// Ask the gateway to refund `amount` for this booking. Safe to call twice: the booking is claimed first.
// Only from "none" or "failed" (a failed refund moved no money); never while one is already with the gateway.
async function start(bookingId, { amount, paymentId, full }) {
    const now = new Date();
    // Claim: only one caller moves it to "requested" (a double click or a webhook racing the browser can't refund twice)
    const b = await Booking.findOneAndUpdate(
        { _id: bookingId, "cancel.refundStatus": { $in: ["none", "failed"] } },
        { $set: { "cancel.refundStatus": "requested", "cancel.refundRequestedAt": now, "cancel.refundUpdatedAt": now }, $unset: { "cancel.refundError": 1 } },
        { returnDocument: "before" }
    );
    if (!b) return null;
    const retry = b.cancel && b.cancel.refundStatus === "failed";
    const pay = await Payment.findById(paymentId || b.payment);
    if (!pay || !pay.providerPaymentId) return fail(b, "No payment found to refund");
    try {
        // A retry: the first attempt may have reached Razorpay even though we saw an error (a timeout after Razorpay
        // accepted it). Ask first. If Razorpay already has our refund, record that one instead of sending a second.
        let r = null;
        if (retry) {
            const list = await payments.fetchPaymentRefunds(pay.provider === "razorpay" && !(pay.test && payments.LIVE) ? pay.providerPaymentId : null)
                .catch((e) => { throw new Error("Couldn't check with the payment provider whether the first refund went through, so nothing was sent. Try again later. (" + String(e.message).slice(0, 80) + ")"); });
            r = (list || []).find(x => x.receipt === `${b.code}-R` && x.status !== "failed") || null;
            if (r) console.warn("[refund] retry found the earlier refund at the gateway, not sending again:", b.code, r.id);
        }
        if (!r) r = await payments.refund({ provider: pay.provider, paymentId: pay.providerPaymentId, amountRupees: amount, receipt: `${b.code}-R`, testPayment: !!pay.test });
        const before = (pay.refunds || []).filter(x => x.status !== "failed").reduce((n, x) => n + x.amount, 0);   // cheaper dates, earlier
        await Payment.updateOne({ _id: pay._id, "refunds.providerRefundId": { $ne: r.id } }, { status: full || before + amount >= pay.amount ? "refunded" : "partial_refund", $push: { refunds: { providerRefundId: r.id, amount, status: r.status, reason: (b.cancel && b.cancel.reason) || "Booking cancelled" } } });
        const set = { "cancel.refundId": r.id, "cancel.refundTest": !!r.test, "cancel.refundInitiatedAt": now, "cancel.refundUpdatedAt": now, "cancel.refundAmount": amount + others(b),
            paymentStatus: full ? "refunded" : "partially_refunded" };
        if (r.arn) set["cancel.refundArn"] = r.arn;
        if (r.status === "processed") { set["cancel.refundStatus"] = "processed"; set["cancel.refundProcessedAt"] = now; }
        else if (r.status === "failed") set["cancel.refundStatus"] = "failed";
        else set["cancel.refundStatus"] = "initiated";
        const upd = await Booking.findOneAndUpdate({ _id: b._id, "cancel.refundStatus": "requested" }, { $set: set }, { returnDocument: "after" });
        if (upd) await tell(upd);
        await require("./refundGuard.js").watch();   // surge alert (never throws)
        return upd;
    } catch (e) {
        console.error("[refund] fail:", b.code, e.message);
        return fail(b, e.message);
    }
}

/** What goes back on other payments than the booking's first one (the guest had paid extra for new dates). */
const others = (b) => ((b.cancel && b.cancel.others) || []).reduce((n, x) => n + x.amount, 0);
const mainAmount = (b) => ((b.cancel && b.cancel.refundAmount) || 0) - others(b);

/** Send a failed refund of a cancelled booking again (Admin). The parts on other payments have their own button. */
const retry = (b) => start(b._id, { amount: mainAmount(b), paymentId: b.payment, full: b.cancel.refundAmount >= b.total });

async function fail(b, why) {
    const upd = await Booking.findOneAndUpdate({ _id: b._id, "cancel.refundStatus": "requested" },
        { $set: { "cancel.refundStatus": "failed", "cancel.refundError": String(why || "").slice(0, 200), "cancel.refundUpdatedAt": new Date() } }, { returnDocument: "after" });
    if (upd) await tell(upd);
    return upd;
}

// The gateway told us something about a refund (webhook or "check now"). Returns the booking if it changed.
async function applyGateway(r) {
    if (!r || !r.id || !FROM[toOurs(r.status)]) return null;
    const ours = toOurs(r.status);
    const now = new Date();
    const set = { "cancel.refundStatus": ours, "cancel.refundUpdatedAt": now, "cancel.refundCheckedAt": now };
    if (ours === "processed") set["cancel.refundProcessedAt"] = now;
    if (ours === "initiated") set["cancel.refundInitiatedAt"] = now;
    if (r.arn) set["cancel.refundArn"] = r.arn;
    const upd = await Booking.findOneAndUpdate({ "cancel.refundId": r.id, "cancel.refundStatus": { $in: FROM[ours] } }, { $set: set }, { returnDocument: "after" });
    if (upd) {
        await Payment.updateOne({ "refunds.providerRefundId": r.id }, { $set: { "refunds.$.status": r.status } }).catch(() => { });
        await tell(upd);
    } else if (r.arn) {
        await Booking.updateOne({ "cancel.refundId": r.id, "cancel.refundArn": { $exists: false } }, { $set: { "cancel.refundArn": r.arn } });
    }
    if (!upd) await require("./refundParts.js").apply(r);   // not a booking's main refund: maybe one of the others
    return upd;
}
const toOurs = (s) => s === "processed" ? "processed" : s === "failed" ? "failed" : "initiated";

// "My refund hasn't arrived": ask the gateway for the latest, then report what we know.
async function check(b) {
    const c = b.cancel || {};
    let changed = null, asked = false, error = null;
    // Stayora's own sandbox refunds have nothing to ask; Razorpay test-mode refunds are asked like real ones
    // After going live, Razorpay's live API can't be asked about a refund made with test keys
    if (c.refundId && !/^rfnd_sbx_/.test(c.refundId) && !(c.refundTest && payments.LIVE) && ["initiated", "processing", "attention", "pending"].includes(c.refundStatus)) {
        try {
            const r = await payments.fetchRefund(c.refundId);
            if (r) { asked = true; changed = await applyGateway(r); }
        } catch (e) { error = "We couldn't reach the payment provider just now. Please try again in a few minutes."; }
    }
    await Booking.updateOne({ _id: b._id }, { $set: { "cancel.refundCheckedAt": new Date() } });
    const parts = require("./refundParts.js");
    const [now] = await parts.attach([changed ? changed.toObject() : await Booking.findById(b._id).lean()]);
    for (const p of (now.refundParts || []).filter(x => ["initiated", "attention"].includes(x.status))) {
        try { if (await parts.check(p)) asked = true; } catch (e) { error = "We couldn't reach the payment provider just now. Please try again in a few minutes."; }
    }
    return { booking: (await parts.attach([now]))[0], asked, error };
}

// Paid in more than one payment, so refunded in more than one: together they are as far as the slowest one
const SLOWEST = ["failed", "attention", "requested", "pending", "initiated", "processing", "processed", "credited"];
function overall(b) {
    const main = (b.cancel && b.cancel.refundStatus) || "none";
    const all = [main, ...(b.refundParts || []).map(p => p.status === "due" ? "requested" : p.status)];
    return all.length > 1 ? SLOWEST.find(s => all.includes(s)) || main : main;
}

// What to tell the guest about this refund right now (used by the refunds page and "check now")
function explain(b, now = new Date()) {
    const c = b.cancel || {};
    const st = overall(b);
    const days = (d) => d ? Math.floor((+now - +new Date(d)) / 86400000) : 0;
    const out = { status: st, label: LABELS[st] || st, tone: TONE[st] || "done", test: !!c.refundTest, timeline: "", next: "", canComplain: false };
    if (c.refundTest) out.timeline = "Test mode: this was a simulated payment and refund. No real money was charged or returned.";
    else if (["initiated", "processed"].includes(st) && c.refundId) out.timeline = PROVIDER_DAYS.razorpay;
    if (st === "requested") out.next = "We are sending your refund to the payment provider. This page updates when they confirm it.";
    else if (st === "initiated") { out.next = "The payment provider has accepted your refund and is sending it to your bank."; out.canComplain = days(c.refundInitiatedAt) >= 7; }
    else if (st === "processed") { out.next = c.refundTest ? "" : "The payment provider has sent the money back. If you don't see it yet, your bank may still be adding it."; out.canComplain = !c.refundTest && days(c.refundProcessedAt) >= 7; }
    else if (st === "failed") { out.next = "The refund could not be completed by the payment provider. Our team has been told and will fix it. You don't need to pay or do anything."; out.canComplain = true; }
    else if (st === "attention") { out.next = "Your refund is taking longer than expected, so our team is checking it with the payment provider."; out.canComplain = true; }
    else if (st === "not_eligible") out.next = "Under the cancellation policy no refund was due for this booking.";
    return out;
}

// Email + bell, once per booking and status. b can also be another refund in the shape of a booking (refundParts.asBooking).
// Each message names the money of its own refund: that is what the guest finds on the bank statement.
async function tell(b) {
    const st = b.cancel && b.cancel.refundStatus;
    if (!["initiated", "processed", "failed", "attention"].includes(st)) return;
    b = { ...(b.toObject ? b.toObject() : b) };
    b.cancel = { ...b.cancel, refundAmount: mainAmount(b) };
    const link = b.part && b.kind !== "cancel" ? `/refunds#r-${b.part}` : `/refunds#b-${b._id}`;
    const amount = "₹" + Number(b.cancel.refundAmount || 0).toLocaleString("en-IN");
    const t = {
        initiated: ["Refund initiated", `Your refund of ${amount} for booking ${b.code} was accepted by the payment provider.`],
        processed: [b.cancel.refundTest ? "Test refund done" : "Refund processed", b.cancel.refundTest ? `Test mode: the ${amount} refund for ${b.code} is simulated. No real money moved.` : `The payment provider has sent your refund of ${amount} for ${b.code} to your bank.`],
        failed: ["Refund needs our help", `The refund of ${amount} for ${b.code} did not go through. Our team is fixing it.`],
        attention: ["We're checking your refund", `Your refund for ${b.code} is taking longer than expected. Our team is checking it.`]
    }[st];
    const fresh = await notify(b.guest, `refund:${b._id}:${st}:${b.cancel.refundId || b.part || ""}`, { kind: "refund", title: t[0], body: t[1], link });
    if (!fresh) return;   // already told about this exact status
    const [user, pay] = await Promise.all([User.findById(b.guest).select("username email").lean(), b.payment ? Payment.findById(b.payment).select("providerPaymentId").lean() : null]);
    const to = (user && user.email) || b.guestEmail;
    if (to) await sendMail({ to, ...templates.refundUpdate(user || { username: b.guestName || "there" }, b, explain(b), baseUrl() + link, pay && pay.providerPaymentId) }).catch(e => console.error("[refund mail]", e.message));
}

// Daily: refunds stuck in "initiated" for too long go to an admin (and the guest is told we are checking)
async function sweepLate(now = new Date()) {
    const late = await Booking.find({ "cancel.refundStatus": "initiated", "cancel.refundInitiatedAt": { $lt: new Date(+now - LATE_DAYS * 86400000) }, ...(payments.LIVE ? { "cancel.refundTest": { $ne: true } } : {}) }).limit(200);
    let n = 0;
    for (const b of late) {
        const r = await check(b);
        if (r.booking && r.booking.cancel && r.booking.cancel.refundStatus !== "initiated") continue;   // the gateway had news
        const upd = await Booking.findOneAndUpdate({ _id: b._id, "cancel.refundStatus": "initiated" }, { $set: { "cancel.refundStatus": "attention", "cancel.refundUpdatedAt": new Date() } }, { returnDocument: "after" });
        if (upd) { n++; await tell(upd); }
    }
    return n;
}

module.exports = { LABELS, TONE, LATE_DAYS, start, retry, others, mainAmount, applyGateway, check, explain, sweepLate, tell };
