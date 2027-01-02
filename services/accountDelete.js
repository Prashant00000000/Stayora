// "Delete my account" (routes/accountDelete.js).
//  * blockers(): what must be finished first. Nobody loses a trip, a guest or a refund because an account disappears.
//  * remove(): deletes the account and personal data. Booking and payment records stay (the other side, refunds and
//    invoices need them) but without the email and note, and without the name unless real money was paid.
const mongoose = require("mongoose");
const User = require("../Models/user.js");
const Listing = require("../Models/listing.js");
const Booking = require("../Models/booking.js");
const Payment = require("../Models/payment.js");
const RefundApproval = require("../Models/refundApproval.js");
const RefundPart = require("../Models/refundPart.js");
const Review = require("../Models/reviews.js");
const Message = require("../Models/message.js");
const Question = require("../Models/question.js");
const PushDevice = require("../Models/pushDevice.js");
const Payout = require("../Models/payout.js");
const payouts = require("./payouts.js");
const SharedList = require("../Models/sharedList.js");
const Notification = require("../Models/notification.js");
const SavedSearch = require("../Models/savedSearch.js");
const SupportTicket = require("../Models/supportTicket.js");
const ContactMessage = require("../Models/contact.js");
const Passkey = require("../Models/passkey.js");
const LoginSession = require("../Models/loginSession.js");
const pricing = require("../utils/pricing.js");
const { clearCache } = require("../utils/cache.js");
const { removeStored } = require("../utils/storage.js");
const { afterResponse } = require("../utils/afterResponse.js");
const { deleteListing } = require("./listingDelete.js");

const GONE = "Deleted user";
const DAY = 24 * 3600 * 1000;
// A refund in one of these states still has a step to go
const REFUND_OPEN = ["requested", "pending", "initiated", "processing", "failed", "attention"];

/** Reasons this account can't be deleted now: [{ text, link, label }], empty when it can. */
async function blockers(user) {
    const uid = user._id, now = new Date(), today = pricing.todayIST();
    const mine = await Booking.find({ guest: uid }).select("_id").lean(), ids = mine.map(b => b._id);
    const [trips, stays, holds, hostHolds, refunds, parts, approvals, payments, owed] = await Promise.all([
        Booking.countDocuments({ guest: uid, status: "confirmed", checkOut: { $gt: today } }),
        Booking.countDocuments({ host: uid, status: "confirmed", checkOut: { $gt: today } }),
        Booking.countDocuments({ guest: uid, status: "pending_payment", holdExpiresAt: { $gt: now } }),
        Booking.countDocuments({ host: uid, status: "pending_payment", holdExpiresAt: { $gt: now } }),
        Booking.countDocuments({ guest: uid, "cancel.refundStatus": { $in: REFUND_OPEN } }),
        RefundPart.countDocuments({ user: uid, status: { $ne: "processed" } }),   // the other refunds (services/refundParts.js)
        RefundApproval.countDocuments({ booking: { $in: ids }, status: { $in: ["pending", "approved"] } }),
        // Online payments the bank may still answer: money can arrive a little after the page was closed
        Payment.countDocuments({ user: uid, $or: [
            { status: { $in: ["pending", "authorized"] } },
            { "recon.state": { $in: ["checking", "discrepancy"] } },
            { status: "paid", refundClaimedAt: { $exists: true } },
            { provider: "razorpay", status: { $in: ["created", "failed", "cancelled"] }, createdAt: { $gt: new Date(+now - DAY) } }
        ] }),
        payouts.owed(uid)
    ]);
    const s = (n, one, more) => n === 1 ? one : `${n} ${more}`;
    const out = [];
    if (user.role === "admin") out.push({ text: "This is an admin account. Another super admin has to remove its admin role first.", link: "/admin/roles", label: "Admin roles" });
    if (trips) out.push({ text: `You have ${s(trips, "an upcoming trip", "upcoming trips")}. Cancel or finish ${trips === 1 ? "it" : "them"} first.`, link: "/trips", label: "My trips" });
    if (stays) out.push({ text: `Guests have booked your place (${s(stays, "1 booking", "bookings")}). Host or cancel ${stays === 1 ? "it" : "them"} first.`, link: "/host", label: "Host dashboard" });
    if (holds) out.push({ text: "A booking is waiting for your payment. Cancel it, or wait 15 minutes until it ends.", link: "/trips", label: "My trips" });
    if (hostHolds) out.push({ text: "Someone is paying for your place right now. Try again in 15 minutes.", link: "/host", label: "Host dashboard" });
    if (refunds || parts || approvals) out.push({ text: "A refund to you is not finished yet. We need your account to send it.", link: "/refunds", label: "My refunds" });
    if (payments) out.push({ text: "We are still checking a recent online payment. Try again tomorrow, or contact support if it stays like this.", link: "/payments", label: "My payments" });
    if (owed.amount || owed.started) out.push({ text: owed.started ? "A payout to you has been started. Wait until it has arrived." : `We still owe you ₹${owed.amount.toLocaleString("en-IN")} for stays at your place. We need your account to send it.`, link: "/host/payouts", label: "My payouts" });
    return out;
}

/** What the page tells the user before they decide. */
async function summary(user) {
    const uid = user._id;
    const [listings, bookings, reviews] = await Promise.all([
        Listing.countDocuments({ owner: uid }),
        Booking.countDocuments({ $or: [{ guest: uid }, { host: uid }], paymentStatus: { $ne: "unpaid" } }),
        Review.countDocuments({ author: uid })
    ]);
    return { listings, bookings, reviews };
}

/** Deletes the account. Returns { ok: true } or { ok: false, blockers }. */
async function remove(user) {
    const uid = new mongoose.Types.ObjectId(String(user._id));
    // Lock first (a paused account can't be booked from or hosted with), then look again: a booking that arrived
    // between opening the page and pressing the button still stops the deletion. Two clicks: only one gets the lock.
    const u = await User.findOneAndUpdate({ _id: uid, disabled: { $ne: true } }, { $set: { disabled: true } }).lean();
    if (!u) return { ok: false, blockers: [] };
    let files = u.avatar ? [u.avatar] : [];
    try {
        await Listing.updateMany({ owner: uid }, { $set: { ownerSuspended: true } });
        const stop = await blockers(u);
        if (stop.length) { await unlock(uid); return { ok: false, blockers: stop }; }

        for (const l of await Listing.find({ owner: uid }).select("_id").lean()) files = files.concat(await deleteListing(l._id) || []);

        const tickets = await SupportTicket.find({ user: uid }).select("messages.attachment").lean();
        for (const t of tickets) for (const m of t.messages || []) if (m.attachment) files.push(m.attachment);

        // Real money was paid: the name stays on that booking, its tax invoice needs it
        const real = await Payment.distinct("booking", { user: uid, test: false, status: { $in: ["paid", "refunded", "partial_refund"] } });
        await Booking.updateMany({ guest: uid }, { $unset: { guestEmail: 1, note: 1 } });
        await Booking.updateMany({ guest: uid, _id: { $nin: real } }, { $set: { guestName: GONE } });
        // Payouts stay for the accounts, without the bank details. The name stays only where real money was sent
        await Payout.updateMany({ host: uid }, { $unset: { to: 1 } });
        await Payout.updateMany({ host: uid, $or: [{ test: true }, { status: { $nin: ["sent", "returned"] } }] }, { $set: { hostName: GONE } });
        files = files.concat(await Review.distinct("photos", { author: uid }));
        await Review.updateMany({ author: uid }, { $set: { name: GONE }, $unset: { author: 1, photos: 1 } });
        await Promise.all([
            Message.deleteMany({ $or: [{ from: uid }, { to: uid }] }),
            Question.deleteMany({ $or: [{ guest: uid }, { host: uid }] }),
            SharedList.deleteMany({ owner: uid }),
            SharedList.updateMany({ members: uid }, { $pull: { members: uid, "stays.$[].votes": uid } }),
            SupportTicket.deleteMany({ user: uid }),
            Notification.deleteMany({ user: uid }),
            SavedSearch.deleteMany({ user: uid }),
            PushDevice.deleteMany({ user: uid }),
            Passkey.deleteMany({ user: uid }),
            u.emailVerified ? ContactMessage.deleteMany({ email: u.email }) : null
        ]);
        await User.deleteOne({ _id: uid });        // last: if anything above fails, the owner can still log in and try again
    } catch (e) {
        await unlock(uid).catch(() => { });
        throw e;
    }
    await LoginSession.deleteMany({ user: uid }).catch(e => console.error("[account delete]", e.message));   // every device
    clearCache();
    // The photo host can be slow: the files go after the page has answered
    await afterResponse("deleted account's photos", () => removeStored(files));
    return { ok: true };
}

async function unlock(uid) {
    await User.updateOne({ _id: uid }, { $set: { disabled: false } });
    await Listing.updateMany({ owner: uid }, { $set: { ownerSuspended: false } });
}

module.exports = { blockers, summary, remove, GONE };
