// Listing validation (Joi). Project root mein rakho.
const Joi = require("joi");
const { CATEGORY_KEYS, AMENITY_KEYS } = require("./utils/constants.js");

module.exports.listingSchema = Joi.object({
    listing: Joi.object({
        title:       Joi.string().trim().min(3).max(100).required(),
        description: Joi.string().trim().min(10).max(2000).required(),
        // Photo URL optional (ya neeche se file upload karo)
        image:       Joi.string().trim().uri({ scheme: ["http", "https"] }).max(500).allow("", null),
        // ₹0 wali listing "₹0 / night" dikhati par book nahi ho sakti, isliye kam se kam ₹1
        price:       Joi.number().min(1).max(1000000).required().messages({ "number.min": "Price must be at least ₹1 per night" }),
        location:    Joi.string().trim().min(2).max(100).required(),
        country:     Joi.string().trim().min(2).max(60).required(),
        category:    Joi.string().valid(...CATEGORY_KEYS).allow("", null),
        // checkbox: 0, 1 ya kai values; .single() ek value ko array bana deta hai
        amenities:   Joi.array().items(Joi.string().valid(...AMENITY_KEYS)).single().unique().default([]),
        guests:      Joi.number().integer().min(1).max(20).default(2),
        bedrooms:    Joi.number().integer().min(0).max(20).default(1),
        beds:        Joi.number().integer().min(0).max(40).default(1),
        bathrooms:   Joi.number().integer().min(0).max(20).default(1)
    }).required(),
    // Edit form: jin purani uploaded photos ko hatana hai
    removeImages: Joi.array().items(Joi.string().max(200)).single().default([])
});