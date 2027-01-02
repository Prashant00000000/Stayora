const mongoose = require("mongoose");
const { Schema } = mongoose;

const userSchema = new Schema({
    // Login name (always lowercase). Old accounts got it from passport-local-mongoose, same rules.
    username: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 30 },

    // ----- Password (utils/password.js): Argon2id + pepper. Never stored as plain text. -----
    passwordHash: { type: String, select: false },
    hash: { type: String, select: false },                    // old PBKDF2 hash (passport-local-mongoose), removed at next login
    salt: { type: String, select: false },
    passwordSet: { type: Boolean },                           // false = Google/GitHub account with no password yet (old accounts: unset = has one)
    failedLogins: { type: Number, default: 0, select: false },
    lockUntil: { type: Date, select: false },                 // wrong passwords: locked until this time (grows each time)
    // Account recovery codes (if email is lost): only SHA-256 hashes, each works once
    recoveryCodes: { type: [String], select: false, default: undefined },
    recoveryCodesAt: { type: Date },
    // Browsers this account has logged in from (hash of a random device cookie). A login from a new one sends an email.
    knownDevices: { type: [String], select: false, default: undefined },

    // ----- Sign in with Google / GitHub (only the provider's account id is kept) -----
    googleId: { type: String, unique: true, sparse: true },
    githubId: { type: String, unique: true, sparse: true },

    email: {
        type: String,
        required: [true, "Email is required"],
        unique: true,
        lowercase: true,
        trim: true,
        maxlength: [254, "Email is too long"]
    },
    // Dikhane wala poora naam (optional, username alag rehta hai)
    name: { type: String, trim: true, maxlength: 60, default: "" },
    // Profile photo (utils/storage.js): shown on the profile, in the header, on reviews and on the user's listings
    avatar: { type: String, maxlength: 500 },
    createdAt: {
        type: Date,
        default: Date.now,
        immutable: true
    },
    // Saved listings (wishlist), max 200
    wishlist: {
        type: [{ type: mongoose.Schema.Types.ObjectId, ref: "Listing" }],
        default: [],
        validate: [v => v.length <= 200, "Wishlist is full (max 200)"]
    },

    // ----- Authorization -----
    role: { type: String, enum: ["user", "admin"], default: "user", index: true },
    // Which admin pages and actions (utils/roles.js). Empty on an admin = "super" (admins from before roles existed).
    adminRole: { type: String, enum: ["super", "finance", "support", "operations"] },
    disabled: { type: Boolean, default: false },          // admin ne suspend kiya

    // ----- Email verification (token ka sirf SHA-256 hash save hota hai) -----
    emailVerified: { type: Boolean, default: false },
    emailVerifyHash: { type: String, select: false },
    emailVerifyExpires: { type: Date, select: false },
    emailVerifySentAt: { type: Date, select: false },

    // ----- Password reset -----
    resetHash: { type: String, select: false },
    resetExpires: { type: Date, select: false },
    passwordChangedAt: { type: Date },

    // ----- Phone + OTP (number AES-256-GCM se encrypted) -----
    phoneEnc: { type: String, select: false },
    phoneLast4: { type: String, default: "" },
    phoneVerified: { type: Boolean, default: false },
    phonePendingEnc: { type: String, select: false },
    phoneOtpHash: { type: String, select: false },
    phoneOtpExpires: { type: Date, select: false },
    phoneOtpAttempts: { type: Number, default: 0, select: false },
    phoneOtpSentAt: { type: Date, select: false },

    lastLoginAt: { type: Date },

    // ----- Admin ki warnings (user ko agle page par dikhti hai) -----
    warnings: {
        type: [{ reason: { type: String, maxlength: 300 }, at: { type: Date, default: Date.now }, by: { type: Schema.Types.ObjectId, ref: "User" } }],
        default: []
    },
    warningSeenAt: { type: Date },

    // ----- 2-step verification (authenticator app, TOTP). Secret AES se encrypted. -----
    totpEnabled: { type: Boolean, default: false },
    totpSecretEnc: { type: String, select: false },
    totpPendingEnc: { type: String, select: false },          // setup ke beech (code se confirm hone tak)
    totpLastStep: { type: Number, select: false },            // ek hi code do baar na chale
    totpBackup: { type: [String], select: false, default: undefined },   // backup codes ke SHA-256 hash

    // ----- Host payouts (services/payouts.js): where this host's money goes -----
    payout: {
        method: { type: String, enum: ["upi", "bank"] },
        name:   { type: String, maxlength: 80 },               // the account holder
        hint:   { type: String, maxlength: 120 },              // what pages show: "••••6789" or "ra•••@okaxis"
        enc:    { type: String, select: false },               // the full details, AES-256-GCM
        at:     { type: Date }                                 // last changed: real money waits a day after that
    },

    // ----- Emails -----
    priceAlerts: { type: Boolean, default: true }             // wishlist ki listing sasti ho to email
});


module.exports = mongoose.models.User || mongoose.model("User", userSchema);
