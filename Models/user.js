const mongoose = require("mongoose");
const { Schema } = mongoose;
const plm = require("passport-local-mongoose");
const passportLocalMongoose = plm.default || plm;

const userSchema = new Schema({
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

    lastLoginAt: { type: Date }
});

// username, password hash aur salt ye plugin khud handle karta hai (pbkdf2, salted).
// limitAttempts: galat password bar bar daalne par login dheema hota hai aur 15 galtiyon ke baad account lock
// (password reset karne se unlock ho jata hai).
userSchema.plugin(passportLocalMongoose, {
    usernameLowerCase: true,
    limitAttempts: true,
    maxAttempts: 15,
    errorMessages: {
        UserExistsError: "That username is already taken"
    }
});

module.exports = mongoose.models.User || mongoose.model("User", userSchema);
