// A guest asks the host something before booking: one conversation per guest and stay. Its messages are in Models/message.js.
const mongoose = require("mongoose");
const { Schema } = mongoose;

const questionSchema = new Schema({
    listing:  { type: Schema.Types.ObjectId, ref: "Listing", required: true },
    guest:    { type: Schema.Types.ObjectId, ref: "User", required: true },
    host:     { type: Schema.Types.ObjectId, ref: "User", required: true },
    title:    { type: String, required: true, maxlength: 100 },   // kept, so the inbox still makes sense when the stay is gone
    image:    { type: String, maxlength: 500 },
    checkIn:  { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },      // the dates the guest asks about (optional)
    checkOut: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
    guests:   { type: Number, min: 1, max: 20 },
    closedAt: { type: Date, default: null }                       // the host ended the conversation
}, { timestamps: true });

questionSchema.index({ listing: 1, guest: 1 }, { unique: true });
questionSchema.index({ guest: 1, createdAt: -1 });
questionSchema.index({ host: 1 });

module.exports = mongoose.models.Question || mongoose.model("Question", questionSchema);
