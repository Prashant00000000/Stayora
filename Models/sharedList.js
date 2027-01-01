// A wishlist that friends fill together. People get in with the invite link only; the owner can change that link.
const mongoose = require("mongoose");
const { Schema } = mongoose;

const MAX = { LISTS: 10, MEMBERS: 10, STAYS: 50 };

const sharedListSchema = new Schema({
    name: { type: String, required: true, trim: true, maxlength: 60 },
    owner: { type: Schema.Types.ObjectId, ref: "User", required: true },
    members: { type: [{ type: Schema.Types.ObjectId, ref: "User" }], default: [], validate: v => v.length <= MAX.MEMBERS },     // the owner is in here too
    stays: {
        type: [{ _id: false, listing: { type: Schema.Types.ObjectId, ref: "Listing", required: true }, by: { type: Schema.Types.ObjectId, ref: "User" }, votes: { type: [{ type: Schema.Types.ObjectId, ref: "User" }], default: [] } }],
        default: [], validate: v => v.length <= MAX.STAYS
    },
    token: { type: String, required: true, unique: true }
}, { timestamps: true });

sharedListSchema.index({ members: 1, updatedAt: -1 });
sharedListSchema.index({ "stays.listing": 1 });

module.exports = mongoose.models.SharedList || mongoose.model("SharedList", sharedListSchema);
module.exports.MAX = MAX;
