const mongoose = require("mongoose");
const { Schema } = mongoose;

// One payment attempt (one Razorpay order, or one sandbox charge).
// The full card number, CVV, OTP, UPI PIN or bank PIN are NEVER stored: only the card network and last 4 digits.
//
// status (set by the server from what the gateway says, never by the browser):
//   created        order made, nothing paid yet
//   pending        the gateway is still working on it
//   authorized     the bank approved it but the money is not captured yet (the booking is NOT confirmed)
//   paid           captured: the money arrived (shown as "Captured")
//   failed         the last attempt failed (the guest can try again on the same order)
//   cancelled      the booking was cancelled or expired before anything was paid
//   refunded / partial_refund
const STATUSES = ["created", "pending", "authorized", "paid", "failed", "cancelled", "refunded", "partial_refund"];
const STATUS_LABEL = { created: "Created", pending: "Pending", authorized: "Authorized", paid: "Captured", failed: "Failed", cancelled: "Cancelled", refunded: "Refunded", partial_refund: "Partially refunded" };
const STATUS_TONE = { created: "done", pending: "warn", authorized: "warn", paid: "ok", failed: "bad", cancelled: "done", refunded: "done", partial_refund: "done" };

const paymentSchema = new Schema({
    booking:  { type: Schema.Types.ObjectId, ref: "Booking", required: true, index: true },
    user:     { type: Schema.Types.ObjectId, ref: "User", required: true },
    move:     { type: Schema.Types.ObjectId, ref: "DateMove" },                // pays the difference for other dates, not the booking itself
    provider: { type: String, enum: ["razorpay", "sandbox"], required: true },
    test:     { type: Boolean, default: true },                               // test-mode payment: no real money
    providerOrderId:   { type: String, index: true },
    providerPaymentId: { type: String },
    amount:   { type: Number, required: true, min: 0 },                       // rupees
    currency: { type: String, default: "INR" },
    method:   { type: String, enum: ["card", "upi", "netbanking", "wallet", "other"], default: "other" },
    brand:    { type: String, maxlength: 20 },                                // visa / mastercard / rupay / amex
    last4:    { type: String, maxlength: 4 },
    status:   { type: String, enum: STATUSES, default: "created" },
    failureReason: { type: String, maxlength: 200 },
    errorCode: { type: String, maxlength: 60 },
    capturedAt: { type: Date },
    // A second payment captured for a booking that was already paid: refunded automatically
    duplicateOf: { type: Schema.Types.ObjectId, ref: "Payment" },
    refundClaimedAt: { type: Date },                                          // stops two refunds of this payment
    refundReason: { type: String, maxlength: 200 },
    // Reconciliation (services/reconcile.js): checking an unfinished payment against Razorpay when no webhook came.
    //   state: checking (still asking, with backoff) | resolved (gateway and our records agree) | discrepancy (an admin must look)
    recon: {
        state: { type: String, enum: ["checking", "resolved", "discrepancy"] },
        attempts: { type: Number, default: 0 },
        lastAt: Date,
        nextAt: Date,
        lockedUntil: Date,              // one checker at a time (overlapping cron runs)
        note: { type: String, maxlength: 300 },
        resolvedBy: { type: Schema.Types.ObjectId, ref: "User" }
    },
    refunds: [{
        providerRefundId: String,
        amount: Number,
        status: String,
        reason: { type: String, maxlength: 200 },
        at: { type: Date, default: Date.now }
    }]
}, { timestamps: true });

// Ek hi payment id do baar record nahi ho sakti (webhook + browser dono aa jayein to bhi ek hi baar maani jayegi)
paymentSchema.index({ providerPaymentId: 1 }, { unique: true, partialFilterExpression: { providerPaymentId: { $type: "string" } } });
paymentSchema.index({ user: 1, createdAt: -1 });
paymentSchema.index({ status: 1, createdAt: -1 });
paymentSchema.index({ "refunds.providerRefundId": 1 }, { sparse: true });
paymentSchema.index({ "recon.state": 1, "recon.nextAt": 1 });

paymentSchema.statics.STATUSES = STATUSES;
paymentSchema.statics.STATUS_LABEL = STATUS_LABEL;
paymentSchema.statics.STATUS_TONE = STATUS_TONE;

module.exports = mongoose.models.Payment || mongoose.model("Payment", paymentSchema);
