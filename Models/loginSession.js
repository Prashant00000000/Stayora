// One row per logged-in browser. The session cookie points to it (req.session.lsid), so a user can see
// where they are logged in and end any of those sessions from their profile.
const mongoose = require("mongoose");

const loginSessionSchema = new mongoose.Schema({
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    method: { type: String, maxlength: 20 },          // password, google, github, passkey, 2fa, signup
    mfa: { type: Boolean, default: false },            // logged in with a second factor (or a passkey)
    device: { type: String, maxlength: 80 },           // "Chrome on Windows"
    ip: { type: String, maxlength: 64 },               // shortened (last part hidden)
    createdAt: { type: Date, default: Date.now },
    lastSeenAt: { type: Date, default: Date.now },
    revokedAt: { type: Date },
    // Removed from the database a while after it can no longer be used
    expiresAt: { type: Date, required: true }
});
loginSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("LoginSession", loginSessionSchema);
