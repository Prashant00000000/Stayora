// One month of one listing for the host's calendar: which nights are booked, held for a payment, closed or open.
const BookingNight = require("../Models/bookingNight.js");
const Booking = require("../Models/booking.js");
const pricing = require("../utils/pricing.js");
const calendarSync = require("./calendarSync.js");

/** "2027-03" -> Date of the first day, kept between last year and the last month that can be booked. */
function monthOf(text, today) {
    const first = (y, m) => new Date(Date.UTC(y, m, 1)), y = today.getUTCFullYear(), m = today.getUTCMonth();
    const min = first(y - 1, m), max = first(y + 1, m);
    const d = /^\d{4}-(0[1-9]|1[0-2])$/.test(text || "") ? pricing.parseISODate(text + "-01") : null;
    const at = d || first(y, m);
    return { at: at < min ? min : at > max ? max : at, min, max };
}

async function month(listing, text, today = pricing.todayIST()) {
    const { at, min, max } = monthOf(text, today), y = at.getUTCFullYear(), m = at.getUTCMonth();
    const next = new Date(Date.UTC(y, m + 1, 1)), days = pricing.nightsBetween(at, next);
    const rows = await BookingNight.find({ listing: listing._id, night: { $gte: at, $lt: next }, $or: [{ expireAt: null }, { expireAt: { $gt: new Date() } }] }).lean();
    const names = rows.some(r => r.source) ? await calendarSync.names(listing._id) : new Map();
    const bookings = await Booking.find({ _id: { $in: rows.filter(r => r.booking).map(r => r.booking) } }).select("guestName code checkIn checkOut guests").lean();
    const byId = new Map(bookings.map(b => [String(b._id), b])), byNight = new Map(rows.map(r => [pricing.toISO(r.night), r]));
    const cells = pricing.enumerateNights(at, days).map(d => {
        const iso = pricing.toISO(d), r = byNight.get(iso), b = r && r.booking && byId.get(String(r.booking));
        const state = !r ? "open" : r.blocked ? "closed" : r.expireAt ? "held" : "booked";
        return {
            iso, day: d.getUTCDate(), state, from: (r && r.source && (names.get(String(r.source)) || "-")) || "",   // closed by another site's calendar past: d < today, today: +d === +today,
            price: listing.weekendPrice && pricing.isWeekendNight(d) ? listing.weekendPrice : listing.price,
            booking: state === "booked" ? b : null, first: !!b && pricing.toISO(b.checkIn) === iso
        };
    });
    const n = (s) => cells.filter(c => c.state === s).length, key = (d) => pricing.toISO(d).slice(0, 7);
    return {
        at, key: key(at), cells, blanks: (at.getUTCDay() + 6) % 7,                       // weeks start on Monday
        prev: at > min ? key(new Date(Date.UTC(y, m - 1, 1))) : null, next: at < max ? key(next) : null,
        count: { booked: n("booked"), held: n("held"), closed: n("closed"), open: n("open") }, share: Math.round(n("booked") / days * 100)
    };
}

module.exports = { month, monthOf };
