// Support response targets, escalation and the numbers on the admin support dashboard.
// Targets (hours to reply after the user writes) are set by admins; defaults below.
// A request waiting for Stayora longer than its target is "overdue"; the sweep escalates it once and tells the user.
const SupportTicket = require("../Models/supportTicket.js");
const Setting = require("../Models/setting.js");
const { notify } = require("./notify.js");
const { sendMail, templates } = require("../utils/mailer.js");

const DEFAULT_TARGETS = { urgent: 2, high: 8, normal: 24, low: 48 };   // hours
const OUR_TURN = ["open", "assigned", "in_progress", "escalated"];      // waiting for Stayora, not the user

let cache = null, cacheAt = 0;
async function targets() {
    if (cache && Date.now() - cacheAt < 60000) return cache;
    const s = await Setting.findOne({ key: "supportTargets" }).lean();
    cache = { ...DEFAULT_TARGETS, ...((s && s.value) || {}) };
    cacheAt = Date.now();
    return cache;
}
async function setTargets(value, by) {
    const clean = {};
    for (const k of Object.keys(DEFAULT_TARGETS)) {
        const n = Number(value[k]);
        clean[k] = Number.isFinite(n) && n >= 1 && n <= 720 ? Math.round(n) : DEFAULT_TARGETS[k];
    }
    await Setting.updateOne({ key: "supportTargets" }, { $set: { value: clean, updatedBy: by, updatedAt: new Date() } }, { upsert: true });
    cache = null;
    return clean;
}

// Mongo filter: waiting for us longer than the target for its priority
function overdueFilter(t, now = new Date()) {
    return { status: { $in: OUR_TURN }, $or: Object.entries(t).map(([p, h]) => ({ priority: p, lastMessageAt: { $lt: new Date(+now - h * 3600000) } })) };
}

const baseUrl = () => (process.env.BASE_URL || "http://localhost:" + (process.env.PORT || 8080)).replace(/\/$/, "");

// Overdue and not yet escalated -> escalated (once), with a note in the conversation, a bell and an email
async function sweep(now = new Date()) {
    const t = await targets();
    const f = overdueFilter(t, now);
    f.status = { $in: OUR_TURN.filter(s => s !== "escalated") };
    f.category = { $ne: "callback" };   // calls have their own line with a promised time (call hours only), so no "sorry, escalated" at night
    const late = await SupportTicket.find(f).limit(200).select("_id user ref subject userEmail category").lean();
    let n = 0;
    for (const tk of late) {
        const upd = await SupportTicket.findOneAndUpdate({ _id: tk._id, status: { $in: f.status.$in } }, {
            $set: { status: "escalated", escalatedAt: now, urgent: true },
            $push: { messages: { $each: [{ from: "admin", authorName: "Stayora", system: true, body: "We're sorry for the wait. Your request has been passed to a senior member of our team.", at: now }], $slice: -60 } }
        }, { returnDocument: "after" }).lean();
        if (!upd) continue;
        n++;
        await tellUser(upd, "escalated");
    }
    return n;
}

// Bell + email to the user about a status change, once per change (key includes the time)
async function tellUser(tk, kind, note = "") {
    const at = (kind === "resolved" ? tk.resolvedAt : kind === "escalated" ? tk.escalatedAt : new Date()) || new Date();
    const title = { resolved: "Support request solved", escalated: "Support request escalated", reopened: "Support request reopened" }[kind];
    const fresh = await notify(tk.user, `support:${tk._id}:${kind}:${new Date(at).getTime()}`, { kind: "support", title, body: `${tk.ref}: ${tk.subject}`, link: `/support/${tk._id}` });
    if (fresh && tk.userEmail) await sendMail({ to: tk.userEmail, ...templates.supportStatus(tk, kind, note, `${baseUrl()}/support/${tk._id}`) }).catch(e => console.error("[support mail]", e.message));
}

// Dashboard numbers. Times are averages over the last 30 days, in hours.
async function stats(now = new Date()) {
    const t = await targets();
    const since = new Date(+now - 30 * 86400000);
    const ACTIVE = SupportTicket.ACTIVE;
    const [total, open, unresolved, high, refunds, overdue, times] = await Promise.all([
        SupportTicket.estimatedDocumentCount(),
        SupportTicket.countDocuments({ status: "open" }),
        SupportTicket.countDocuments({ status: { $in: ACTIVE } }),
        SupportTicket.countDocuments({ status: { $in: ACTIVE }, priority: { $in: ["high", "urgent"] } }),
        SupportTicket.countDocuments({ status: { $in: ACTIVE }, category: "refund" }),
        SupportTicket.countDocuments(overdueFilter(t, now)),
        SupportTicket.aggregate([
            { $match: { createdAt: { $gte: since } } },
            { $group: { _id: null,
                first: { $avg: { $cond: [{ $ifNull: ["$firstResponseAt", false] }, { $subtract: ["$firstResponseAt", "$createdAt"] }, null] } },
                solve: { $avg: { $cond: [{ $and: [{ $ifNull: ["$resolvedAt", false] }, { $in: ["$status", ["resolved", "closed"]] }] }, { $subtract: ["$resolvedAt", "$createdAt"] }, null] } } } }
        ])
    ]);
    const h = (ms) => ms == null ? null : Math.round(ms / 360000) / 10;
    return { total, open, unresolved, high, refunds, overdue, firstResponseHours: h(times[0] && times[0].first), resolutionHours: h(times[0] && times[0].solve), targets: t };
}

module.exports = { DEFAULT_TARGETS, OUR_TURN, targets, setTargets, overdueFilter, sweep, stats, tellUser };
