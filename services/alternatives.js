// Jagah full ho to guest ko khaali haath mat bhejo:
//  - soldOutInfo(): agle 30 din ki saari raatein booked hain? Agli khaali raat kab hai?
//  - similar(): isi jagah jaisi doosri jagahein (pehle same shehar, phir same desh, phir same type, phir milti-julti keemat),
//    jo guest ki chuni hui dates par (ya agle 30 din mein) sach mein khaali hon.
const BookingNight = require("../Models/bookingNight.js");
const pricing = require("../utils/pricing.js");
const { escRx } = require("../utils/search.js");

const WINDOW_DAYS = 30;
const freeNow = () => ({ $or: [{ expireAt: { $exists: false } }, { expireAt: null }, { expireAt: { $gt: new Date() } }] });

// Agle 30 din full? Agar haan, to agli khaali raat (365 din tak dekho)
async function soldOutInfo(listingId) {
    const from = pricing.todayIST();
    const windowEnd = pricing.addDays(from, WINDOW_DAYS);
    const takenSoon = await BookingNight.countDocuments({ listing: listingId, night: { $gte: from, $lt: windowEnd }, ...freeNow() });
    if (takenSoon < WINDOW_DAYS) return { soldOut: false, days: WINDOW_DAYS, nextFree: null };
    const until = pricing.addDays(from, pricing.RULES.MAX_ADVANCE_DAYS);
    const rows = await BookingNight.find({ listing: listingId, night: { $gte: windowEnd, $lt: until }, ...freeNow() }).select("night").lean();
    const taken = new Set(rows.map(r => pricing.toISO(r.night)));
    let nextFree = null;
    for (let d = windowEnd; d < until; d = pricing.addDays(d, 1)) {
        const iso = pricing.toISO(d);
        if (!taken.has(iso)) { nextFree = iso; break; }
    }
    return { soldOut: true, days: WINDOW_DAYS, nextFree };
}

// In listings mein se kaun si (a) in raaton par, ya (b) agle 30 din mein bilkul bhi, khaali nahi hai
async function busyIds(ids, nights) {
    if (!ids.length) return new Set();
    if (nights && nights.length) {
        const busy = await BookingNight.distinct("listing", { listing: { $in: ids }, night: { $in: nights }, ...freeNow() });
        return new Set(busy.map(String));
    }
    const from = pricing.todayIST();
    const full = await BookingNight.aggregate([
        { $match: { listing: { $in: ids }, night: { $gte: from, $lt: pricing.addDays(from, WINDOW_DAYS) }, ...freeNow() } },
        { $group: { _id: "$listing", n: { $sum: 1 } } },
        { $match: { n: { $gte: WINDOW_DAYS } } }
    ]);
    return new Set(full.map(f => String(f._id)));
}

// fetchCards app.js se aata hai (cards ke liye rating ke saath listings)
async function similar({ listing, fetchCards, nights = null, limit = 4 }) {
    const price = Number(listing.price) || 0;
    const base = { _id: { $ne: listing._id }, owner: { $ne: null } };
    const tiers = [];
    if (listing.location) tiers.push({ ...base, location: new RegExp("^\\s*" + escRx(String(listing.location).trim()) + "\\s*$", "i") });
    if (listing.country) tiers.push({ ...base, country: listing.country });
    if (listing.category) tiers.push({ ...base, category: listing.category });
    if (price) tiers.push({ ...base, price: { $gte: Math.round(price * 0.5), $lte: Math.round(price * 1.6) } });
    tiers.push(base);

    const out = [], seen = new Set([String(listing._id)]);
    for (const filter of tiers) {
        if (out.length >= limit) break;
        // Thode zyada lo, kyunki kuch booked nikal sakti hain. Keemat ke paas wali pehle.
        const rows = (await fetchCards(filter, { _id: -1 }, 0, 24)).filter(r => !seen.has(String(r._id)));
        rows.forEach(r => seen.add(String(r._id)));
        if (!rows.length) continue;
        const busy = await busyIds(rows.map(r => r._id), nights);
        rows.filter(r => !busy.has(String(r._id)))
            .sort((a, b) => (Math.abs((a.price || 0) - price) - Math.abs((b.price || 0) - price)) || ((b.ratingAvg || 0) - (a.ratingAvg || 0)))
            .slice(0, limit - out.length)
            .forEach(r => out.push(r));
    }
    return out;
}

module.exports = { soldOutInfo, similar, WINDOW_DAYS };
