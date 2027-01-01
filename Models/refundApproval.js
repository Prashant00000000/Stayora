const mongoose = require("mongoose");
const { Schema } = mongoose;

// Maker-checker for large refunds: one admin asks (maker), a DIFFERENT admin with the refunds.approve permission
// approves or rejects (checker). Only an approved request sends money, and it is sent once (status moves forward
// with conditional updates: pending -> approved -> executed / failed, or pending -> rejected / cancelled).
const STATUSES = ["pending", "approved", "executed", "failed", "rejected", "cancelled"];

const refundApprovalSchema = new Schema({
    payment:   { type: Schema.Types.ObjectId, ref: "Payment", required: true },
    booking:   { type: Schema.Types.ObjectId, ref: "Booking" },
    bookingCode: { type: String, maxlength: 40 },
    action:    { type: String, enum: ["duplicate", "cancel", "retry", "part"], required: true },   // what the refund button would do
    amount:    { type: Number, required: true, min: 0 },                                     // rupees
    reason:    { type: String, required: true, maxlength: 300 },
    status:    { type: String, enum: STATUSES, default: "pending", index: true },
    requestedBy:   { type: Schema.Types.ObjectId, ref: "User", required: true },
    requestedName: { type: String, maxlength: 60 },
    decidedBy:     { type: Schema.Types.ObjectId, ref: "User" },
    decidedName:   { type: String, maxlength: 60 },
    decidedAt: Date,
    decisionNote: { type: String, maxlength: 300 },
    result:    { type: String, maxlength: 300 }
}, { timestamps: true });

// At most one open request per payment (two clicks, or two admins, can't queue the same refund twice)
refundApprovalSchema.index({ payment: 1 }, { unique: true, partialFilterExpression: { status: { $in: ["pending", "approved"] } } });

refundApprovalSchema.statics.STATUSES = STATUSES;
module.exports = mongoose.models.RefundApproval || mongoose.model("RefundApproval", refundApprovalSchema);
