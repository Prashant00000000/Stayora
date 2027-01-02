const mongoose = require("mongoose");
const { Schema } = mongoose;
const { CATEGORY_KEYS, AMENITY_KEYS, HOUSE_RULE_KEYS, PHOTO_CATEGORY_KEYS, MAX_PHOTOS } = require("../utils/constants.js");
const { okUrl, normalizeImages } = require("../utils/photos.js");

// Ek photo: link, kis cheez ki hai (bedroom, pool...), aur zarurat ho to kisne li / kahan se (credit)
const photoSchema = new Schema({
    url:       { type: String, required: true, maxlength: 500, validate: [okUrl, "Invalid photo link"] },
    category:  { type: String, enum: PHOTO_CATEGORY_KEYS, default: "other" },
    credit:    { type: String, trim: true, maxlength: 120 },
    creditUrl: { type: String, maxlength: 500, validate: [v => !v || /^https?:\/\//i.test(v), "Invalid credit link"] }
}, { _id: false });

const listingSchema = new Schema({
    title:       { type: String, required: [true, "Title is required"], trim: true, minlength: 3, maxlength: 100 },
    description: { type: String, required: [true, "Description is required"], trim: true, minlength: 10, maxlength: 2000 },
    // Purani listings mein image string ya {url, filename} ho sakti hai, isliye Mixed (Joi naye data ko check karta hai)
    image:       { type: Schema.Types.Mixed },
    // Saari photos (pehli = cover). Uploads (/uploads/... ya Cloudinary) aur bahar ke links dono.
    // `image` sirf purane code / data ke liye cover ki copy rakhta hai.
    images:      { type: [photoSchema], default: [], validate: [v => v.length <= MAX_PHOTOS, `A listing can have at most ${MAX_PHOTOS} photos`] },
    price:       { type: Number, required: [true, "Price is required"], min: 0, max: 1000000 },
    // Host ke pricing options: Fri/Sat raat ka alag daam, 7+ raat par % discount, kam se kam raatein
    weekendPrice:   { type: Number, min: 1, max: 1000000 },
    weeklyDiscount: { type: Number, min: 0, max: 50, default: 0 },
    minNights:      { type: Number, min: 1, max: 30, default: 1 },
    location:    { type: String, required: true, trim: true, maxlength: 100 },
    country:     { type: String, required: true, trim: true, maxlength: 60 },

    category:    { type: String, enum: { values: CATEGORY_KEYS, message: "Invalid category" }, index: true },
    amenities:   { type: [{ type: String, enum: AMENITY_KEYS }], default: [] },
    // Everyone can read these before booking. The exact address and door code are not here: Models/stayGuide.js
    houseRules:  { type: [{ type: String, enum: HOUSE_RULE_KEYS }], default: [] },
    rulesNote:   { type: String, trim: true, maxlength: 500 },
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
    hiddenReason: { type: String, maxlength: 300 },
    // A new listing from a host waits for an admin: "pending" until approved, "rejected" if turned down.
    // Listings from before this field (no value) count as approved.
    approval:     { type: String, enum: ["pending", "approved", "rejected"] },
    // A sample listing (not a real property). When real payments are on (Razorpay live), it can't be booked.
    // Marked on start-up for the seed listings (their photos come from Unsplash); an admin can change it.
    demo:         { type: Boolean },
    rejectReason: { type: String, maxlength: 300 },
    reviewedAt:   Date
}, { timestamps: true });

// Waiting for or turned down by an admin: not in search, can't be booked, only the owner and admins can open it
listingSchema.statics.notApproved = (l) => !!l && (l.approval === "pending" || l.approval === "rejected");

// Purani listings mein images ["url", ...] the: padhte waqt object bana do, warna Mongoose unhe chupchap chhod deta
// aur agle save par wo photos mit jaatin. (app start par ek baar DB mein bhi badal diya jaata hai.)
listingSchema.pre("init", function (raw) {
    if (raw && Array.isArray(raw.images)) raw.images = normalizeImages(raw.images);
});

// Search / sort ke liye
listingSchema.index({ price: 1 });
listingSchema.index({ createdAt: -1 });
listingSchema.index({ approval: 1, createdAt: 1 });
listingSchema.index({ category: 1, price: 1 });

module.exports = mongoose.models.Listing || mongoose.model("Listing", listingSchema);
