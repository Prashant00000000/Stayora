// Har page ke upar dikhne wale admin announcements: kaun sa sandesh is user ko dikhe.
// Active announcements 30 second cache hote hain (lakh users = phir bhi har 30s mein ek hi query).
const Announcement = require("../Models/announcement.js");
const { cached } = require("../utils/cache.js");

const MAX_SHOWN = 2;
const MAX_DISMISSED = 30;

const loadActive = () => cached("announcements:active", 30 * 1000,
    () => Announcement.find({ active: true, endsAt: { $gt: new Date() } }).sort({ createdAt: -1 }).limit(10).lean());

// Listing / Booking models bahar se aate hain (circular require se bachne ke liye)
async function forRequest(req, { Listing, Booking }) {
    const now = Date.now();
    const dismissed = new Set((req.session && req.session.dismissedAnn) || []);
    const list = (await loadActive()).filter(a => new Date(a.endsAt).getTime() > now && !dismissed.has(String(a._id)));
    if (!list.length) return [];
    const u = req.user;
    let isHost, isGuest;
    const out = [];
    for (const a of list) {
        if (out.length >= MAX_SHOWN) break;
        if (a.audience === "all") { out.push(a); continue; }
        if (!u) continue;
        if (a.audience === "users") { out.push(a); continue; }
        if (a.audience === "hosts") {
            if (isHost === undefined) isHost = !!(await Listing.exists({ owner: u._id }));
            if (isHost) out.push(a);
        } else if (a.audience === "guests") {
            if (isGuest === undefined) isGuest = !!(await Booking.exists({ guest: u._id, status: { $in: ["confirmed", "cancelled"] } }));
            if (isGuest) out.push(a);
        }
    }
    return out;
}

function dismiss(req, id) {
    const list = (req.session.dismissedAnn || []).filter(x => x !== id);
    list.push(id);
    req.session.dismissedAnn = list.slice(-MAX_DISMISSED);
}

module.exports = { forRequest, dismiss };
