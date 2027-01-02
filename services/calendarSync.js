// @ts-check
// Calendar sync with other booking sites through iCal links, in both directions:
//   in   the host gives the calendar link of Airbnb, Booking.com ...; its taken nights are closed here (BookingNight with a
//        source), and open again when they are free there. Read again about every half hour (/internal/cron, alerts.runAll)
//   out  every listing has a secret link with the nights that are taken on Stayora: no names, no codes, no prices.
//        Nights that came in from another site are left out. Otherwise two sites would keep telling each other that a night is
//        taken, long after the guest cancelled
// A booking always wins: the unique index on listing + night decides, and a guest's night is never changed from here.
const BookingNight = require("../Models/bookingNight.js");
const Booking = require("../Models/booking.js");
const Listing = require("../Models/listing.js");
const User = require("../Models/user.js");
const CalendarSync = /** @type {any} */ (require("../Models/calendarSync.js"));
const pricing = require("../utils/pricing.js");
const ical = require("../utils/ical.js");
const safeFetch = require("../utils/safeFetch.js");
const { encrypt, decrypt, hmac, safeEqual } = require("../utils/crypto.js");
const { sendMail, templates } = require("../utils/mailer.js");
const { notify } = require("./notify.js");
const { clearStaleHolds } = require("./bookingService.js");

const MAX_LINKS = 5;
const EVERY = 25 * 60 * 1000;                   // the scheduler comes every 15 minutes, so this is every half hour
const SLOWEST = 12 * 3600 * 1000;               // a link that keeps failing is tried less and less often
const WARN_AFTER = 24 * 3600 * 1000;
const net = { getText: safeFetch.getText };     // tests put their own in here

const SITES = /** @type {[RegExp, string][]} */ ([[/(^|\.)airbnb\./, "Airbnb"], [/(^|\.)booking\.com$/, "Booking.com"], [/(^|\.)(vrbo|homeaway)\./, "Vrbo"], [/(^|\.)agoda\.com$/, "Agoda"], [/(^|\.)tripadvisor\./, "Tripadvisor"], [/(^|\.)makemytrip\.com$/, "MakeMyTrip"], [/(^|\.)google\.com$/, "Google Calendar"], [/(^|\.)icloud\.com$/, "Apple Calendar"], [/(^|\.)(outlook|office365|live)\.com$/, "Outlook"]]);
const nameOf = (/** @type {string} */ host) => (SITES.find(([re]) => re.test(host)) || [0, host.replace(/^www\./, "").slice(0, 40)])[1];
const pageUrl = (/** @type {any} */ listingId) => `/host/listings/${listingId}/calendar-sync`;
const baseUrl = () => (process.env.BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const isDup = (/** @type {any} */ e) => !!e && e.code === 11000;

/** Taken nights of a calendar, from today to the last night that can be booked. Our own events are left out. @param {{ start: Date, end: Date, uid: string }[]} events @param {Date} now */
function nightsOf(events, now) {
    const today = pricing.todayIST(now), last = pricing.addDays(today, pricing.RULES.MAX_ADVANCE_DAYS + pricing.RULES.MAX_NIGHTS), out = new Set();
    for (const e of events) for (let d = e.start < today ? today : e.start; d < e.end && d < last; d = pricing.addDays(d, 1)) out.add(pricing.toISO(d));
    return [...out].sort();
}

/** @param {string} address @returns {Promise<{ events: any[], repeats: boolean }>} */
async function load(address) {
    const cal = ical.parse(await net.getText(address));
    if (!cal) throw new Error("not a calendar");
    return { ...cal, events: cal.events.filter(e => !e.uid.endsWith("@stayora")) };
}

/**
 * Makes the closed nights of a listing match its calendars. Nights the host closed by hand and nights of guests stay as they are.
 * @param {any} listingId @param {Date} [now]
 */
async function apply(listingId, now = new Date()) {
    for (let round = 0; round < 4; round++) {
        const doc = await CalendarSync.findById(listingId).lean(), links = (doc && doc.links) || [], today = pricing.todayIST(now), want = new Map();
        for (const l of links) for (const n of l.nights) if (!want.has(n) && n >= pricing.toISO(today)) want.set(n, l._id);
        const dates = [...want.keys()].map(n => /** @type {Date} */ (pricing.parseISODate(n)));
        if (dates.length) await clearStaleHolds(listingId, dates);
        const rows = await BookingNight.find({ listing: listingId, night: { $gte: today } }).lean(), have = new Map(rows.map(r => [pricing.toISO(r.night), r]));
        /** @type {any[]} */ const ops = [];
        for (const r of rows) {
            if (!r.source) continue;
            const to = want.get(pricing.toISO(r.night)), same = { _id: r._id, source: r.source };
            if (!to) ops.push({ deleteOne: { filter: same } });
            else if (String(to) !== String(r.source)) ops.push({ updateOne: { filter: same, update: { $set: { source: to } } } });
        }
        if (want.size && await Listing.exists({ _id: listingId })) for (const [n, source] of want) {
            if (!have.has(n)) { const night = pricing.parseISODate(n); ops.push({ updateOne: { filter: { listing: listingId, night }, update: { $setOnInsert: { listing: listingId, night, blocked: true, source } }, upsert: true } }); }
        }
        if (ops.length) await BookingNight.bulkWrite(ops, { ordered: false }).catch(e => { if (!isDup(e)) throw e; });   // a guest was faster
        const after = await CalendarSync.findById(listingId).select("rev").lean();
        if (((after && after.rev) || 0) === ((doc && doc.rev) || 0)) return;      // otherwise another calendar changed meanwhile: once more
    }
}

// The same nights are booked here and there. Most sites only send "not available", also for nights they learned from us, so an
// entry like that which covers a whole stay says nothing. Anything else may be two guests for one bed.
/** @param {any} listingId @param {string} name @param {any[]} events @param {Date} now */
async function clashes(listingId, name, events, now) {
    const list = await Booking.find({ listing: listingId, status: "confirmed", checkOut: { $gt: pricing.todayIST(now) } }).select("code host checkIn checkOut snapshot").limit(300).lean();
    for (const b of list) {
        const hit = events.some(e => e.start < b.checkOut && e.end > b.checkIn && !(/not available|unavailable|blocked|closed/i.test(e.summary) && e.start <= b.checkIn && e.end >= b.checkOut));
        if (!hit || !await notify(b.host, `booking:${b._id}:twice`, { kind: "booking", title: "These nights may be booked twice", body: `${b.code}: ${name} also has a booking on these nights. Please check both calendars now.`, link: `/bookings/${b._id}` })) continue;
        const host = await User.findById(b.host).select("email username").lean();
        if (host && host.email) await sendMail({ to: host.email, ...templates.calendarClash(host, b, name, `${baseUrl()}/bookings/${b._id}`) });
    }
}

/** Reads one calendar and closes or opens nights. An error changes nothing: the nights we know about stay closed. @param {any} doc @param {any} link @param {Date} now @returns {Promise<boolean>} */
async function readLink(doc, link, now) {
    const at = { _id: doc._id, "links._id": link._id };
    let cal;
    try { cal = await load(decrypt(link.enc)); } catch (e) {
        const fails = (link.fails || 0) + 1;
        console.warn(`[calendar] ${link.name}: ${e.message}`);
        await CalendarSync.updateOne(at, { $set: { "links.$.fails": fails, "links.$.dueAt": new Date(now.getTime() + Math.min(SLOWEST, EVERY * 2 ** Math.min(fails - 1, 8))) } });
        if (link.okAt && now.getTime() - new Date(link.okAt).getTime() > WARN_AFTER) {
            const l = await Listing.findById(doc._id).select("owner title").lean();
            if (l && l.owner) await notify(l.owner, `calendar:${link._id}:${+new Date(link.okAt)}`, { kind: "booking", title: "A calendar can't be read", body: `${link.name}: we haven't reached this calendar for a day. New bookings there don't close nights here.`, link: pageUrl(doc._id) });
        }
        return false;
    }
    const r = await CalendarSync.updateOne(at, { $set: { "links.$.nights": nightsOf(cal.events, now), "links.$.repeats": cal.repeats, "links.$.fails": 0, "links.$.okAt": now, "links.$.dueAt": new Date(now.getTime() + EVERY) }, $inc: { rev: 1 } });
    if (!r.matchedCount) return false;          // removed while we were reading
    await apply(doc._id, now);
    await clashes(doc._id, link.name, cal.events, now);
    return true;
}

/** Adds the calendar of another site. It is read first, so a wrong link is noticed right away. @param {any} listing @param {string} text @param {string} own our own host name @param {Date} [now] @returns {Promise<{ error?: string, name?: string, nights?: number }>} */
async function add(listing, text, own = "", now = new Date()) {
    const u = safeFetch.safeUrl(text);
    if (!u) return { error: "That doesn't look like a calendar link. It starts with https:// and often ends with .ics" };
    const ours = [own, baseUrl()].map(x => { try { return new URL(x).hostname; } catch (e) { return x; } });
    if (ours.includes(u.hostname)) return { error: "This is a Stayora link. Here we need the link from the other site" };
    const hash = hmac("calendar-link:" + u.href), doc = await CalendarSync.findById(listing._id).select("+links.hash").lean(), links = (doc && doc.links) || [];
    if (links.some((/** @type {any} */ l) => l.hash === hash)) return { error: "This calendar is already connected" };
    if (links.length >= MAX_LINKS) return { error: `You can connect at most ${MAX_LINKS} calendars to one listing` };
    let cal;
    try { cal = await load(u.href); } catch (e) {
        console.warn("[calendar] new link:", e.message);
        return { error: "We couldn't read a calendar at that link. Please copy it again from the other site" };
    }
    const name = nameOf(u.hostname), nights = nightsOf(cal.events, now);
    await CalendarSync.updateOne({ _id: listing._id }, { $setOnInsert: { v: 0 } }, { upsert: true }).catch((/** @type {any} */ e) => { if (!isDup(e)) throw e; });
    const r = await CalendarSync.updateOne({ _id: listing._id, "links.hash": { $ne: hash }, [`links.${MAX_LINKS - 1}`]: { $exists: false } },
        { $push: { links: { name, enc: encrypt(u.href), hash, nights, repeats: cal.repeats, fails: 0, okAt: now, dueAt: new Date(now.getTime() + EVERY) } }, $inc: { rev: 1 } });
    if (r.modifiedCount) { await apply(listing._id, now); await clashes(listing._id, name, cal.events, now); }
    return { name, nights: nights.length };
}

/** @param {any} listingId @param {string} linkId */
async function removeLink(listingId, linkId) {
    const r = await CalendarSync.updateOne({ _id: listingId, "links._id": linkId }, { $pull: { links: { _id: linkId } }, $inc: { rev: 1 } });
    await apply(listingId);
    return r.modifiedCount > 0;
}

/** "Sync now": every calendar of one listing. How many could not be read. @param {any} listingId @param {Date} [now] */
async function syncNow(listingId, now = new Date()) {
    const doc = await CalendarSync.findById(listingId).select("+links.enc").lean(); let bad = 0;
    for (const l of (doc && doc.links) || []) if (!await readLink(doc, l, now)) bad++;
    return bad;
}

/** Called by the scheduler: the calendars that are due. Each is claimed first, so two schedulers don't read the same one. @param {Date} [now] @param {number} [budget] stop starting new ones after this many ms */
async function runDue(now = new Date(), budget = 9000) {
    const until = Date.now() + budget, docs = await CalendarSync.find({ "links.dueAt": { $lte: now } }).select("+links.enc").sort({ "links.dueAt": 1 }).limit(60).lean(); let done = 0;
    const worker = async () => {
        for (let doc; Date.now() < until && (doc = docs.shift());) for (const l of doc.links) {
            if (!l.dueAt || new Date(l.dueAt) > now || Date.now() >= until) continue;
            const mine = await CalendarSync.updateOne({ _id: doc._id, links: { $elemMatch: { _id: l._id, dueAt: { $lte: now } } } }, { $set: { "links.$.dueAt": new Date(now.getTime() + EVERY) } });
            if (!mine.modifiedCount) continue;
            try { if (await readLink(doc, l, now)) done++; } catch (e) { console.error("[calendar]", e.message); }
        }
    };
    await Promise.all(Array.from({ length: 5 }, worker));
    return done;
}

// ---------- Stayora's own calendar ----------
const signOf = (/** @type {any} */ id, /** @type {number} */ v) => hmac(`calendar-out:${id}:${v}`).slice(0, 32);

/** What the host's page shows. @param {any} listingId @param {string} base */
async function view(listingId, base) {
    const doc = await CalendarSync.findById(listingId).lean(), today = pricing.toISO(pricing.todayIST());
    return {
        out: `${base}/calendar/${listingId}-${signOf(listingId, (doc && doc.v) || 0)}.ics`, readAt: doc && doc.readAt, full: !!doc && doc.links.length >= MAX_LINKS,
        links: ((doc && doc.links) || []).map((/** @type {any} */ l) => ({ id: String(l._id), name: l.name, nights: l.nights.filter((/** @type {string} */ n) => n >= today).length, okAt: l.okAt, bad: l.fails > 0, repeats: !!l.repeats }))
    };
}

/** A new link; the old one stops working. @param {any} listingId */
const renew = (listingId) => CalendarSync.updateOne({ _id: listingId }, { $inc: { v: 1 }, $unset: { readAt: 1 } }, { upsert: true });

/** The .ics file behind such a link, or null. @param {string} file @param {Date} [now] @returns {Promise<string | null>} */
async function feed(file, now = new Date()) {
    const m = /^([a-f0-9]{24})-([a-f0-9]{32})\.ics$/.exec(file);
    if (!m) return null;
    const id = m[1], doc = await CalendarSync.findById(id).select("v").lean();
    if (!safeEqual(m[2], signOf(id, (doc && doc.v) || 0))) return null;
    const listing = await Listing.findById(id).select("title").lean();
    if (!listing) return null;
    const rows = await BookingNight.find({ listing: id, source: null, expireAt: null, night: { $gte: pricing.addDays(pricing.todayIST(now), -7) } }).sort({ night: 1 }).lean();
    /** @type {{ start: Date, end: Date, by: string }[]} */ const runs = [];
    for (const r of rows) {
        const last = runs[runs.length - 1], by = String(r.booking || "");
        if (last && last.by === by && +last.end === +r.night) last.end = pricing.addDays(r.night, 1); else runs.push({ start: r.night, end: pricing.addDays(r.night, 1), by });
    }
    if (doc) await CalendarSync.updateOne({ _id: id }, { $set: { readAt: now } }); else await CalendarSync.updateOne({ _id: id }, { $set: { readAt: now }, $setOnInsert: { v: 0 } }, { upsert: true }).catch((/** @type {any} */ e) => { if (!isDup(e)) throw e; });
    return ical.build("Stayora: " + listing.title, runs.map(r => ({ start: r.start, end: r.end, uid: hmac("calendar-event:" + (r.by || id + pricing.toISO(r.start))).slice(0, 24) + "@stayora", summary: r.by ? "Stayora (Booked)" : "Stayora (Not available)" })), now);
}

const remove = (/** @type {any} */ listingId) => CalendarSync.deleteOne({ _id: listingId });
/** Names of the calendars, for the host's calendar page. @param {any} listingId @returns {Promise<Map<string, string>>} */
const names = async (listingId) => { const doc = await CalendarSync.findById(listingId).select("links._id links.name").lean(); return new Map(((doc && doc.links) || []).map((/** @type {any} */ l) => [String(l._id), l.name])); };

module.exports = { MAX_LINKS, net, add, removeLink, syncNow, runDue, apply, view, renew, feed, remove, names, pageUrl };
