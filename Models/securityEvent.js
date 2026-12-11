// Security log: logins, failed logins, password and 2-step changes, passkeys, admin actions.
// Never holds passwords, codes, tokens or session ids.
// Kept 180 days. Failures with no account (e.g. an unknown passkey) are kept 30 days.
// The same failure from the same IP within 10 minutes is one row with a count, so floods can't fill the database.
const mongoose = require("mongoose");

const securityEventSchema = new mongoose.Schema({
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", index: true },
    type: { type: String, required: true, maxlength: 40, index: true },
    ok: { type: Boolean, default: true },
    ip: { type: String, maxlength: 64 },
    device: { type: String, maxlength: 80 },
    meta: { type: mongoose.Schema.Types.Mixed },
    count: { type: Number, default: 1 },              // how many times (merged repeats)
    at: { type: Date, default: Date.now },             // first time
    lastAt: { type: Date, default: Date.now },         // latest time
    expiresAt: { type: Date }                          // set only for the short-lived rows
});
securityEventSchema.index({ user: 1, lastAt: -1 });
securityEventSchema.index({ type: 1, ip: 1, lastAt: -1 });          // finding a repeat to merge
securityEventSchema.index({ lastAt: -1 });
securityEventSchema.index({ at: 1 }, { expireAfterSeconds: 180 * 24 * 3600 });
securityEventSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("SecurityEvent", securityEventSchema);
