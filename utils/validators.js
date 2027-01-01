// Naye features ki Joi validation (account, booking, host). Har jagah stripUnknown + sirf strings.
const Joi = require("joi");

// Sirf type aur size. Strength ke rules (utils/password.js) route mein, username/email ke saath check hote hain.
const password = Joi.string().max(128)
    .required()
    .messages({
        "string.base": "Password must be text",
        "string.empty": "Please enter a password",
        "string.max": "Password can be at most 128 characters",
        "any.required": "Please enter a password"
    });

const isoDate = Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required().messages({ "string.pattern.base": "Please choose valid dates.", "any.required": "Please choose your dates." });

module.exports = {
    forgot: Joi.object({
        email: Joi.string().trim().lowercase().email({ tlds: { allow: false } }).max(254).required().messages({ "string.email": "Please enter a valid email address", "string.empty": "Please enter your email", "any.required": "Please enter your email" })
    }).required(),

    reset: Joi.object({
        password,
        confirm: Joi.any().valid(Joi.ref("password")).required().messages({ "any.only": "Passwords do not match" })
    }).required(),

    profile: Joi.object({
        name: Joi.string().trim().allow("").max(60).default("").messages({ "string.max": "Name can be at most 60 characters" })
    }).required(),

    changePassword: Joi.object({
        current: Joi.string().allow("").max(128).default(""),   // Google/GitHub account ka pehla password: khaali chalega (route check karta hai)
        password,
        confirm: Joi.any().valid(Joi.ref("password")).required().messages({ "any.only": "Passwords do not match" })
    }).required(),

    phone: Joi.object({ phone: Joi.string().trim().max(20).required().messages({ "string.empty": "Enter your mobile number", "any.required": "Enter your mobile number" }) }).required(),
    otp: Joi.object({ otp: Joi.string().trim().pattern(/^\d{6}$/).required().messages({ "string.pattern.base": "Enter the 6 digit code", "string.empty": "Enter the 6 digit code", "any.required": "Enter the 6 digit code" }) }).required(),

    // Booking
    quote: Joi.object({
        checkIn: isoDate, checkOut: isoDate,
        guests: Joi.number().integer().min(1).max(20).default(1),
        coupon: Joi.string().trim().allow("").max(30).default("")
    }).required(),
    book: Joi.object({
        checkIn: isoDate, checkOut: isoDate,
        guests: Joi.number().integer().min(1).max(20).required().messages({ "number.base": "Choose number of guests", "any.required": "Choose number of guests" }),
        note: Joi.string().trim().allow("").max(300).default(""),
        coupon: Joi.string().trim().allow("").max(30).default("")
    }).required(),
    // diff: the price difference the guest has seen (0: the same price)
    changeDates: Joi.object({ checkIn: isoDate, checkOut: isoDate, diff: Joi.number().integer().min(-1e8).max(1e8).empty("").default(0) }).required(),
    cancel: Joi.object({ reason: Joi.string().trim().allow("").max(300).default("") }).required(),
    block: Joi.object({ from: isoDate, to: isoDate }).required(),
    unblock: Joi.object({ night: isoDate }).required(),
    verifyCode: Joi.object({ code: Joi.string().trim().uppercase().pattern(/^STY-[A-Z0-9]{6}$/).required().messages({ "string.pattern.base": "That booking code doesn't look right", "any.required": "Enter the booking code" }) }).required(),

    sandboxPay: Joi.object({
        method: Joi.string().valid("card", "upi", "netbanking", "wallet").required(),
        number: Joi.string().allow("").max(25), expiry: Joi.string().allow("").max(9), cvv: Joi.string().allow("").max(4), name: Joi.string().allow("").max(60),
        upi: Joi.string().allow("").max(60), bank: Joi.string().allow("").max(40), wallet: Joi.string().allow("").max(30)
    }).required()
};
