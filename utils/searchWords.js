// The search box, word by word. "goa beach" means a place where every word fits somewhere: in the title or the
// address, as the kind of stay (Beach) or as something the place offers (pool, wifi). The words may come in any order.
const { CATEGORIES, AMENITIES } = require("./constants.js");

const escRx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const MAX_WORDS = 8;

// Words that say nothing about which place is meant. Dropped only when other words are left.
const FILLER = new Set(["a", "an", "the", "in", "at", "on", "of", "for", "with", "near", "and", "to", "stay", "stays", "place", "places",
    "hotel", "hotels", "room", "rooms", "mein", "me", "ka", "ki", "ke"]);

// villas -> villa, beaches -> beach
const stem = (w) => w.length > 4 && /(ch|sh|x)es$/.test(w) ? w.slice(0, -2) : w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w;

const KIND = new Map();
for (const c of CATEGORIES) for (const w of [c.key, ...c.label.toLowerCase().split(/\s+/)]) if (!FILLER.has(w)) KIND.set(stem(w), c.key);

const OFFER = new Map(AMENITIES.map(a => [stem(a.key), a.key]));
for (const [w, key] of [["wi-fi", "wifi"], ["internet", "wifi"], ["swimming", "pool"], ["pet", "pets"], ["pet-friendly", "pets"], ["laundry", "washer"]]) OFFER.set(w, key);

function wordsOf(q) {
    const all = [...new Set(String(q || "").toLowerCase().split(/[\s,]+/).map(w => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu, "")).filter(Boolean))].slice(0, MAX_WORDS);
    const useful = all.filter(w => !FILLER.has(w));
    return useful.length ? useful : all;
}

// One or two letters ("ac", "tv") must be a whole word, otherwise "ac" would find every beach
const wordRx = (w) => new RegExp(/^[a-z0-9]{1,2}$/.test(w) ? `\\b${w}\\b` : escRx(stem(w)), "i");

/** MongoDB conditions for the search text, one per word (all of them must fit). */
function wordConditions(q) {
    return wordsOf(q).map(w => {
        const rx = wordRx(w), kind = KIND.get(stem(w)), offer = OFFER.get(w) || OFFER.get(stem(w));
        /** @type {Record<string, any>[]} */
        const or = [{ title: rx }, { location: rx }, { country: rx }];
        if (kind) or.push({ category: kind });
        if (offer) or.push({ amenities: offer });
        return { $or: or };
    });
}

module.exports = { wordsOf, wordRx, wordConditions, escRx };
