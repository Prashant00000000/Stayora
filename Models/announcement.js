// Admin ka ek saath sabke liye sandesh: har page ke upar ek patti (banner).
// Lakh users ko bhi ek hi database row se pahunchta hai: koi email ya per-user likhai nahi.
const mongoose = require("mongoose");
const { Schema } = mongoose;

const AUDIENCES = {
    all: "Everyone (also visitors who are not logged in)",
    users: "All logged-in users",
    guests: "Guests (people who have booked)",
    hosts: "Hosts (people who have a listing)"
};
const LEVELS = { info: "Information", warning: "Problem / outage", success: "Good news" };

const announcementSchema = new Schema({
    title: { type: String, required: true, trim: true, minlength: 3, maxlength: 100 },
    body: { type: String, trim: true, maxlength: 600, default: "" },
    audience: { type: String, enum: Object.keys(AUDIENCES), default: "all" },
    level: { type: String, enum: Object.keys(LEVELS), default: "info" },
    active: { type: Boolean, default: true },
    endsAt: { type: Date, required: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    createdAt: { type: Date, default: Date.now, immutable: true }
});
announcementSchema.index({ active: 1, endsAt: 1 });

module.exports = mongoose.models.Announcement || mongoose.model("Announcement", announcementSchema);
module.exports.AUDIENCES = AUDIENCES;
module.exports.LEVELS = LEVELS;
