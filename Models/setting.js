// Small key/value settings that admins change from the site (e.g. support response targets).
const mongoose = require("mongoose");
const { Schema } = mongoose;

const settingSchema = new Schema({
    key: { type: String, required: true, unique: true, maxlength: 60 },
    value: { type: Schema.Types.Mixed },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
    updatedAt: { type: Date, default: Date.now }
});

module.exports = mongoose.models.Setting || mongoose.model("Setting", settingSchema);
