const mongoose = require("mongoose");
const { Schema } = mongoose;
const { MAX_REVIEW_PHOTOS } = require("../utils/constants.js");
const { okUrl } = require("../utils/photos.js");

// Database level validation (aakhri safety net)
const reviewSchema = new Schema({
    rating: {
        type: Number,
        required: [true, "Rating is required"],
        min: [1, "Rating must be at least 1"],
        max: [5, "Rating can be at most 5"],
        validate: {
            validator: Number.isInteger,
            message: "Rating must be a whole number"
        }
    },
    comment: {
        type: String,
        required: [true, "Review text is required"],
        trim: true,
        minlength: [10, "Review must be at least 10 characters"],
        maxlength: [500, "Review can be at most 500 characters"]
    },
    // Review likhne wale ka username (snapshot, taaki har baar populate na karna pade)
    name: {
        type: String,
        trim: true,
        maxlength: [40, "Name can be at most 40 characters"],
        default: "Guest"
    },
    // Kisne likha (login ke baad). Purane reviews mein ye nahi hoga.
    author: {
        type: Schema.Types.ObjectId,
        ref: "User"
    },
    // Kis listing ka review hai
    listing: {
        type: Schema.Types.ObjectId,
        ref: "Listing"
    },
    // Photos of the stay, added by the guest (links from utils/storage.js)
    photos: {
        type: [String],
        default: undefined,
        validate: {
            validator: (a) => a.length <= MAX_REVIEW_PHOTOS && a.every(okUrl),
            message: `A review can have at most ${MAX_REVIEW_PHOTOS} photos`
        }
    },
    // The host's public answer (routes/reviewReply.js)
    reply: {
        type: new Schema({
            text: { type: String, trim: true, required: true, maxlength: [500, "Reply can be at most 500 characters"] },
            at: { type: Date, default: Date.now },
            editedAt: { type: Date }
        }, { _id: false }),
        default: undefined
    },
    createdAt: {
        type: Date,
        default: Date.now,
        immutable: true
    }
});

// Ek user ek listing par sirf ek review de sakta hai (DB level guarantee).
// partialFilter: purane (author-less) reviews isse affect nahi hote.
reviewSchema.index(
    { listing: 1, author: 1 },
    { unique: true, partialFilterExpression: { author: { $exists: true } } }
);

module.exports = mongoose.model("Review", reviewSchema);