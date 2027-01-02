// One browser that gets notifications (services/push.js). The address the browser gave us is stored encrypted.
// `session` is the login it belongs to: when that login ends, nothing more is sent to this browser. `browser` is the
// hash of its device cookie: after a new login in the same browser the notifications go on by themselves.
const mongoose = require("mongoose");
const { Schema } = mongoose;

const pushDeviceSchema = new Schema({
    user: { type: Schema.Types.ObjectId, ref: "User", required: true },
    session: { type: Schema.Types.ObjectId, ref: "LoginSession" },
    browser: { type: String, maxlength: 64 },
    hash: { type: String, required: true, unique: true },           // SHA-256 of the address: one row per browser
    data: { type: String, required: true },                         // encrypted { endpoint, p256dh, auth }
    device: { type: String, maxlength: 80 },                        // "Chrome on Windows"
    fails: { type: Number, default: 0 },
    usedAt: { type: Date, default: Date.now }
}, { timestamps: true });

pushDeviceSchema.index({ user: 1, _id: -1 });
pushDeviceSchema.index({ usedAt: 1 }, { expireAfterSeconds: 180 * 86400 });

module.exports = mongoose.models.PushDevice || mongoose.model("PushDevice", pushDeviceSchema);
