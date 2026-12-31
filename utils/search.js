// Search ke filters ek jagah: /listings page, saved searches aur map teeno yahi use karte hain.
// Sirf string / number values filter mein jaati hain (q[$ne]=... jaisi NoSQL injection nahi chalti).
const { CATEGORY_KEYS, CATEGORIES, AMENITY_KEYS, AMENITIES } = require("./constants.js");
const { wordConditions, escRx } = require("./searchWords.js");

const text = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const intOrNull = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) && n >= 0 ? n : null; };
// "pool,wifi" (a link) or ["pool", "wifi"] (ticked boxes): only amenities we know, each once, always in the same order
function amenityList(v) {
    const got = new Set((Array.isArray(v) ? v : [v]).flatMap(x => typeof x === "string" ? x.split(",") : []));
    return AMENITY_KEYS.filter(k => got.has(k));
}

// "south,west,north,east" (map ka dikhne wala hissa)
function parseBbox(v) {
    if (typeof v !== "string") return null;
    const p = v.split(",").map(Number);
    if (p.length !== 4 || !p.every(Number.isFinite)) return null;
    const [s, w, n, e] = p;
    if (s < -90 || n > 90 || s >= n || w < -180 || e > 180 || w >= e) return null;
    return { s, w, n, e };
}

function parseSearch(query = {}) {
    const min = intOrNull(query.min), max = intOrNull(query.max), guests = intOrNull(query.guests);
    return {
        q: text(query.q, 80),
        category: CATEGORY_KEYS.includes(query.category) ? query.category : "",
        min, max,
        guests: guests && guests <= 20 ? guests : null,
        amenities: amenityList(query.amenities),
        sort: ["price_asc", "price_desc"].includes(query.sort) ? query.sort : "new",
        page: Math.min(500, Math.max(1, parseInt(query.page, 10) || 1)),
        bbox: parseBbox(query.bbox)
    };
}

function toFilter(s) {
    const f = {};
    const words = s.q ? wordConditions(s.q) : [];
    if (words.length) f.$and = words;
    if (s.category) f.category = s.category;
    if (s.min !== null || s.max !== null) {
        f.price = {};
        if (s.min !== null) f.price.$gte = s.min;
        if (s.max !== null) f.price.$lte = s.max;
    }
    if (s.guests) f.guests = { $gte: s.guests };
    if (s.amenities && s.amenities.length) f.amenities = { $all: s.amenities };
    if (s.bbox) { f.lat = { $gte: s.bbox.s, $lte: s.bbox.n }; f.lng = { $gte: s.bbox.w, $lte: s.bbox.e }; }
    return f;
}

// Saved search ke liye chhota naam: "Goa · Villa · ₹2,000-₹5,000 · 4 guests"
function describe(s) {
    const parts = [];
    if (s.q) parts.push(s.q);
    if (s.category) { const c = CATEGORIES.find(x => x.key === s.category); parts.push(c ? c.label : s.category); }
    const inr = (n) => "₹" + Number(n).toLocaleString("en-IN");
    if (s.min !== null && s.max !== null) parts.push(`${inr(s.min)}-${inr(s.max)}`);
    else if (s.min !== null) parts.push(`from ${inr(s.min)}`);
    else if (s.max !== null) parts.push(`up to ${inr(s.max)}`);
    if (s.guests) parts.push(`${s.guests} guest${s.guests > 1 ? "s" : ""}`);
    for (const k of s.amenities || []) parts.push(AMENITIES.find(a => a.key === k).label);
    if (s.bbox) parts.push("map area");
    return parts.join(" · ") || "All stays";
}

// Saved search ke params se /listings ka link
function toQueryString(s) {
    const u = new URLSearchParams();
    if (s.q) u.set("q", s.q);
    if (s.category) u.set("category", s.category);
    if (s.min !== null && s.min !== undefined) u.set("min", s.min);
    if (s.max !== null && s.max !== undefined) u.set("max", s.max);
    if (s.guests) u.set("guests", s.guests);
    if (s.amenities && s.amenities.length) u.set("amenities", s.amenities.join(","));
    if (s.bbox) u.set("bbox", [s.bbox.s, s.bbox.w, s.bbox.n, s.bbox.e].join(","));
    return u.toString();
}

module.exports = { parseSearch, toFilter, describe, toQueryString, parseBbox, escRx };
