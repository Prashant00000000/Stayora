// Support request (ticket): user ki problem (booking, payment, refund...) aur admin ke saath poori baatcheet.
// Ek user ki ek booking + ek category par ek hi khula ticket hota hai (dobara likhne par usi mein jud jata hai).
const mongoose = require("mongoose");
const { Schema } = mongoose;

const CATEGORIES = {
    booking: "Booking problem",
    cancellation: "Cancellation problem",
    refund: "Refund not received",
    payment: "Payment failed",
    payment_deducted: "Money deducted but booking not confirmed",
    listing: "Problem with the property",
    host: "Problem with the host",
    checkin: "Check-in or check-out problem",
    account: "Account or login",
    technical: "Technical problem",
    safety: "Safety concern",
    callback: "Call me back",
    other: "Something else"
};
// Priority from the problem: money stuck or a guest at the door can't wait
const PRIORITY_OF = { payment_deducted: "urgent", checkin: "urgent", safety: "urgent", callback: "urgent", refund: "high", payment: "high", cancellation: "normal", booking: "normal", listing: "normal", host: "normal", account: "normal", technical: "low", other: "low" };
const PRIORITIES = { urgent: "Urgent", high: "High", normal: "Normal", low: "Low" };
// Inme paisa ya suraksha juda hai: admin ki list mein sabse upar
const URGENT = Object.keys(PRIORITY_OF).filter(k => ["urgent", "high"].includes(PRIORITY_OF[k]));
const LANGS = { en: "English", hi: "Hindi" };
// What the admin sees. "answered" is from before the new statuses (same as waiting_user).
const STATUSES = {
    open: "Open",
    assigned: "Assigned",
    in_progress: "In progress",
    waiting_user: "Waiting for user",
    answered: "Stayora replied",
    waiting_provider: "Waiting for payment provider",
    escalated: "Escalated",
    resolved: "Resolved",
    closed: "Closed"
};
// What the user sees for the same status
const USER_STATUSES = {
    open: "Waiting for Stayora", assigned: "With our team", in_progress: "We're working on it", waiting_user: "Waiting for your reply",
    answered: "Stayora replied", waiting_provider: "Checking with the payment provider", escalated: "With a senior team member", resolved: "Solved", closed: "Closed"
};
const DONE = ["resolved", "closed"];                     // finished (a user can reopen "resolved")
const ACTIVE = Object.keys(STATUSES).filter(s => !DONE.includes(s));
const TONE = { resolved: "ok", closed: "ok", answered: "done", waiting_user: "done", escalated: "bad" };
const MAX_MESSAGES = 60;

const messageSchema = new Schema({
    from: { type: String, enum: ["user", "admin"], required: true },
    author: { type: Schema.Types.ObjectId, ref: "User" },
    authorName: { type: String, maxlength: 60 },
    body: { type: String, required: true, trim: true, maxlength: 2000 },
    bulk: { type: Boolean, default: false },          // admin ne ek saath kai tickets ko bheja
    system: { type: Boolean, default: false },        // written by Stayora automatically (status change, escalation)
    attachment: { type: String, maxlength: 500 },     // screenshot (image only, checked on upload)
    at: { type: Date, default: Date.now }
}, { _id: true });

// Only admins see these (never sent to the user's page)
const noteSchema = new Schema({
    author: { type: Schema.Types.ObjectId, ref: "User" },
    authorName: { type: String, maxlength: 60 },
    body: { type: String, required: true, trim: true, maxlength: 2000 },
    at: { type: Date, default: Date.now }
}, { _id: true });

const refOf = (t) => "SR-" + String(t._id).slice(-6).toUpperCase();

const ticketSchema = new Schema({
    ref: { type: String, maxlength: 12 },             // dikhane aur search ke liye, jaise SR-4F2A9C
    user: { type: Schema.Types.ObjectId, ref: "User", required: true },
    userName: { type: String, maxlength: 60 },        // admin ki list aur search ke liye
    userEmail: { type: String, maxlength: 254 },
    category: { type: String, enum: Object.keys(CATEGORIES), required: true },
    urgent: { type: Boolean, default: false },        // priority high or urgent (kept for the queue order)
    priority: { type: String, enum: Object.keys(PRIORITIES), default: "normal" },
    assignedTo: { type: Schema.Types.ObjectId, ref: "User" },
    assignedName: { type: String, maxlength: 60 },
    notes: { type: [noteSchema], default: [], select: false },
    resolution: { type: String, maxlength: 1000 },    // what was done; needed to mark it resolved
    firstResponseAt: { type: Date },                  // first reply from Stayora (for response-time stats)
    escalatedAt: { type: Date },
    reopenCount: { type: Number, default: 0 },
    userReadAt: { type: Date },                       // read receipts: when each side last opened the conversation
    adminReadAt: { type: Date },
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
    hiddenByUser: { type: Boolean, default: false },  // the user removed this finished request from their own list
    createdAt: { type: Date, default: Date.now, immutable: true }
});

ticketSchema.index({ user: 1, lastMessageAt: -1 });                 // "My support requests"
ticketSchema.index({ user: 1, unreadUser: 1 });                     // navbar badge
ticketSchema.index({ status: 1, urgent: -1, lastMessageAt: 1 });    // admin queue (purane pehle)
ticketSchema.index({ category: 1, status: 1, lastMessageAt: 1 });   // admin filter by category
ticketSchema.index({ bookingCode: 1 });
ticketSchema.index({ ref: 1 });
ticketSchema.index({ booking: 1 });
ticketSchema.index({ priority: 1, status: 1 });
ticketSchema.index({ assignedTo: 1, status: 1 });

ticketSchema.pre("validate", function () { if (!this.ref) this.ref = refOf(this); });

module.exports = mongoose.models.SupportTicket || mongoose.model("SupportTicket", ticketSchema);
module.exports.CATEGORIES = CATEGORIES;
module.exports.URGENT = URGENT;
module.exports.LANGS = LANGS;
module.exports.STATUSES = STATUSES;
module.exports.USER_STATUSES = USER_STATUSES;
module.exports.DONE = DONE;
module.exports.ACTIVE = ACTIVE;
module.exports.TONE = TONE;
module.exports.PRIORITIES = PRIORITIES;
module.exports.PRIORITY_OF = PRIORITY_OF;
module.exports.MAX_MESSAGES = MAX_MESSAGES;
module.exports.refOf = refOf;
