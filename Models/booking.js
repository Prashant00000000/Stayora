const mongoose = require("mongoose");
const { Schema } = mongoose;

// Ek booking. Paisa "snapshot" hai: listing ka price baad mein badle to purani booking ka price nahi badlega.
const bookingSchema = new Schema({
    code:    { type: String, required: true, unique: true },                 // STY-XXXXXX
    listing: { type: Schema.Types.ObjectId, ref: "Listing", required: true, index: true },
    guest:   { type: Schema.Types.ObjectId, ref: "User", required: true },
    host:    { type: Schema.Types.ObjectId, ref: "User", index: true },

    checkIn:  { type: Date, required: true },                                 // UTC midnight
    checkOut: { type: Date, required: true },
    nights:   { type: Number, required: true, min: 1, max: 30 },
    guests:   { type: Number, required: true, min: 1, max: 20 },

    pricePerNight: { type: Number, required: true, min: 0 },
    subtotal:      { type: Number, required: true, min: 0 },                  // host ki kamai
    serviceFee:    { type: Number, required: true, min: 0 },
    taxRate:       { type: Number, required: true, min: 0 },
    tax:           { type: Number, required: true, min: 0 },
    total:         { type: Number, required: true, min: 0 },
    currency:      { type: String, default: "INR" },
    // Price ki poori jaankari (weekend raatein, lambe stay ki chhoot, coupon). Purani bookings mein ye nahi hote.
    weekdayNights:      { type: Number, min: 0 },
    weekendNights:      { type: Number, min: 0, default: 0 },
    weekendPrice:       { type: Number, min: 0, default: 0 },
    baseAmount:         { type: Number, min: 0 },
    lengthDiscountRate: { type: Number, min: 0, default: 0 },
    lengthDiscount:     { type: Number, min: 0, default: 0 },
    couponCode:         { type: String, maxlength: 20 },
    couponDiscount:     { type: Number, min: 0, default: 0 },
    couponReleased:     { type: Boolean },                        // booking khatam hui to coupon ka use wapas mila
    invoiceNo:          { type: String },                         // tax invoice number (pehli baar invoice banne par)

    // Reminder emails (har ek sirf ek baar)
    remindedAt:       { type: Date },                             // check-in se pehle
    reviewRemindedAt: { type: Date },                             // checkout ke baad

    status: { type: String, enum: ["pending_payment", "confirmed", "cancelled", "expired"], default: "pending_payment", index: true },
    paymentStatus: { type: String, enum: ["unpaid", "paid", "failed", "refunded", "partially_refunded"], default: "unpaid" },
    demo: { type: Boolean },                                                  // booked on a sample (demo) listing: always a test payment, never real money
    holdExpiresAt: { type: Date },                                            // payment ke liye dates kab tak rukti hain
    payment: { type: Schema.Types.ObjectId, ref: "Payment" },
    extraPayments: { type: [{ type: Schema.Types.ObjectId, ref: "Payment" }], default: undefined },   // paid later, for dates that cost more

    // Every time the guest moved the booking to other dates (services/dateChange.js). diff: what the new dates cost more (or less, below 0).
    // total is always what the guest has paid in the end: all payments minus what went back.
    dateChanges: { type: [{ _id: false, at: Date, fromCheckIn: Date, fromCheckOut: Date, toCheckIn: Date, toCheckOut: Date, diff: Number, move: { type: Schema.Types.ObjectId, ref: "DateMove" } }], default: undefined },

    checkedInAt: { type: Date },
    checkedInBy: { type: Schema.Types.ObjectId, ref: "User" },

    cancel: {
        at: Date,
        by: { type: Schema.Types.ObjectId, ref: "User" },
        byRole: { type: String, enum: ["guest", "host", "admin", "system"] },
        reason: { type: String, maxlength: 300 },
        refundPercent: Number,
        refundAmount: Number,
        // Paid extra for new dates: these parts of refundAmount go back on extraPayments (Models/refundPart.js). The fields below are about the first payment
        others: { type: [{ _id: false, payment: { type: Schema.Types.ObjectId, ref: "Payment" }, amount: Number }], default: undefined },
        // none = no refund due. The rest follow the payment gateway: "initiated" only after the gateway accepted the
        // refund, "processed" only when the gateway says so. Never set from what the browser sends.
        refundStatus: { type: String, enum: ["none", "not_eligible", "requested", "pending", "initiated", "processing", "processed", "credited", "failed", "attention"], default: "none" },
        refundId: { type: String, maxlength: 80 },          // gateway's refund id (rfnd_...)
        refundTest: Boolean,                                // sandbox/test mode: no real money moved
        refundArn: { type: String, maxlength: 60 },          // bank reference from the gateway, when it gives one
        refundError: { type: String, maxlength: 200 },
        refundRequestedAt: Date,
        refundInitiatedAt: Date,
        refundProcessedAt: Date,
        refundUpdatedAt: Date,
        refundCheckedAt: Date
    },

    // Booking ke waqt ki jankari (listing delete ho jaye tab bhi trips mein dikhe)
    guestName:  { type: String, maxlength: 80 },
    guestEmail: { type: String, maxlength: 254 },
    note:       { type: String, maxlength: 300 },
    snapshot: {
        title: String, location: String, country: String, image: String,
        rules: { type: [String], default: undefined }, rulesNote: String      // the house rules the guest agreed to
    }
}, { timestamps: true });

bookingSchema.index({ guest: 1, createdAt: -1 });
bookingSchema.index({ "cancel.refundId": 1 }, { sparse: true });            // refund webhooks
bookingSchema.index({ "cancel.refundStatus": 1, "cancel.refundInitiatedAt": 1 });   // late-refund sweep
bookingSchema.index({ host: 1, checkIn: 1 });
bookingSchema.index({ listing: 1, status: 1, checkIn: 1 });
bookingSchema.index({ status: 1, holdExpiresAt: 1 });
bookingSchema.index({ status: 1, checkIn: 1 });    // check-in reminders
bookingSchema.index({ status: 1, checkOut: 1 });   // review reminders

module.exports = mongoose.models.Booking || mongoose.model("Booking", bookingSchema);
