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
    // Only the type and size here. The strength rules (utils/password.js) are checked in the route, with the username and email.
    password: Joi.string().max(128).required()
        .messages({
            "string.base": "Password must be text",
            "string.empty": "Please choose a password",
            "string.max": "Password can be at most 128 characters",
            "any.required": "Please choose a password"
        })
}).required();

module.exports.loginSchema = Joi.object({
    // Username or email
    username: Joi.string().trim().min(1).max(254).required()
        .messages({ "string.base": "Enter your username or email", "string.empty": "Enter your username or email", "any.required": "Enter your username or email" }),
    password: Joi.string().min(1).max(128).required()
        .messages({ "string.base": "Enter your password", "string.empty": "Enter your password", "any.required": "Enter your password" })
}).required();