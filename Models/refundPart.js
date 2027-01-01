const mongoose = require("mongoose");
const { Schema } = mongoose;

// Money that goes back on one payment (services/refundParts.js). The refund of a cancelled booking's first payment is not
// here, it is in booking.cancel (services/refunds.js). Kinds:
//   dates   the guest moved to cheaper dates: the difference
//   cancel  the booking was cancelled after the guest had paid extra for new dates: the part on that extra payment
//   unused  the guest paid for new dates, but the booking could not be moved any more: all of it
//
// Status: due (saved, not sent yet) -> requested (asking the gateway) -> initiated (accepted, with the bank) -> processed.
//         failed: no money moved, an admin sends it again. attention: with the bank for too long, an admin looks at it.
const refundPartSchema = new Schema({
    key:     { type: String, required: true, unique: true, maxlength: 120 },   // what it is for: the same refund can't be saved twice
    kind:    { type: String, enum: ["dates", "cancel", "unused"], required: true },
    booking: { type: Schema.Types.ObjectId, ref: "Booking", required: true, index: true },
    payment: { type: Schema.Types.ObjectId, ref: "Payment", required: true, index: true },
    user:    { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    amount:  { type: Number, required: true, min: 1 },                         // rupees
    receipt: { type: String, required: true, maxlength: 40 },                  // shown on the gateway's dashboard; finds a refund whose answer got lost
    status:  { type: String, enum: ["due", "requested", "initiated", "processed", "failed", "attention"], default: "due" },
    refundId: { type: String, maxlength: 80 },                                 // the gateway's id (rfnd_...)
    test:    Boolean,                                                          // no real money moved
    arn:     { type: String, maxlength: 60 },                                  // the bank's reference
    error:   { type: String, maxlength: 200 },
    requestedAt: Date, initiatedAt: Date, processedAt: Date, checkedAt: Date
}, { timestamps: true });

refundPartSchema.index({ refundId: 1 }, { sparse: true });                     // refund webhooks
refundPartSchema.index({ status: 1, updatedAt: 1 });                           // reconciliation, Admin

module.exports = mongoose.models.RefundPart || mongoose.model("RefundPart", refundPartSchema);
