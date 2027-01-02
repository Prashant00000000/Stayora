const mongoose = require("mongoose");
const { Schema } = mongoose;

// What a guest needs to arrive at a place: the exact address, how to get in, the door code, the WiFi.
// It is kept apart from the listing, so no listing page, search, map or JSON can ever give it away by accident.
// Everything the host wrote is encrypted (enc). Only services/stayGuide.js reads it, and that file decides who sees what, and when.
const stayGuideSchema = new Schema({
    _id:      { type: Schema.Types.ObjectId, ref: "Listing" },          // the listing's own id, so a listing can only have one
    enc:      { type: String, required: true, maxlength: 20000, select: false },
    mailedAt: { place: Date, entry: Date }                              // the last email to guests about a change (at most one every ten minutes)
}, { timestamps: true });

module.exports = mongoose.models.StayGuide || mongoose.model("StayGuide", stayGuideSchema);
