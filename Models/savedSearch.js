const mongoose = require("mongoose");
const { Schema } = mongoose;

// User ki saved search: nayi matching listings aane par din mein ek baar email
const savedSearchSchema = new Schema({
    user: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    name: { type: String, required: true, maxlength: 140 },
    params: {
        q: { type: String, maxlength: 80, default: "" },
        category: { type: String, default: "" },
        min: { type: Number, default: null },
        max: { type: Number, default: null },
        guests: { type: Number, default: null },
        amenities: { type: [String], default: undefined },
        bbox: { s: Number, w: Number, n: Number, e: Number }
    },
    alerts: { type: Boolean, default: true },
    lastCheckedAt: { type: Date, default: Date.now },     // isse naye listings hi email mein jaati hain
    lastSentAt: { type: Date }
}, { timestamps: true });

savedSearchSchema.index({ alerts: 1, lastCheckedAt: 1 });

module.exports = mongoose.models.SavedSearch || mongoose.model("SavedSearch", savedSearchSchema);
