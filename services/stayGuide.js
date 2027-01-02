// @ts-check
// The exact address and check-in details of a place (Models/stayGuide.js). The host writes them once per listing.
//
// Who sees them is decided here and nowhere else. Only the guest of a confirmed booking, on the booking page:
//   place   the address and the map link: from the moment the booking is confirmed
//   entry   the way in, door code, WiFi, phone: from two days before check-in. From then on a cancelled booking gets no money
//           back, so nobody can book, read the door code and cancel for free
// Both end with the checkout day, and at once when the booking is cancelled. The host sees their own, admins only see whether an
// address was added. Emails and the e-ticket carry the address, never the codes or the WiFi.
const Booking = require("../Models/booking.js");
const Listing = require("../Models/listing.js");
const StayGuide = /** @type {any} */ (require("../Models/stayGuide.js"));
const User = require("../Models/user.js");
const pricing = require("../utils/pricing.js");
const { encrypt, decrypt, hmac } = require("../utils/crypto.js");
const { oneLine, mapSearch, wifiText } = require("../utils/arrival.js");
const { afterResponse } = require("../utils/afterResponse.js");
const { sendMail, templates } = require("../utils/mailer.js");
const { notify } = require("./notify.js");

const ENTRY_HOURS = pricing.RULES.HALF_REFUND_HOURS;
const MAIL_GAP = 10 * 60 * 1000;       // a host who saves again and again doesn't fill a guest's inbox
const MAX_TOLD = 200;                  // bookings that are told about one change
const PLACE = ["address", "map"], ENTRY = ["code", "way", "phone", "wifiName", "wifiPassword"];
// A sample stay has no host who writes this. The page marks it as made up, and it is never in an email or on a ticket.
const SAMPLE = { address: "House 12, Example Road (sample address)", map: "", code: "1234", way: "The key is in the small box next to the door. Enter the code, take the key and go in.", phone: "", wifiName: "Sample-WiFi", wifiPassword: "sample-password" };

const baseUrl = () => (process.env.BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const editUrl = (/** @type {any} */ listingId) => `/host/listings/${listingId}/check-in`;

/** What the host saved, or null: nothing yet, or the key it was locked with is gone. @param {any} listingId @returns {Promise<any>} */
async function read(listingId) {
    const doc = await StayGuide.findById(listingId).select("enc").lean();
    try { return doc ? JSON.parse(decrypt(doc.enc)) : null; } catch (e) { return null; }
}

/** Which of these listings have an address. @param {any[]} ids @returns {Promise<Set<string>>} */
const added = async (ids) => new Set((await StayGuide.find({ _id: { $in: ids } }).select("_id").lean()).map((/** @type {any} */ x) => String(x._id)));

const remove = (/** @type {any} */ listingId) => StayGuide.deleteOne({ _id: listingId });

/** What the guest of this booking may see now, and when the rest opens. @param {any} b @param {Date} [now] @returns {{ place: boolean, entry: boolean, entryAt: Date }} */
function windowOf(b, now = new Date()) {
    const entryAt = new Date(pricing.checkInMoment(new Date(b.checkIn)).getTime() - ENTRY_HOURS * 3600000);
    const place = b.status === "confirmed" && pricing.todayIST(now) <= new Date(b.checkOut);
    return { place, entry: place && now > entryAt, entryAt };       // at entryAt itself half the money would still come back
}

/** kind: "added", "missing" (a real place, nothing written yet), "sample", or "" when the listing is gone. @param {any} b @returns {Promise<{ d: any, kind: string }>} */
async function details(b) {
    const d = await read(b.listing);
    if (d) return { d, kind: "added" };
    const l = await Listing.findById(b.listing).select("demo").lean();
    if (!l) return { d: null, kind: "" };
    return b.demo || l.demo ? { d: SAMPLE, kind: "sample" } : { d: null, kind: "missing" };
}

/** The guest's view. near: the town, for a map search when the host gave no link. @param {any} d @param {boolean} open @param {any} near */
async function guestView(d, open, near) {
    const out = { address: d.address, map: d.map || (near ? mapSearch(d.address, near) : ""), exact: !!d.map };
    if (!open) return out;
    const wifi = d.wifiName ? { name: d.wifiName, password: d.wifiPassword, qr: await require("qrcode").toDataURL(wifiText(d.wifiName, d.wifiPassword), { width: 200, margin: 1 }) } : null;
    return { ...out, code: d.code, way: d.way, phone: d.phone, wifi };
}

/**
 * "Address and check-in" on a booking page, as this person may see it now. null: nothing to show (not paid, cancelled, over).
 * has: which parts the host filled in, so the page can say what comes later without giving it away.
 * @param {any} b @param {string} role "guest", "host" or "admin" @param {Date} [now] @returns {Promise<any>}
 */
async function forBooking(b, role, now = new Date()) {
    const w = windowOf(b, now);
    const { d, kind } = w.place ? await details(b) : { d: null, kind: "" };
    if (!kind) return null;
    const has = { code: !!(d && d.code), way: !!(d && d.way), phone: !!(d && d.phone), wifi: !!(d && d.wifiName) };
    const out = { kind, open: w.entry, opensAt: w.entryAt, has, more: Object.values(has).some(Boolean) };
    return role === "guest" && d ? { ...out, ...(await guestView(d, w.entry, kind === "sample" ? null : b.snapshot || {})) } : out;
}

/** For the host's own page: what a guest sees once everything is open. @param {any} d @param {any} listing */
const preview = async (d, listing) => ({ kind: "added", open: true, has: {}, more: true, ...(await guestView(d, true, listing)) });

/** For emails and the e-ticket: the address on one line. missing: a real place whose host hasn't written it yet. @param {any} b @param {Date} [now] */
async function placeOf(b, now = new Date()) {
    const { d, kind } = windowOf(b, now).place ? await details(b) : { d: null, kind: "" };
    return { address: kind === "added" ? oneLine(d.address) : "", more: kind === "added" && ENTRY.some(k => d[k]), missing: kind === "missing" };
}

/** Bell for the host: a guest is waiting for the address. @param {any} b @param {boolean} [tomorrow] the guest arrives tomorrow */
const askHost = (b, tomorrow = false) => notify(b.host, `booking:${b._id}:address${tomorrow ? ":last" : ""}`, {
    kind: "booking", title: "Add the address for your guest",
    body: `${b.code}: your guest ${tomorrow ? "arrives tomorrow and " : ""}can't see the exact address yet.`, link: editUrl(b.listing)
});

/**
 * Saves what the host wrote, and tells the guests who can see what changed. told: how many.
 * @param {any} listing @param {Record<string, string>} value @param {Date} [now] @returns {Promise<{ changed: boolean, told: number }>}
 */
async function save(listing, value, now = new Date()) {
    const old = await read(listing._id), next = Object.fromEntries([...PLACE, ...ENTRY].map(k => [k, value[k] || ""]));
    const differs = (/** @type {string[]} */ keys) => keys.some(k => ((old && old[k]) || "") !== next[k]);
    const part = differs(PLACE) ? "place" : differs(ENTRY) ? "entry" : "";
    if (!part) return { changed: false, told: 0 };
    await StayGuide.updateOne({ _id: listing._id }, { $set: { enc: encrypt(JSON.stringify(next)) } }, { upsert: true });

    const list = (await Booking.find({ listing: listing._id, status: "confirmed", checkOut: { $gte: pricing.todayIST(now) } })
        .select("code guest status checkIn checkOut snapshot").sort({ checkIn: 1 }).limit(MAX_TOLD).lean()).filter(b => windowOf(b, now)[part]);
    // The same text saved twice at once (a double click) is one message
    const stamp = hmac("stay-guide:" + JSON.stringify(next)).slice(0, 12) + Math.floor(now.getTime() / MAIL_GAP);
    if (list.length) await afterResponse("check-in details", () => tell(listing._id, list, part === "place" ? (old ? "moved" : "address") : "entry", stamp, now));
    return { changed: true, told: new Set(list.map(b => String(b.guest))).size };
}

/** @type {Record<string, { title: string, say: string }>} */
const NEWS = {
    address: { title: "The address of your stay is here", say: "your host added the exact address." },
    moved: { title: "The address of your stay changed", say: "your host changed the address or the map link. Please check it before you travel." },
    entry: { title: "New check-in details", say: "your host updated how you get in, the door code or the WiFi." }
};

// A bell for every guest first, then the emails (they take longer). Neither says what the address or the code is: the booking page always has the newest.
/** @param {any} listingId @param {any[]} list @param {string} what @param {string} stamp @param {Date} now */
async function tell(listingId, list, what, stamp, now) {
    const at = what === "entry" ? "mailedAt.entry" : "mailedAt.place", { title, say } = NEWS[what];
    const fail = (/** @type {any} */ e) => console.error("[check-in details]", e.message);
    for (const b of list) await notify(b.guest, `booking:${b._id}:guide:${stamp}`, { kind: "booking", title, body: `${b.code}: ${say}`, link: `/bookings/${b._id}#arrive` }).catch(fail);
    const mine = await StayGuide.updateOne({ _id: listingId, $or: [{ [at]: null }, { [at]: { $lte: new Date(now.getTime() - MAIL_GAP) } }] }, { $set: { [at]: now } });
    if (!mine.modifiedCount) return;
    const users = new Map((await User.find({ _id: { $in: list.map(b => b.guest) } }).select("username email").lean()).map(u => [String(u._id), u]));
    for (let i = 0; i < list.length; i += 3) await Promise.all(list.slice(i, i + 3).map(b => {
        const u = users.get(String(b.guest));
        return u && u.email ? sendMail({ to: u.email, ...templates.stayGuide(u, b, what, `${baseUrl()}/bookings/${b._id}#arrive`) }) : null;
    }));
}

module.exports = { ENTRY_HOURS, read, added, save, remove, windowOf, forBooking, preview, placeOf, askHost, editUrl };
