const mongoose = require("mongoose");
const { Schema } = mongoose;

// Contact page se aaye messages (database mein save hote hain)
const contactSchema = new Schema({
    name:    { type: String, required: true, trim: true, minlength: 2,  maxlength: 80 },
    email:   { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    topic:   { type: String, required: true, enum: ["support", "hosting", "report", "feedback", "other"] },
    message: { type: String, required: true, trim: true, minlength: 10, maxlength: 1000 },
    createdAt: { type: Date, default: Date.now, immutable: true }
});

module.exports = mongoose.models.ContactMessage || mongoose.model("ContactMessage", contactSchema);