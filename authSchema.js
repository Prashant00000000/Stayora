// Signup / Login ki server-side validation (Joi). Project root mein rakho.
const Joi = require("joi");

module.exports.signupSchema = Joi.object({
    username: Joi.string().trim().pattern(/^[a-zA-Z0-9_]{3,30}$/).required()
        .messages({
            "string.base": "Username must be text",
            "string.empty": "Please choose a username",
            "string.pattern.base": "Username must be 3-30 characters: letters, numbers or underscore only",
            "any.required": "Please choose a username"
        }),
    email: Joi.string().trim().lowercase().email({ tlds: { allow: false } }).max(254).required()
        .messages({
            "string.base": "Email must be text",
            "string.empty": "Please enter your email",
            "string.email": "Please enter a valid email address",
            "string.max": "Email is too long",
            "any.required": "Please enter your email"
        }),
    password: Joi.string().min(8).max(128)
        .pattern(/[A-Za-z]/, { name: "letter" })
        .pattern(/[0-9]/, { name: "number" })
        .required()
        .messages({
            "string.base": "Password must be text",
            "string.empty": "Please choose a password",
            "string.min": "Password must be at least 8 characters",
            "string.max": "Password can be at most 128 characters",
            "string.pattern.name": "Password must include at least one letter and one number",
            "any.required": "Please choose a password"
        })
}).required();

module.exports.loginSchema = Joi.object({
    username: Joi.string().trim().min(1).max(30).required()
        .messages({ "string.base": "Enter your username", "string.empty": "Enter your username", "any.required": "Enter your username" }),
    password: Joi.string().min(1).max(128).required()
        .messages({ "string.base": "Enter your password", "string.empty": "Enter your password", "any.required": "Enter your password" })
}).required();