// Razorpay settlement: one function decides what a Razorpay payment means for its booking.
// Called by the browser after checkout, by the webhook, and by the reconciliation job (services/reconcile.js), so all
// three apply exactly the same checks: the order is ours, the money was captured, the amount and currency match.
// A second captured payment for an already-paid order is recorded and refunded, never confirmed twice.
const Payment = require("../Models/payment.js");
const Booking = require("../Models/booking.js");
const payments = require("./payments.js");
const svc = require("./bookingService.js");

// Razorpay: payment ko booking se jodo aur confirm karo. details webhook se aaye hon to wahi, warna Razorpay se maango.
// Signature sirf ye batata hai ki payment Razorpay ki hai; paisa sach mein capture hua ya nahi, ye alag se check hota hai.
// Return: confirmPaid ka result, ya null (abhi capture nahi hua / match nahi hua: booking pending rehti hai).
/** @param {{ orderId: string, paymentId: string, details?: any }} p */
async function settleRazorpay({ orderId, paymentId, details }) {
    // RAZORPAY_LIVE=on with test keys: these are test payments, so they must not confirm real bookings
    if (payments.UNAVAILABLE) { console.error("[razorpay] payments are switched off (RAZORPAY_LIVE is on without live keys); not confirming", orderId); return null; }
    const order = await Payment.findOne({ provider: "razorpay", providerOrderId: orderId }).sort({ createdAt: 1 }).lean();
    if (!order) return null;
    details = details || await payments.fetchPayment(paymentId);
    if (!payments.isCapturedFor(details, { orderId, amountRupees: order.amount })) {
        // Authorized but not captured yet: note it, but don't confirm the booking (an uncaptured payment is given back by the bank)
        if (details && details.orderId === orderId && ["authorized", "created"].includes(details.status)) {
            await Payment.updateOne({ _id: order._id, status: { $in: ["created", "failed", "pending"] } }, { $set: { status: details.status === "authorized" ? "authorized" : "pending", method: details.method || "other", brand: details.brand, last4: details.last4 } });
        }
        console.warn("[razorpay] not confirming yet:", orderId, paymentId, details && details.status, details && details.amountPaise);
        return null;
    }
    let pay;
    try {
        pay = await Payment.findOneAndUpdate(
            { _id: order._id, status: { $in: ["created", "pending", "authorized", "failed", "cancelled"] } },
            { $set: { providerPaymentId: paymentId, status: "paid", capturedAt: new Date(), method: details.method || "other", brand: details.brand, last4: details.last4 }, $unset: { failureReason: 1, errorCode: 1 } },
            { returnDocument: "after" }
        );
    } catch (e) {
        if (e.code !== 11000) throw e;
    }
    if (!pay) pay = await Payment.findOne({ provider: "razorpay", providerPaymentId: paymentId });   // webhook ne pehle hi record kar diya
    if (!pay) {
        // This order was already paid by another payment, and now a second one was captured: record it and give it back
        try {
            pay = await Payment.create({ booking: order.booking, user: order.user, provider: "razorpay", providerOrderId: orderId, providerPaymentId: paymentId, amount: Number(details.amountPaise) / 100,
                status: "paid", capturedAt: new Date(), test: payments.TEST, method: details.method || "other", brand: details.brand, last4: details.last4, duplicateOf: order._id });
        } catch (e) {
            if (e.code !== 11000) throw e;
            pay = await Payment.findOne({ provider: "razorpay", providerPaymentId: paymentId });
        }
        if (!pay) return null;
    }
    if (pay.duplicateOf) {
        if (pay.status === "paid") await svc.refundDuplicate(pay, "A second payment was made for the same booking");
        return { booking: await Booking.findById(pay.booking), already: true, duplicate: true };
    }
    return svc.confirmPaid(pay.booking, pay);
}

module.exports = { settleRazorpay };
