const mongoose = require("mongoose");
const { Schema } = mongoose;

// User ne kisi listing ya review ko report kiya. Admin dekh kar faisla karta hai.
const REASONS = {
    spam: "Spam or advertising",
    fake: "Fake or misleading",
    offensive: "Rude, hateful or offensive",
    scam: "Scam or asks to pay outside Stayora",
    wrong_info: "Wrong details or photos",
    other: "Something else"
};

const reportSchema = new Schema({
    kind:     { type: String, enum: ["listing", "review"], required: true },
    target:   { type: Schema.Types.ObjectId, required: true },              // listing ya review ka id
    listing:  { type: Schema.Types.ObjectId, ref: "Listing" },              // link ke liye (review ki listing)
    targetOwner: { type: Schema.Types.ObjectId, ref: "User" },              // jiski cheez report hui
    reporter: { type: Schema.Types.ObjectId, ref: "User", required: true },
    reason:   { type: String, enum: Object.keys(REASONS), required: true },
    details:  { type: String, maxlength: 500, default: "" },
    excerpt:  { type: String, maxlength: 200, default: "" },               // report ke waqt ka title / review text
    status:   { type: String, enum: ["open", "dismissed", "removed", "hidden", "warned"], default: "open", index: true },
    resolvedBy: { type: Schema.Types.ObjectId, ref: "User" },
    resolvedAt: { type: Date }
}, { timestamps: true });

// Ek user ek cheez ko ek hi baar report kar sakta hai
reportSchema.index({ kind: 1, target: 1, reporter: 1 }, { unique: true });
reportSchema.index({ status: 1, createdAt: -1 });

const Report = mongoose.models.Report || mongoose.model("Report", reportSchema);
Report.REASONS = REASONS;
module.exports = Report;
