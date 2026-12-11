// Support request (ticket): user ki problem (booking, payment, refund...) aur admin ke saath poori baatcheet.
// Ek user ki ek booking + ek category par ek hi khula ticket hota hai (dobara likhne par usi mein jud jata hai).
const mongoose = require("mongoose");
const { Schema } = mongoose;

const CATEGORIES = {
    booking: "Booking problem",
    payment: "Payment problem",
    refund: "Refund not received",
    cancellation: "Cancellation",
    account: "Account or login",
    listing: "Problem with a listing or host",
    safety: "Safety concern",
    callback: "Call me back",
    other: "Something else"
};
// Inme paisa ya suraksha juda hai: admin ki list mein sabse upar
const URGENT = ["payment", "refund", "safety", "callback"];
const LANGS = { en: "English", hi: "Hindi" };
const STATUSES = {
    open: "Waiting for Stayora",
    answered: "Stayora replied",
    resolved: "Solved"
};
const MAX_MESSAGES = 60;

const messageSchema = new Schema({
    from: { type: String, enum: ["user", "admin"], required: true },
    author: { type: Schema.Types.ObjectId, ref: "User" },
    authorName: { type: String, maxlength: 60 },
    body: { type: String, required: true, trim: true, maxlength: 2000 },
    bulk: { type: Boolean, default: false },          // admin ne ek saath kai tickets ko bheja
    at: { type: Date, default: Date.now }
}, { _id: true });

const refOf = (t) => "SR-" + String(t._id).slice(-6).toUpperCase();

const ticketSchema = new Schema({
    ref: { type: String, maxlength: 12 },             // dikhane aur search ke liye, jaise SR-4F2A9C
    user: { type: Schema.Types.ObjectId, ref: "User", required: true },
    userName: { type: String, maxlength: 60 },        // admin ki list aur search ke liye
    userEmail: { type: String, maxlength: 254 },
    category: { type: String, enum: Object.keys(CATEGORIES), required: true },
    urgent: { type: Boolean, default: false },
    subject: { type: String, required: true, trim: true, minlength: 5, maxlength: 120 },
    booking: { type: Schema.Types.ObjectId, ref: "Booking" },
    callbackPhoneEnc: { type: String, select: false },  // "Call me": number encrypted (DATA_KEY), sirf admin dekhta hai
    callbackLast4: { type: String, maxlength: 4 },
    callbackLang: { type: String, enum: Object.keys(LANGS) },
    bookingCode: { type: String, maxlength: 20 },
    status: { type: String, enum: Object.keys(STATUSES), default: "open" },
    messages: { type: [messageSchema], default: [] },
    unreadUser: { type: Boolean, default: false },    // admin ka jawab user ne abhi nahi dekha
    unreadAdmin: { type: Boolean, default: true },    // user ka naya message admin ne abhi nahi dekha
    lastMessageAt: { type: Date, default: Date.now },
    resolvedAt: { type: Date },
    createdAt: { type: Date, default: Date.now, immutable: true }
});

ticketSchema.index({ user: 1, lastMessageAt: -1 });                 // "My support requests"
ticketSchema.index({ user: 1, unreadUser: 1 });                     // navbar badge
ticketSchema.index({ status: 1, urgent: -1, lastMessageAt: 1 });    // admin queue (purane pehle)
ticketSchema.index({ category: 1, status: 1, lastMessageAt: 1 });   // admin filter by category
ticketSchema.index({ bookingCode: 1 });
ticketSchema.index({ ref: 1 });

ticketSchema.pre("validate", function () { if (!this.ref) this.ref = refOf(this); });

module.exports = mongoose.models.SupportTicket || mongoose.model("SupportTicket", ticketSchema);
module.exports.CATEGORIES = CATEGORIES;
module.exports.URGENT = URGENT;
module.exports.LANGS = LANGS;
module.exports.STATUSES = STATUSES;
module.exports.MAX_MESSAGES = MAX_MESSAGES;
module.exports.refOf = refOf;
