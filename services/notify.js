// In-app notifications. notify() is safe to call many times for the same event: the (user, key) pair is unique,
// so only the first call creates a row and the rest do nothing. Returns true only when a new one was made,
// which callers use to send the matching email just once.
const Notification = require("../Models/notification.js");

async function notify(user, key, { kind = "booking", title, body = "", link = "" }) {
    if (!user || !key || !title) return false;
    const uid = user._id || user;
    try {
        const r = await Notification.updateOne(
            { user: uid, key: String(key).slice(0, 120) },
            { $setOnInsert: { kind, title: String(title).slice(0, 120), body: String(body).slice(0, 300), link: String(link).slice(0, 200), readAt: null, createdAt: new Date() } },
            { upsert: true }
        );
        return r.upsertedCount === 1;
    } catch (e) {
        if (e && e.code === 11000) return false;   // two at once: the other one won
        throw e;
    }
}

const unreadCount = (uid) => Notification.countDocuments({ user: uid, readAt: null });
const list = (uid, limit = 50) => Notification.find({ user: uid }).sort({ createdAt: -1 }).limit(limit).lean();
const markRead = (uid, id) => Notification.updateOne({ _id: id, user: uid, readAt: null }, { $set: { readAt: new Date() } });
const markAllRead = (uid) => Notification.updateMany({ user: uid, readAt: null }, { $set: { readAt: new Date() } });

module.exports = { notify, unreadCount, list, markRead, markAllRead };
