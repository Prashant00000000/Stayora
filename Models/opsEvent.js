// Operations log: server errors, payment / webhook / refund / booking problems, reconciliation actions and alerts.
// Admins read it at Admin > Operations. It never holds passwords, card data, OTPs, tokens or session ids:
// everything written here goes through utils/monitor.js, which removes them first.
// Kept 90 days.
const mongoose = require("mongoose");

const LEVELS = ["info", "warning", "error", "critical"];
const AREAS = ["http", "payment", "webhook", "refund", "booking", "db", "reconcile", "security", "browser", "job", "csp", "other"];

const opsEventSchema = new mongoose.Schema({
    level: { type: String, enum: LEVELS, default: "error", index: true },
    area: { type: String, enum: AREAS, default: "other", index: true },
    message: { type: String, maxlength: 300 },
    requestId: { type: String, maxlength: 64 },
    meta: { type: mongoose.Schema.Types.Mixed },
    at: { type: Date, default: Date.now }
});
opsEventSchema.index({ at: -1 });
opsEventSchema.index({ at: 1 }, { expireAfterSeconds: 90 * 24 * 3600 });

opsEventSchema.statics.LEVELS = LEVELS;
opsEventSchema.statics.AREAS = AREAS;

module.exports = mongoose.models.OpsEvent || mongoose.model("OpsEvent", opsEventSchema);
