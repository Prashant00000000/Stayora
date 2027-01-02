const mongoose = require("mongoose");
const { Schema } = mongoose;

// Money for a host's finished stays (services/payouts.js). Stayora never moves this money by itself: an admin makes the
// transfer in the bank or UPI app and writes its reference here.
//   open       an admin started it: these stays are taken, the transfer is not made yet
//   sent       the transfer was made (reference)
//   cancelled  nothing was sent: the stays are free again
//   returned   the bank sent the money back: the stays are free again
const LIVE = ["open", "sent"];

const payoutSchema = new Schema({
    code:     { type: String, required: true, unique: true, maxlength: 20 },            // PO-XXXXXX
    host:     { type: Schema.Types.ObjectId, ref: "User", required: true },
    hostName: { type: String, maxlength: 80 },
    test:     { type: Boolean, required: true },                                        // the guests made test payments: no real money, ever
    amount:   { type: Number, required: true, min: 1 },                                 // rupees, the sum of the stays
    stays:    { type: [{ _id: false, booking: { type: Schema.Types.ObjectId, ref: "Booking", required: true }, code: String, title: String, checkIn: Date, checkOut: Date, amount: Number }], required: true },
    // Where the money goes, as the host had it when the payout was started. enc (the full details) is removed when it is finished
    to:       { method: { type: String, enum: ["upi", "bank"] }, name: String, hint: String, enc: { type: String, select: false } },
    status:    { type: String, enum: ["open", "sent", "cancelled", "returned"], default: "open" },
    reference: { type: String, maxlength: 60 },                                         // the bank's or UPI app's number for the transfer
    note:      { type: String, maxlength: 300 },                                        // why it was cancelled, or why the bank sent it back
    startedBy: { type: Schema.Types.ObjectId, ref: "User" }, startedName: String,
    sentBy:    { type: Schema.Types.ObjectId, ref: "User" }, sentName: String, sentAt: Date,
    closedBy:  { type: Schema.Types.ObjectId, ref: "User" }, closedName: String, closedAt: Date
}, { timestamps: true });

// A stay can be in one started or sent payout only. This index, not a check in the code, is what stops paying twice.
payoutSchema.index({ "stays.booking": 1 }, { unique: true, partialFilterExpression: { status: { $in: LIVE } } });
payoutSchema.index({ host: 1, test: 1 }, { unique: true, partialFilterExpression: { status: "open" } });              // one started payout per host
payoutSchema.index({ reference: 1 }, { unique: true, partialFilterExpression: { status: "sent", test: false } });     // one transfer, one payout
payoutSchema.index({ host: 1, createdAt: -1 });
payoutSchema.index({ status: 1, updatedAt: -1 });

payoutSchema.statics.LIVE = LIVE;
module.exports = mongoose.models.Payout || mongoose.model("Payout", payoutSchema);
