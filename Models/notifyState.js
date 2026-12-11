// Admin alerts ki ginti (10 minute ki khidki). Serverless par memory bharosemand nahi, isliye database mein.
const mongoose = require("mongoose");
const { Schema } = mongoose;

const notifyStateSchema = new Schema({
    _id: { type: String },              // jaise "callback"
    windowStart: { type: Date, required: true },
    count: { type: Number, default: 0 }
}, { versionKey: false });

module.exports = mongoose.models.NotifyState || mongoose.model("NotifyState", notifyStateSchema);
