// Listing validation (Joi). Project root mein rakho.
const Joi = require("joi");
const { CATEGORY_KEYS, AMENITY_KEYS, HOUSE_RULE_KEYS, PHOTO_CATEGORY_KEYS, MAX_PHOTOS } = require("./utils/constants.js");

module.exports.listingSchema = Joi.object({
    listing: Joi.object({
        title:       Joi.string().trim().min(3).max(100).required(),
        description: Joi.string().trim().min(10).max(2000).required(),
        // Photo URL optional (ya neeche se file upload karo)
        image:       Joi.string().trim().uri({ scheme: ["http", "https"] }).max(500).allow("", null),
        // ₹0 wali listing "₹0 / night" dikhati par book nahi ho sakti, isliye kam se kam ₹1
        price:       Joi.number().min(1).max(1000000).required().messages({ "number.min": "Price must be at least ₹1 per night" }),
        // Khaali chhodo = weekend par bhi normal daam
        weekendPrice:   Joi.number().integer().min(1).max(1000000).empty("").allow(null).default(null).messages({ "number.min": "Weekend price must be at least ₹1 per night", "number.base": "Weekend price must be a number" }),
        weeklyDiscount: Joi.number().integer().min(0).max(50).empty("").default(0).messages({ "number.max": "The weekly discount can be at most 50%", "number.min": "The weekly discount can't be negative", "number.base": "The weekly discount must be a number" }),
        minNights:      Joi.number().integer().min(1).max(30).empty("").default(1).messages({ "number.max": "Minimum nights can be at most 30", "number.min": "Minimum nights must be at least 1", "number.base": "Minimum nights must be a number" }),
        location:    Joi.string().trim().min(2).max(100).required(),
        country:     Joi.string().trim().min(2).max(60).required(),
        category:    Joi.string().valid(...CATEGORY_KEYS).allow("", null),
        // checkbox: 0, 1 ya kai values; .single() ek value ko array bana deta hai
        amenities:   Joi.array().items(Joi.string().valid(...AMENITY_KEYS)).single().unique().default([]),
        houseRules:  Joi.array().items(Joi.string().valid(...HOUSE_RULE_KEYS)).single().unique().default([]),
        rulesNote:   Joi.string().trim().max(500).allow("").default("").messages({ "string.max": "The note on house rules can be at most 500 characters" }),
        guests:      Joi.number().integer().min(1).max(20).default(2),
        bedrooms:    Joi.number().integer().min(0).max(20).default(1),
        beds:        Joi.number().integer().min(0).max(40).default(1),
        bathrooms:   Joi.number().integer().min(0).max(20).default(1)
    // "Pets allowed" and "No pets" can't both be true. The stricter one stays: better no dog at the door than one that is sent away
    }).custom(l => l.houseRules.includes("no_pets") ? { ...l, amenities: l.amenities.filter(a => a !== "pets") } : l).required(),
    // Edit form: jin purani photos ko hatana hai
    removeImages: Joi.array().items(Joi.string().max(500)).max(MAX_PHOTOS).single().default([]),
    // Edit form: purani photos ka naya order (sirf wahi photos jo listing mein pehle se hain maani jaati hain)
    imageOrder: Joi.array().items(Joi.string().max(500)).max(MAX_PHOTOS).single().default([]),
    // Edit form: har purani photo ki category, imageOrder ke kram mein (bedroom, pool, ...)
    imageCategory: Joi.array().items(Joi.string().valid(...PHOTO_CATEGORY_KEYS)).max(MAX_PHOTOS).single().default([])
});