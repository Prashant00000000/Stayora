const mongoose = require("mongoose");
const { Schema } = mongoose;
const { CATEGORY_KEYS, AMENITY_KEYS } = require("../utils/constants.js");

const listingSchema = new Schema({
    title:       { type: String, required: [true, "Title is required"], trim: true, minlength: 3, maxlength: 100 },
    description: { type: String, required: [true, "Description is required"], trim: true, minlength: 10, maxlength: 2000 },
    // Purani listings mein image string ya {url, filename} ho sakti hai, isliye Mixed (Joi naye data ko check karta hai)
    image:       { type: Schema.Types.Mixed },
    // Upload ki hui photos (/uploads/xxxx.jpg), max 5
    images:      { type: [String], default: [], validate: [v => v.length <= 5, "A listing can have at most 5 photos"] },
    price:       { type: Number, required: [true, "Price is required"], min: 0, max: 1000000 },
    // Host ke pricing options: Fri/Sat raat ka alag daam, 7+ raat par % discount, kam se kam raatein
    weekendPrice:   { type: Number, min: 1, max: 1000000 },
    weeklyDiscount: { type: Number, min: 0, max: 50, default: 0 },
    minNights:      { type: Number, min: 1, max: 30, default: 1 },
    location:    { type: String, required: true, trim: true, maxlength: 100 },
    country:     { type: String, required: true, trim: true, maxlength: 60 },

    category:    { type: String, enum: { values: CATEGORY_KEYS, message: "Invalid category" }, index: true },
    amenities:   { type: [{ type: String, enum: AMENITY_KEYS }], default: [] },
    guests:      { type: Number, default: 2, min: 1, max: 20 },
    bedrooms:    { type: Number, default: 1, min: 0, max: 20 },
    beds:        { type: Number, default: 1, min: 0, max: 40 },
    bathrooms:   { type: Number, default: 1, min: 0, max: 20 },

    // Map ke liye (OpenStreetMap se apne aap nikalta hai)
    lat:         { type: Number, min: -90, max: 90 },
    lng:         { type: Number, min: -180, max: 180 },

    reviews:     [{ type: Schema.Types.ObjectId, ref: "Review" }],
    owner:       { type: Schema.Types.ObjectId, ref: "User", index: true },
    // Owner admin ne suspend kiya: listing search/home mein nahi dikhti aur book nahi hoti.
    // Admin suspend/unsuspend karne par set hota hai (aur app start hone par sync).
    ownerSuspended: { type: Boolean, default: false },
    // Admin ne report ke baad chhupaya: search mein nahi dikhti, book nahi hoti (owner ko dikhti hai)
    hidden:       { type: Boolean, default: false },
    hiddenReason: { type: String, maxlength: 300 }
}, { timestamps: true });

// Search / sort ke liye
listingSchema.index({ price: 1 });
listingSchema.index({ createdAt: -1 });
listingSchema.index({ category: 1, price: 1 });

module.exports = mongoose.models.Listing || mongoose.model("Listing", listingSchema);
