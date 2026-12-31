// Search with dates: which stays can really be booked for these nights?
const BookingNight = require("../Models/bookingNight.js");
const pricing = require("../utils/pricing.js");

/**
 * Reads checkIn / checkOut from a search. Returns null without dates, { error } for dates that can't be booked,
 * else { checkIn, checkOut (YYYY-MM-DD), nights, from (Date) }.
 */
function datesOf(query = {}, now = new Date()) {
    const a = typeof query.checkIn === "string" ? query.checkIn : "", b = typeof query.checkOut === "string" ? query.checkOut : "";
    if (!a && !b) return null;
    const stay = pricing.validateStay(a, b, now);
    return stay.error ? { error: stay.error } : { checkIn: a, checkOut: b, nights: stay.nights, from: stay.checkIn };
}

/**
 * Conditions for "free on these dates": no booked, held or blocked night in between, long enough for the shortest
 * stay the host accepts, and a host who can take the booking. A payment hold that has run out counts as free.
 */
async function freeFilter(dates, now = new Date()) {
    const taken = await BookingNight.distinct("listing", {
        night: { $in: pricing.enumerateNights(dates.from, dates.nights) },
        $or: [{ expireAt: null }, { expireAt: { $gt: now } }]
    });
    return { _id: { $nin: taken }, owner: { $ne: null }, minNights: { $not: { $gt: dates.nights } } };
}

/** Full price of a stay on these dates (weekend rates, weekly discount, fee and GST), the same sum as at the checkout. */
const totalFor = (listing, dates) => pricing.quoteFor(listing, { nights: dates.nights, checkIn: dates.from }).total;

module.exports = { datesOf, freeFilter, totalFor };
