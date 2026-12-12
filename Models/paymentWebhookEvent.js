const mongoose = require("mongoose");
const { Schema } = mongoose;

// Every Razorpay webhook we accepted (signature checked). The event id is unique, so a repeated delivery
// (Razorpay retries until it gets a 200) is recognised and does nothing twice.
const eventSchema = new Schema({
    eventId:  { type: String, required: true, maxlength: 100 },               // x-razorpay-event-id, or a hash of the body
    event:    { type: String, maxlength: 60 },                                // payment.captured, refund.processed ...
    entityId: { type: String, maxlength: 60 },                                // pay_... / rfnd_...
    orderId:  { type: String, maxlength: 60 },
    status:   { type: String, enum: ["received", "processed", "failed"], default: "received" },
    attempts: { type: Number, default: 1 },
    error:    { type: String, maxlength: 300 },
    createdAt: { type: Date, default: Date.now }
});
eventSchema.index({ eventId: 1 }, { unique: true });
eventSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 86400 });     // kept for 90 days
eventSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.models.PaymentWebhookEvent || mongoose.model("PaymentWebhookEvent", eventSchema);
