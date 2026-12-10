const mongoose = require("mongoose");
const { Schema } = mongoose;

// Discount coupon (admin banata hai). Chhoot platform deti hai: host ki kamai nahi ghat'ti.
const couponSchema = new Schema({
    code:        { type: String, required: true, unique: true, uppercase: true, trim: true, match: /^[A-Z0-9]{3,20}$/ },
    kind:        { type: String, enum: ["percent", "flat"], required: true },
    value:       { type: Number, required: true, min: 1 },          // percent: 1-90, flat: rupees
    maxDiscount: { type: Number, min: 0, default: 0 },              // percent wale par sabse zyada chhoot (0 = koi limit nahi)
    minAmount:   { type: Number, min: 0, default: 0 },              // kam se kam room charges
    maxUses:     { type: Number, min: 0, default: 0 },              // kul kitni baar (0 = unlimited)
    usedCount:   { type: Number, min: 0, default: 0 },
    validUntil:  { type: Date },
    active:      { type: Boolean, default: true },
    note:        { type: String, maxlength: 120, default: "" },
    createdBy:   { type: Schema.Types.ObjectId, ref: "User" }
}, { timestamps: true });

module.exports = mongoose.models.Coupon || mongoose.model("Coupon", couponSchema);
