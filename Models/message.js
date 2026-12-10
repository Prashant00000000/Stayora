const mongoose = require("mongoose");
const { Schema } = mongoose;

// Booking ke andar guest aur host ki baatcheet
const messageSchema = new Schema({
    booking: { type: Schema.Types.ObjectId, ref: "Booking", required: true },
    from:    { type: Schema.Types.ObjectId, ref: "User", required: true },
    to:      { type: Schema.Types.ObjectId, ref: "User", required: true },
    body:    { type: String, required: true, trim: true, minlength: 1, maxlength: 1000 },
    readAt:  { type: Date, default: null }
}, { timestamps: true });

messageSchema.index({ booking: 1, createdAt: 1 });
messageSchema.index({ to: 1, readAt: 1 });

module.exports = mongoose.models.Message || mongoose.model("Message", messageSchema);
