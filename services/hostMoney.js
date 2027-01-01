// What a host earns from a booking, in one place (dashboard, chart, CSV, payouts):
//   confirmed booking                                  -> all room charges (subtotal)
//   the guest cancelled late and money stayed          -> subtotal x (100 - refundPercent)%
//   cancelled by host / admin / system, fully refunded, or never paid -> 0
const Booking = require("../Models/booking.js");

const EARNING = { $or: [{ status: "confirmed" }, { status: "cancelled", "cancel.byRole": "guest", paymentStatus: { $in: ["paid", "partially_refunded"] } }] };
const HOST_SHARE = {
    $cond: [
        { $eq: ["$status", "confirmed"] },
        "$subtotal",
        { $round: [{ $multiply: ["$subtotal", { $divide: [{ $subtract: [100, { $ifNull: ["$cancel.refundPercent", 0] }] }, 100] }] }, 0] }
    ]
};

/** The same sum for one booking that is already loaded. */
function hostShare(b) {
    if (b.status === "confirmed") return b.subtotal;
    if (b.status === "cancelled" && b.cancel && b.cancel.byRole === "guest" && ["paid", "partially_refunded"].includes(b.paymentStatus)) {
        return Math.round(b.subtotal * (100 - (b.cancel.refundPercent || 0)) / 100);
    }
    return 0;
}

/** Earnings per check-in month: `back` months before this one, this month and `ahead` months after it. */
async function byMonth(hostId, today, back = 9, ahead = 2) {
    const y = today.getUTCFullYear(), m = today.getUTCMonth();
    const first = new Date(Date.UTC(y, m - back, 1)), end = new Date(Date.UTC(y, m + ahead + 1, 1));
    const rows = await Booking.aggregate([
        { $match: { host: hostId, ...EARNING, checkIn: { $gte: first, $lt: end } } },
        { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$checkIn" } }, earned: { $sum: HOST_SHARE }, stays: { $sum: { $cond: [{ $eq: ["$status", "confirmed"] }, 1, 0] } } } }
    ]);
    const got = new Map(rows.map(r => [r._id, r])), out = [];
    for (let i = -back; i <= ahead; i++) {
        const date = new Date(Date.UTC(y, m + i, 1)), key = date.toISOString().slice(0, 7), r = got.get(key);
        out.push({ key, date, earned: r ? r.earned : 0, stays: r ? r.stays : 0, now: i === 0, ahead: i > 0 });
    }
    return out;
}

module.exports = { EARNING, HOST_SHARE, hostShare, byMonth };
