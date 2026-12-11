// Security log: logins, failed logins, password and 2-step changes, passkeys, admin actions.
// Never holds passwords, codes, tokens or session ids. Kept for 180 days.
const mongoose = require("mongoose");

const securityEventSchema = new mongoose.Schema({
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", index: true },
    type: { type: String, required: true, maxlength: 40, index: true },
    ok: { type: Boolean, default: true },
    ip: { type: String, maxlength: 64 },
    device: { type: String, maxlength: 80 },
    meta: { type: mongoose.Schema.Types.Mixed },
    at: { type: Date, default: Date.now }
});
securityEventSchema.index({ user: 1, at: -1 });
securityEventSchema.index({ at: 1 }, { expireAfterSeconds: 180 * 24 * 3600 });

module.exports = mongoose.model("SecurityEvent", securityEventSchema);
