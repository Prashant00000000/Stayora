const mongoose = require("mongoose");
const { Schema } = mongoose;

// Payment record. Card number ya CVV KABHI save nahi hota (sirf brand + last 4 digits), jaisa asli sites karti hain.
const paymentSchema = new Schema({
    booking:  { type: Schema.Types.ObjectId, ref: "Booking", required: true, index: true },
    user:     { type: Schema.Types.ObjectId, ref: "User", required: true },
    provider: { type: String, enum: ["razorpay", "sandbox"], required: true },
    providerOrderId:   { type: String, index: true },
    providerPaymentId: { type: String },
    amount:   { type: Number, required: true, min: 0 },                       // rupees
    currency: { type: String, default: "INR" },
    method:   { type: String, enum: ["card", "upi", "netbanking", "wallet", "other"], default: "other" },
    brand:    { type: String, maxlength: 20 },                                // visa / mastercard / rupay / amex
    last4:    { type: String, maxlength: 4 },
    status:   { type: String, enum: ["created", "paid", "failed", "refunded", "partial_refund"], default: "created" },
    failureReason: { type: String, maxlength: 200 },
    refunds: [{
        providerRefundId: String,
        amount: Number,
        status: String,
        at: { type: Date, default: Date.now }
    }]
}, { timestamps: true });

// Ek hi payment id do baar record nahi ho sakti (webhook + browser dono aa jayein to bhi ek hi baar maani jayegi)
paymentSchema.index({ providerPaymentId: 1 }, { unique: true, partialFilterExpression: { providerPaymentId: { $type: "string" } } });

module.exports = mongoose.models.Payment || mongoose.model("Payment", paymentSchema);
