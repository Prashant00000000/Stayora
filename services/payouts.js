// @ts-check
// Host payouts: what Stayora owes a host for finished stays, and what was sent.
//
//  * A stay is ready the day after its checkout: from then on nothing about it can change any more.
//  * Stayora never moves money here. An admin starts a payout (that reserves the stays and shows where the money goes),
//    makes the transfer in the bank or UPI app, and writes its reference. Two admins can't pay the same stay:
//    a stay can be in one started or sent payout only (unique index, Models/payout.js).
//  * Test payments and real money never mix. A payout for stays that were paid with test payments is a test payout.
//  * The host's bank details are encrypted (User.payout.enc). Pages show the last digits; the full details are only
//    shown to the admin while a payout is started.
const crypto = require("crypto");
const Booking = require("../Models/booking.js");
const Payment = require("../Models/payment.js");
const Payout = /** @type {any} */ (require("../Models/payout.js"));
const User = require("../Models/user.js");
const SupportTicket = /** @type {any} */ (require("../Models/supportTicket.js"));
const Expresserror = require("../utils/ExpressError.js");
const pricing = require("../utils/pricing.js");
const { encrypt, decrypt } = require("../utils/crypto.js");
const { sendMail, templates } = require("../utils/mailer.js");
const { notify } = require("./notify.js");
const { EARNING, HOST_SHARE } = require("./hostMoney.js");

const WAIT_MS = 24 * 3600 * 1000;      // real money waits this long after the host changed the bank details
const MAX_STAYS = 200;                 // in one payout, oldest first
const DETAILS = "payout.method payout.name payout.hint payout.at +payout.enc";

const inr = (/** @type {number} */ n) => "₹" + Number(n || 0).toLocaleString("en-IN");
const baseUrl = () => (process.env.BASE_URL || "http://localhost:3000").replace(/\/$/, "");
const sum = (/** @type {any[]} */ list) => list.reduce((n, x) => n + x.amount, 0);

// ---------- what is owed ----------

/**
 * Bookings that earn the host something and are in no started or sent payout: { host, code, title, checkIn, checkOut, amount, test, check }.
 *   test:  paid with a test payment (or a sample stay): never real money
 *   check: real money, but the payment itself needs an admin first (Admin > Operations), so it isn't paid out yet
 * @param {any} match @returns {any[]}
 */
const unpaid = (match) => [
    { $match: { ...EARNING, ...match } },
    { $lookup: { from: Payout.collection.name, localField: "_id", foreignField: "stays.booking", pipeline: [{ $match: { status: { $in: Payout.LIVE } } }, { $project: { _id: 1 } }], as: "out" } },
    { $match: { out: { $size: 0 } } },
    { $lookup: { from: Payment.collection.name, localField: "payment", foreignField: "_id", pipeline: [{ $project: { test: 1, status: 1, "recon.state": 1 } }], as: "pay" } },
    { $set: { pay: { $first: "$pay" }, amount: HOST_SHARE } },
    { $match: { amount: { $gt: 0 } } },
    { $set: { test: { $or: [{ $eq: ["$demo", true] }, { $ne: ["$pay.test", false] }] } } },
    { $project: { host: 1, code: 1, title: "$snapshot.title", checkIn: 1, checkOut: 1, amount: 1, test: 1,
        check: { $and: [{ $not: ["$test"] }, { $or: [{ $not: [{ $in: ["$pay.status", ["paid", "partial_refund"]] }] }, { $eq: ["$pay.recon.state", "discrepancy"] }] }] } } }
];
const over = () => ({ checkOut: { $lt: pricing.todayIST() } });

/** The stays that can be paid out to this host now, oldest first. @param {any} hostId @param {boolean} test @returns {Promise<any[]>} */
const ready = (hostId, test) => Booking.aggregate([...unpaid({ host: hostId, ...over() }), { $match: { test, check: false } }, { $sort: { checkOut: 1, _id: 1 } }, { $limit: MAX_STAYS }]);

/** For the host's page: the sums and the stays, real money and test money apart. @param {any} hostId */
async function forHost(hostId) {
    const [lines, sums, payouts] = await Promise.all([
        Booking.aggregate([...unpaid({ host: hostId }), { $sort: { checkOut: 1, _id: 1 } }]),
        Payout.aggregate([{ $match: { host: hostId, status: { $in: Payout.LIVE } } }, { $group: { _id: { test: "$test", status: "$status" }, amount: { $sum: "$amount" } } }]),
        Payout.find({ host: hostId, status: { $ne: "cancelled" } }).sort({ createdAt: -1 }).limit(50).lean()      // cancelled: nothing was ever sent, not the host's business
    ]);
    const today = pricing.todayIST();
    const side = (/** @type {boolean} */ test) => {
        const mine = lines.filter(x => x.test === test), done = mine.filter(x => x.checkOut < today), total = (/** @type {string} */ s) => (sums.find(x => x._id.test === test && x._id.status === s) || { amount: 0 }).amount;
        const stays = done.filter(x => !x.check), check = done.filter(x => x.check), soon = mine.filter(x => x.checkOut >= today);
        return { ready: sum(stays), stays, check: sum(check), soon: sum(soon), open: total("open"), sent: total("sent") };
    };
    const real = side(false), test = side(true), any = (/** @type {any} */ x) => x.ready + x.check + x.soon + x.open + x.sent > 0;
    return { real, test, hasReal: any(real), hasTest: any(test), payouts };
}

/** For Admin > Payouts: one row per host (real and test money apart), the longest waiting first. */
async function waiting() {
    const rows = await Booking.aggregate([
        ...unpaid({ host: { $ne: null }, ...over() }),
        { $group: { _id: { host: "$host", test: "$test", check: "$check" }, amount: { $sum: "$amount" }, stays: { $sum: 1 }, since: { $min: "$checkOut" } } },
        { $sort: { "_id.test": 1, since: 1, "_id.host": 1 } }, { $limit: 300 }
    ]);
    const hosts = new Map((await User.find({ _id: { $in: rows.map(r => r._id.host) } }).select("username name email disabled " + DETAILS).lean()).map(u => [String(u._id), u]));
    const back = await Payout.aggregate([{ $match: { host: { $in: [...hosts.values()].map(h => h._id) }, status: "returned" } }, { $group: { _id: { host: "$host", test: "$test" }, at: { $max: "$closedAt" } } }]);
    const opens = await Payout.find({ status: "open" }).select("host test").lean();
    return rows.map(r => {
        const host = hosts.get(String(r._id.host)) || null, same = (/** @type {any} */ h, /** @type {boolean} */ t) => String(h) === String(r._id.host) && t === r._id.test;
        return { host, hostId: r._id.host, test: r._id.test, check: r._id.check, amount: r.amount, stays: r.stays, since: r.since,
            open: opens.some((/** @type {any} */ p) => same(p.host, p.test)), returnedAt: (back.find((/** @type {any} */ x) => same(x._id.host, x._id.test)) || { at: null }).at };
    });
}

// ---------- where the money goes ----------

const mask = (/** @type {any} */ v) => v.method === "upi" ? v.upi.slice(0, 2) + "•••" + v.upi.slice(v.upi.indexOf("@")) : "••••" + v.account.slice(-4);

/** @param {any} user @param {{ method: string, name: string, upi?: string, account?: string, ifsc?: string }} v */
async function saveDetails(user, v) {
    const full = v.method === "upi" ? { upi: v.upi } : { account: v.account, ifsc: v.ifsc };
    const payout = { method: v.method, name: v.name, hint: mask(v), enc: encrypt(JSON.stringify(full)), at: new Date() };
    await User.updateOne({ _id: user._id }, { $set: { payout } });
    return payout;
}
const removeDetails = (/** @type {any} */ user) => User.updateOne({ _id: user._id }, { $unset: { payout: 1 } });

/** The full details, or null when they can't be read (the key was changed). @param {string} enc @returns {any} */
function open(enc) {
    try { return JSON.parse(decrypt(enc)); } catch (e) { return null; }
}

/** Why this host can't be paid now ("" when it can). @param {any} host @param {boolean} test @param {any} admin @param {Date | null} [returnedAt] */
function blocked(host, test, admin, returnedAt = null) {
    const d = host && host.payout;
    if (!host) return "This host's account no longer exists.";
    if (!d || !d.enc) return "This host hasn't said where to send the money yet.";
    if (!open(d.enc)) return "The saved bank details can't be read any more. Ask the host to enter them again.";
    if (returnedAt && returnedAt > d.at) return "The bank sent the last payout back. The host has to check the bank details first.";
    if (!test && String(host._id) === String(admin._id)) return "You can't pay yourself. Another admin has to do it.";
    if (!test && Date.now() - +new Date(d.at) < WAIT_MS) return "The host changed the bank details less than 24 hours ago. For safety, wait a day.";
    return "";
}

// ---------- paying ----------

/** Reserves everything that is ready for this host. Nothing is sent yet. @param {{ hostId: any, test: boolean, admin: any }} o */
async function start({ hostId, test, admin }) {
    const host = await User.findById(hostId).select("username name " + DETAILS).lean();
    const last = await Payout.findOne({ host: hostId, test, status: "returned" }).sort({ closedAt: -1 }).select("closedAt").lean();
    const no = blocked(host, test, admin, last && last.closedAt);
    if (no) throw new Expresserror(no, 409);
    await Payout.init();          // the unique index has to be there before the first payout
    const stays = await ready(host._id, test);
    if (!stays.length) throw new Expresserror("Nothing is ready for this host right now.", 409);
    const { method, name, hint, enc } = host.payout;
    try {
        return await Payout.create({
            code: "PO-" + crypto.randomBytes(4).toString("hex").toUpperCase(), host: host._id, hostName: host.name || host.username, test, amount: sum(stays),
            stays: stays.map(b => ({ booking: b._id, code: b.code, title: b.title, checkIn: b.checkIn, checkOut: b.checkOut, amount: b.amount })),
            to: { method, name, hint, enc }, startedBy: admin._id, startedName: admin.username
        });
    } catch (e) {
        if (/** @type {any} */ (e).code === 11000) throw new Expresserror("A payout for these stays has already been started.", 409);
        throw e;
    }
}

/** One step of a payout. Only from the status it must be in, so two clicks or two admins do it once. @param {any} id @param {string} from @param {any} set @returns {Promise<any>} */
async function step(id, from, set) {
    const p = await Payout.findOneAndUpdate({ _id: id, status: from }, { $set: set, $unset: { "to.enc": 1 } }, { returnDocument: "after" }).lean();
    if (p) return p;
    throw new Expresserror(await Payout.exists({ _id: id }) ? "Someone has already done this. Look at the payout again." : "Payout not found", await Payout.exists({ _id: id }) ? 409 : 404);
}

/** The transfer was made. @param {{ id: any, admin: any, reference?: string }} o */
async function sent({ id, admin, reference }) {
    const p = await Payout.findById(id).lean();
    if (!p) throw new Expresserror("Payout not found", 404);
    if (!p.test && String(p.host) === String(admin._id)) throw new Expresserror("You can't pay yourself. Another admin has to do it.", 409);
    if (!p.test && !reference) throw new Expresserror("Write the reference of the transfer.", 400);
    let done;
    try { done = await step(id, "open", { status: "sent", reference: p.test ? "TEST-" + p.code : reference, sentAt: new Date(), sentBy: admin._id, sentName: admin.username }); }
    catch (e) {
        if (/** @type {any} */ (e).code === 11000) throw new Expresserror("This reference is already on another payout. Check the number.", 409);
        throw e;
    }
    await tell(done, "sent");
    return done;
}

/** Nothing was sent: the stays are free again. @param {{ id: any, admin: any, note?: string }} o */
const cancel = ({ id, admin, note = "" }) => step(id, "open", { status: "cancelled", note, closedAt: new Date(), closedBy: admin._id, closedName: admin.username });

/** The bank sent the money back. The host has to look at the bank details before the next try. @param {{ id: any, admin: any, note: string }} o */
async function returned({ id, admin, note }) {
    const p = await step(id, "sent", { status: "returned", note, closedAt: new Date(), closedBy: admin._id, closedName: admin.username });
    await tell(p, "returned");
    return p;
}

// ---------- messages ----------

const place = (/** @type {any} */ to) => to && to.method === "upi" ? `UPI ID ${to.hint}` : `bank account ${to && to.hint || ""}`;

/** Bell and email, once per step. Never fails the payout. @param {any} p @param {"sent" | "returned"} what */
async function tell(p, what) {
    try {
        const title = what === "returned" ? "Your payout came back" : p.test ? "Test payout recorded" : "Payout sent";
        const body = what === "returned" ? `${inr(p.amount)} did not arrive. Please check your bank details.` : p.test ? `${inr(p.amount)} for ${p.stays.length} stay${p.stays.length === 1 ? "" : "s"}. Test mode: no real money was sent.` : `${inr(p.amount)} to your ${place(p.to)}. Reference ${p.reference}.`;
        if (!await notify(p.host, `payout:${p._id}:${what}`, { kind: "payment", title, body, link: "/host/payouts" })) return;
        const host = await User.findById(p.host).select("username email").lean();
        if (host) await sendMail({ to: host.email, ...templates[what === "sent" ? "payoutSent" : "payoutReturned"](host, p, place(p.to), baseUrl() + "/host/payouts") });
    } catch (e) { console.error("[payout]", /** @type {any} */ (e).message); }
}

/** Asks a host for the bank details: bell and email, at most once a month. False when they were asked already. @param {any} hostId */
async function ask(hostId) {
    const host = await User.findById(hostId).select("username email").lean();
    if (!host) throw new Expresserror("This host's account no longer exists.", 404);
    const month = pricing.toISO(pricing.todayIST()).slice(0, 7);
    if (!await notify(host._id, `payout-ask:${month}`, { kind: "payment", title: "Where should we send your money?", body: "Guests have stayed at your place. Add your UPI ID or bank account to get paid.", link: "/host/payouts" })) return false;
    await sendMail({ to: host.email, ...templates.payoutAsk(host, baseUrl() + "/host/payouts") }).catch(e => console.error("[payout]", e.message));
    return true;
}

// ---------- for other pages ----------

/** The payout a booking is in (for the host's booking page), or null. @param {any} bookingId */
const ofBooking = (bookingId) => Payout.findOne({ "stays.booking": bookingId, status: { $in: Payout.LIVE } }).select("code status sentAt test").lean();

/** Booking id -> the payout that was sent for it (CSV). @param {any} hostId */
async function sentFor(hostId) {
    const list = await Payout.find({ host: hostId, status: "sent" }).select("code sentAt test stays.booking").lean();
    return new Map(list.flatMap((/** @type {any} */ p) => p.stays.map((/** @type {any} */ s) => [String(s.booking), p])));
}

/** Open support requests about these bookings: an admin should read them before sending money. @param {any[]} bookingIds */
const tickets = (bookingIds) => SupportTicket.find({ booking: { $in: bookingIds }, status: { $in: SupportTicket.ACTIVE } }).select("booking ref category").lean();

/** Money that is still on its way to this user: real money of any stay, and every started payout. @param {any} uid */
async function owed(uid) {
    const [lines, started] = await Promise.all([Booking.aggregate([...unpaid({ host: uid }), { $match: { test: false } }]), Payout.countDocuments({ host: uid, status: "open" })]);
    return { amount: sum(lines), started };
}

module.exports = { WAIT_MS, ready, forHost, waiting, mask, saveDetails, removeDetails, open, blocked, start, sent, cancel, returned, ask, place, ofBooking, sentFor, tickets, owed };
