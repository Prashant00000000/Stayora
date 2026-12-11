// A passkey (WebAuthn credential) saved on a user's phone, laptop or security key.
// Only the PUBLIC key is stored here. The private key never leaves the user's device, so a database leak
// can't be used to log in, and a fake site can't trick the device into signing for it (phishing-resistant).
const mongoose = require("mongoose");
const { Schema } = mongoose;

const passkeySchema = new Schema({
    user: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    credId: { type: String, required: true, unique: true },         // base64url credential id
    publicKey: { type: Buffer, required: true },                    // COSE public key
    counter: { type: Number, default: 0 },                          // signature counter (cloned-key check)
    transports: { type: [String], default: [] },
    name: { type: String, trim: true, maxlength: 40, default: "Passkey" },
    deviceType: { type: String, default: "" },                      // "singleDevice" | "multiDevice" (synced)
    backedUp: { type: Boolean, default: false },
    createdAt: { type: Date, default: Date.now, immutable: true },
    lastUsedAt: { type: Date }
});

module.exports = mongoose.models.Passkey || mongoose.model("Passkey", passkeySchema);
