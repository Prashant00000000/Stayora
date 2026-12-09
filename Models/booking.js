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

    status: { type: String, enum: ["pending_payment", "confirmed", "cancelled", "expired"], default: "pending_payment", index: true },
    paymentStatus: { type: String, enum: ["unpaid", "paid", "failed", "refunded", "partially_refunded"], default: "unpaid" },
    holdExpiresAt: { type: Date },                                            // payment ke liye dates kab tak rukti hain
    payment: { type: Schema.Types.ObjectId, ref: "Payment" },

    checkedInAt: { type: Date },
    checkedInBy: { type: Schema.Types.ObjectId, ref: "User" },

    cancel: {
        at: Date,
        by: { type: Schema.Types.ObjectId, ref: "User" },
        byRole: { type: String, enum: ["guest", "host", "admin", "system"] },
        reason: { type: String, maxlength: 300 },
        refundPercent: Number,
        refundAmount: Number,
        refundStatus: { type: String, enum: ["none", "processed", "failed"], default: "none" }
    },

    // Booking ke waqt ki jankari (listing delete ho jaye tab bhi trips mein dikhe)
    guestName:  { type: String, maxlength: 80 },
    guestEmail: { type: String, maxlength: 254 },
    note:       { type: String, maxlength: 300 },
    snapshot: {
        title: String, location: String, country: String, image: String
    }
}, { timestamps: true });

bookingSchema.index({ guest: 1, createdAt: -1 });
bookingSchema.index({ host: 1, checkIn: 1 });
bookingSchema.index({ listing: 1, status: 1, checkIn: 1 });
bookingSchema.index({ status: 1, holdExpiresAt: 1 });

module.exports = mongoose.models.Booking || mongoose.model("Booking", bookingSchema);
