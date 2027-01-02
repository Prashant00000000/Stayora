const mongoose = require("mongoose");
const { Schema } = mongoose;

// DOUBLE BOOKING SE BACHAV (concurrency): har booking ki har raat ka ek alag document.
// {listing, night} par UNIQUE index hai, isliye MongoDB khud guarantee karta hai ki ek raat do logon ko nahi mil sakti,
// chahe 1000 log ek saath "Reserve" dabayein. Pehla insert jeetega, baaki ko duplicate-key error milega.
//
// expireAt: payment ke intezaar mein dates 15 minute "hold" hoti hain. TTL index us waqt ke baad document
// khud hata deta hai (agar payment nahi hui). Payment hone par expireAt hata diya jata hai (hamesha ke liye lock).
//
// blocked: host ne khud ye raat band ki hai (maintenance / personal use).
const bookingNightSchema = new Schema({
    listing: { type: Schema.Types.ObjectId, ref: "Listing", required: true },
    night:   { type: Date, required: true },
    booking: { type: Schema.Types.ObjectId, ref: "Booking" },
    blocked: { type: Boolean, default: false },
    source:  { type: Schema.Types.ObjectId },       // blocked because a calendar of another site says so (services/calendarSync.js)
    expireAt: { type: Date }
});

bookingNightSchema.index({ listing: 1, night: 1 }, { unique: true });
bookingNightSchema.index({ booking: 1 });
bookingNightSchema.index({ night: 1, listing: 1 });     // search with dates: which stays are taken on these nights?
bookingNightSchema.index({ expireAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.models.BookingNight || mongoose.model("BookingNight", bookingNightSchema);
