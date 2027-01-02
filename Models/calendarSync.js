const mongoose = require("mongoose");
const { Schema } = mongoose;

// Calendars of one listing on other sites (Airbnb, Booking.com, Google Calendar ...). services/calendarSync.js does the work.
// Only dates are kept: never a guest's name or anything else that stands in the other calendar.
const calendarSyncSchema = new Schema({
    _id:    { type: Schema.Types.ObjectId, ref: "Listing" },       // the listing's own id
    v:      { type: Number, default: 0 },                          // goes up when the host wants a new link for Stayora's own calendar
    readAt: Date,                                                  // when another site last read that link
    rev:    { type: Number, default: 0 },                          // goes up with every change of the links, see apply()
    links: [{
        name:   { type: String, required: true },                  // "Airbnb"
        enc:    { type: String, required: true, select: false },   // the address. Whoever has it can read the calendar, so it is encrypted
        hash:   { type: String, required: true, select: false },   // to notice the same address twice
        nights: [String],                                          // taken nights, "2027-03-10"
        okAt:   Date, dueAt: Date,                                 // last time it could be read, and when to read it again
        fails:  { type: Number, default: 0 },
        repeats: Boolean                                           // has repeating events, which are not copied
    }]
}, { timestamps: true });
calendarSyncSchema.index({ "links.dueAt": 1 });

module.exports = mongoose.models.CalendarSync || mongoose.model("CalendarSync", calendarSyncSchema);
