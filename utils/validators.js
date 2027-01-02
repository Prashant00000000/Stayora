// Naye features ki Joi validation (account, booking, host). Har jagah stripUnknown + sirf strings.
const Joi = require("joi");
const { tidy, mapLink } = require("./arrival.js");
const { normalizePhone } = require("./sms.js");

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

// What a host writes for guests: hidden characters are taken out first (utils/arrival.js), then the length counts
const hostText = (what, max, many = false) => Joi.string().custom(v => tidy(v, many)).max(max).messages({ "string.max": `${what} can be at most ${max} characters`, "string.base": `${what} must be text` });
const optional = (what, max, many) => hostText(what, max, many).allow("").default("");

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

    // Address and check-in details of a place (services/stayGuide.js)
    stayGuide: Joi.object({
        address: hostText("The address", 300, true).custom(v => v.replace(/\n{2,}/g, "\n")).min(10).required().messages({ "string.empty": "Write the full address", "any.required": "Write the full address", "string.min": "Write the full address (at least 10 characters)" }),
        map: optional("The Google Maps link", 1000).custom((v, h) => !v ? "" : mapLink(v) || h.message({ custom: "That is not a Google Maps link. In Google Maps, tap Share and then Copy link" })),
        code: optional("The door code", 40),
        way: optional("How to get in", 1000, true),
        phone: optional("The phone number", 30).custom((v, h) => !v ? "" : normalizePhone(v) || h.message({ custom: "That mobile number doesn't look right" })),
        wifiName: optional("The WiFi name", 32),
        wifiPassword: optional("The WiFi password", 63)
    }).custom((v, h) => v.wifiPassword && !v.wifiName ? h.message({ custom: "Write the WiFi name too" }) : v).required(),

    // Host payouts: a UPI ID, or a bank account (the number is typed twice). Only the fields of the chosen kind are kept.
    payoutDetails: Joi.object({
        method: Joi.string().valid("upi", "bank").required().messages({ "any.only": "Choose UPI or bank account", "any.required": "Choose UPI or bank account" }),
        name: Joi.string().trim().min(2).max(80).pattern(/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .,'&()/-]*$/u).required().messages({ "string.empty": "Enter the account holder's name", "any.required": "Enter the account holder's name", "string.min": "Enter the full name", "string.max": "The name can be at most 80 characters", "string.pattern.base": "Enter the name as the bank knows it (letters, numbers and spaces)" }),
        upi: Joi.when("method", { is: "upi", otherwise: Joi.any().strip(),
            then: Joi.string().trim().lowercase().pattern(/^[a-z0-9._-]{2,64}@[a-z][a-z0-9]{1,31}$/).required().messages({ "string.empty": "Enter your UPI ID", "any.required": "Enter your UPI ID", "string.pattern.base": "That UPI ID doesn't look right. It looks like name@bank" }) }),
        account: Joi.when("method", { is: "bank", otherwise: Joi.any().strip(),
            then: Joi.string().replace(/[\s-]/g, "").pattern(/^\d{9,18}$/).required().messages({ "string.empty": "Enter your account number", "any.required": "Enter your account number", "string.pattern.base": "An account number has 9 to 18 digits" }) }),
        account2: Joi.when("method", { is: "bank", otherwise: Joi.any().strip(),
            then: Joi.string().replace(/[\s-]/g, "").valid(Joi.ref("account")).required().messages({ "any.only": "The two account numbers are not the same", "string.empty": "Enter the account number again", "any.required": "Enter the account number again" }) }),
        ifsc: Joi.when("method", { is: "bank", otherwise: Joi.any().strip(),
            then: Joi.string().trim().uppercase().pattern(/^[A-Z]{4}0[A-Z0-9]{6}$/).required().messages({ "string.empty": "Enter the IFSC code", "any.required": "Enter the IFSC code", "string.pattern.base": "That IFSC code doesn't look right. It looks like HDFC0001234" }) })
    }).required(),
    // Admin > Payouts: the number the bank or UPI app gave the transfer (UTR), and why one came back
    payoutSent: Joi.object({ reference: Joi.string().trim().uppercase().empty("").pattern(/^[A-Z0-9][A-Z0-9 /._-]{5,39}$/).messages({ "string.pattern.base": "The reference has 6 to 40 letters and numbers" }) }).required(),
    payoutNote: Joi.object({ note: Joi.string().trim().min(5).max(300).required().messages({ "string.min": "Write what happened (at least 5 characters)", "string.empty": "Write what happened", "any.required": "Write what happened" }) }).required(),

    sandboxPay: Joi.object({
        method: Joi.string().valid("card", "upi", "netbanking", "wallet").required(),
        number: Joi.string().allow("").max(25), expiry: Joi.string().allow("").max(9), cvv: Joi.string().allow("").max(4), name: Joi.string().allow("").max(60),
        upi: Joi.string().allow("").max(60), bank: Joi.string().allow("").max(40), wallet: Joi.string().allow("").max(30)
    }).required()
};
