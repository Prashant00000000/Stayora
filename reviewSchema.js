// Review ki server-side validation (Joi). Project root mein rakho (schema.js ke bagal mein).
// Naam ab form se nahi aata: logged-in user ka username server khud lagata hai.
const Joi = require("joi");

module.exports.reviewSchema = Joi.object({
    review: Joi.object({
        rating: Joi.number().integer().min(1).max(5).required()
            .messages({
                "number.base": "Please select a star rating",
                "number.integer": "Rating must be a whole number between 1 and 5",
                "number.min": "Rating must be between 1 and 5",
                "number.max": "Rating must be between 1 and 5",
                "any.required": "Please select a star rating"
            }),
        comment: Joi.string().trim().min(10).max(500).required()
            .messages({
                "string.base": "Review must be text",
                "string.empty": "Please write your review",
                "string.min": "Review must be at least 10 characters",
                "string.max": "Review can be at most 500 characters",
                "any.required": "Please write your review"
            })
    }).required()
        .messages({ "any.required": "Review data is missing", "object.base": "Review data is invalid" })
}).required();