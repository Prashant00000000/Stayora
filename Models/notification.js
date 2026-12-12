// In-app notification (the bell). One row per user per event: `key` names the event, so the same event
// (a webhook that arrives twice, a double click) never makes a second notification.
const mongoose = require("mongoose");
const { Schema } = mongoose;

const KINDS = ["booking", "refund", "support", "listing", "payment", "account", "system"];

const notificationSchema = new Schema({
    user: { type: Schema.Types.ObjectId, ref: "User", required: true },
    key: { type: String, required: true, maxlength: 120 },
    kind: { type: String, enum: KINDS, default: "booking" },
    title: { type: String, required: true, maxlength: 120 },
    body: { type: String, maxlength: 300 },
    link: { type: String, maxlength: 200 },
    readAt: { type: Date, default: null },
    createdAt: { type: Date, default: Date.now }
});

notificationSchema.index({ user: 1, key: 1 }, { unique: true });
notificationSchema.index({ user: 1, readAt: 1, createdAt: -1 });
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 180 * 86400 });   // old ones go after 6 months

module.exports = mongoose.models.Notification || mongoose.model("Notification", notificationSchema);
module.exports.KINDS = KINDS;
