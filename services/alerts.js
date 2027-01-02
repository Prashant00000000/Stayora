// Apne aap jaane wale emails: check-in reminder (guest + host), review reminder, saved search mein nayi listings,
// aur wishlist ki listing sasti hone par price alert.
//
// Har email sirf ek baar: bhejne se PEHLE booking / search ko atomically "claim" karte hain (remindedAt set),
// isliye kai servers ya sweeper + cron ek saath chalein to bhi duplicate email nahi jata.
// runAll() server har 10 minute chalata hai; Vercel par /internal/cron (vercel.json ka cron) chalata hai.
const Booking = require("../Models/booking.js");
const Listing = require("../Models/listing.js");
const User = require("../Models/user.js");
const Review = require("../Models/reviews.js");
const SavedSearch = require("../Models/savedSearch.js");
const pricing = require("../utils/pricing.js");
const search = require("../utils/search.js");
const { AMENITY_KEYS } = require("../utils/constants.js");
const { decrypt } = require("../utils/crypto.js");
const { sendMail, templates } = require("../utils/mailer.js");
const { sendSms } = require("../utils/sms.js");
const { notify } = require("./notify.js");
const stayGuide = require("./stayGuide.js");
const calendarSync = require("./calendarSync.js");

const baseUrl = () => (process.env.BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const BATCH = 200;

// Kal check-in wali confirmed bookings: guest aur host ko yaad dilao
async function checkinReminders(now = new Date()) {
    const tomorrow = pricing.addDays(pricing.todayIST(now), 1);
    const due = await Booking.find({ status: "confirmed", checkIn: tomorrow, remindedAt: { $exists: false } }).select("_id").limit(BATCH).lean();
    let sent = 0;
    for (const { _id } of due) {
        const b = await Booking.findOneAndUpdate({ _id, status: "confirmed", remindedAt: { $exists: false } }, { $set: { remindedAt: now } }, { returnDocument: "after" }).lean();
        if (!b) continue;   // kisi aur ne bhej diya
        const link = `${baseUrl()}/bookings/${b._id}`;
        const [guest, host, place] = await Promise.all([
            User.findById(b.guest).select("+phoneEnc email phoneVerified").lean(),
            b.host ? User.findById(b.host).select("email").lean() : null,
            stayGuide.placeOf(b, now)
        ]);
        await notify(b.guest, `booking:${b._id}:tomorrow`, { kind: "booking", title: "Your trip starts tomorrow", body: `${b.code}: check-in is from 2 PM. ${place.missing ? "The exact address is still missing, so please ask your host now." : "The address and check-in details are on your booking page."}`, link: `/bookings/${b._id}#arrive` });
        if (b.host && place.missing) await stayGuide.askHost(b, true);
        if (guest && guest.email) await sendMail({ to: guest.email, ...templates.checkinReminderGuest(b, link, place) });
        if (guest && guest.phoneVerified && guest.phoneEnc) {
            const num = decrypt(guest.phoneEnc);
            if (num) await sendSms(num, `Stayora: your stay at ${b.snapshot && b.snapshot.title} starts tomorrow (check-in from 2 PM). Booking ${b.code}. ${link}`);
        }
        if (host && host.email) await sendMail({ to: host.email, ...templates.checkinReminderHost(b, link, place.missing ? baseUrl() + stayGuide.editUrl(b.listing) : "") });
        sent++;
    }
    return sent;
}

// Checkout ho gaya (pichhle 3 din mein) aur review nahi likha: ek baar yaad dilao
async function reviewReminders(now = new Date()) {
    const today = pricing.todayIST(now);
    const due = await Booking.find({ status: "confirmed", checkOut: { $lte: today, $gte: pricing.addDays(today, -3) }, reviewRemindedAt: { $exists: false } })
        .select("_id").limit(BATCH).lean();
    let sent = 0;
    for (const { _id } of due) {
        const b = await Booking.findOneAndUpdate({ _id, status: "confirmed", reviewRemindedAt: { $exists: false } }, { $set: { reviewRemindedAt: now } }, { returnDocument: "after" }).lean();
        if (!b) continue;
        if (!(await Listing.exists({ _id: b.listing }))) continue;
        if (await Review.exists({ listing: b.listing, author: b.guest })) continue;
        const guest = await User.findById(b.guest).select("email").lean();
        if (guest && guest.email) { await sendMail({ to: guest.email, ...templates.reviewReminder(b, `${baseUrl()}/listings/${b.listing}#reviews`) }); sent++; }
    }
    return sent;
}

// Saved searches: din mein ek baar, sirf nayi listings (pichhli jaanch ke baad bani), apni listings nahi
async function savedSearchDigests(now = new Date()) {
    const dueBefore = new Date(now.getTime() - 23 * 3600 * 1000);
    const due = await SavedSearch.find({ alerts: true, lastCheckedAt: { $lte: dueBefore } }).limit(BATCH).lean();
    let sent = 0;
    for (const ss of due) {
        const claim = await SavedSearch.updateOne({ _id: ss._id, lastCheckedAt: ss.lastCheckedAt }, { $set: { lastCheckedAt: now } });
        if (!claim.modifiedCount) continue;
        const s = fromParams(ss.params);
        const found = await Listing.find({ ...search.toFilter(s), ownerSuspended: { $ne: true }, hidden: { $ne: true }, approval: { $nin: ["pending", "rejected"] }, owner: { $ne: ss.user }, createdAt: { $gt: ss.lastCheckedAt, $lte: now } })
            .sort({ createdAt: -1 }).limit(10).select("title location price").lean();
        if (!found.length) continue;
        const u = await User.findById(ss.user).select("email disabled").lean();
        if (!u || u.disabled || !u.email) continue;
        await sendMail({ to: u.email, ...templates.savedSearchMatches(ss.name, found, `${baseUrl()}/listings?${search.toQueryString(s)}`) });
        await SavedSearch.updateOne({ _id: ss._id }, { $set: { lastSentAt: now } });
        sent++;
    }
    return sent;
}

// SavedSearch.params -> search object (bbox sirf tab jab chaaron number hon)
function fromParams(p = {}) {
    const b = p.bbox || {};
    const bbox = [b.s, b.w, b.n, b.e].every(Number.isFinite) ? { s: b.s, w: b.w, n: b.n, e: b.e } : null;
    return { q: p.q || "", category: p.category || "", min: Number.isFinite(p.min) ? p.min : null, max: Number.isFinite(p.max) ? p.max : null, guests: p.guests || null, amenities: Array.isArray(p.amenities) ? p.amenities.filter(k => AMENITY_KEYS.includes(k)) : [], bbox };
}

// Owner ne daam ghataya: wishlist wale users ko email (jinhone price alerts band nahi kiye)
async function priceDropped(listing, oldPrice) {
    if (!(Number(listing.price) < Number(oldPrice)) || listing.hidden || listing.ownerSuspended || Listing.notApproved(listing)) return 0;
    const users = await User.find({ wishlist: listing._id, priceAlerts: { $ne: false }, disabled: { $ne: true }, _id: { $ne: listing.owner } }).select("email").limit(500).lean();
    const msg = templates.priceDrop(listing, oldPrice, `${baseUrl()}/listings/${listing._id}`);
    for (const u of users) if (u.email) await sendMail({ to: u.email, ...msg });
    return users.length;
}

let running = false;
async function runAll(now = new Date()) {
    if (running) return null;   // pichhla round abhi chal raha hai
    running = true;
    try {
        const out = {};
        for (const [k, fn] of /** @type {Array<[string, (now: Date) => Promise<number>]>} */ ([["checkin", checkinReminders], ["review", reviewReminders], ["searches", savedSearchDigests], ["calendars", calendarSync.runDue]])) {
            try { out[k] = await fn(now); } catch (e) { console.error(`[alerts] ${k}:`, e.message); out[k] = -1; }
        }
        return out;
    } finally {
        running = false;
    }
}

module.exports = { runAll, checkinReminders, reviewReminders, savedSearchDigests, priceDropped, fromParams };
