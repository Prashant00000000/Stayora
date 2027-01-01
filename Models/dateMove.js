const mongoose = require("mongoose");
const { Schema } = mongoose;

// One change of dates that costs more or less than the booking did (services/dateChange.js).
//   waiting  costs more: the new nights are held while the guest pays the difference
//   moving   costs less: the booking is being moved right now
//   done     the booking has the new dates
//   dropped  nothing was changed (not paid in time, the guest kept the old dates, or somebody else was faster)
const dateMoveSchema = new Schema({
    booking: { type: Schema.Types.ObjectId, ref: "Booking", required: true, index: true },
    status:  { type: String, enum: ["waiting", "moving", "done", "dropped"], required: true },
    from:    { checkIn: Date, checkOut: Date, total: Number },
    to:      { checkIn: Date, checkOut: Date, nights: Number },
    price:   { type: Object, required: true },               // price of the new dates, fixed while the guest pays
    diff:    { type: Number, required: true },               // rupees: above 0 the guest pays it, below 0 it goes back
    held:    [{ type: Schema.Types.ObjectId }],              // costs more: the nights held for it (BookingNight ids)
    back:    [{ _id: false, payment: { type: Schema.Types.ObjectId, ref: "Payment" }, amount: Number }],   // costs less: what goes back on which payment
    holdExpiresAt: Date
}, { timestamps: true });

// One change at a time
dateMoveSchema.index({ status: 1, booking: 1 }, { unique: true, partialFilterExpression: { status: "waiting" } });

module.exports = mongoose.models.DateMove || mongoose.model("DateMove", dateMoveSchema);
