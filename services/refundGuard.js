// @ts-check
// Guard rails around refunds that admins send:
//   * Maker-checker: an admin refund at or above REFUND_APPROVAL_THRESHOLD rupees (default 10,000) is not sent at once.
//     It becomes a request that a different admin with "refunds.approve" must approve.
//   * Surge alert: more than REFUND_SURGE_COUNT refunds (default 10) or more than REFUND_SURGE_AMOUNT rupees
//     (default 2,00,000) in 10 minutes alerts the team (a stolen admin login or a bug sending refunds in a loop).
// Guest and host cancellations follow the cancellation policy and are not held for approval; they still count for the surge alert.
const Payment = require("../Models/payment.js");
const monitor = require("../utils/monitor.js");

const num = (v, dflt) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : dflt; };
const threshold = () => num(process.env.REFUND_APPROVAL_THRESHOLD, 10000);
const needsApproval = (amount) => Number(amount) >= threshold();
const WINDOW = 10 * 60 * 1000;

async function recent(now = new Date()) {
    const since = new Date(now.getTime() - WINDOW);
    const r = await Payment.aggregate([
        { $match: { updatedAt: { $gte: since }, "refunds.at": { $gte: since } } },
        { $unwind: "$refunds" },
        { $match: { "refunds.at": { $gte: since } } },
        { $group: { _id: null, n: { $sum: 1 }, sum: { $sum: "$refunds.amount" } } }
    ]);
    return { count: (r[0] && r[0].n) || 0, sum: (r[0] && r[0].sum) || 0 };
}

// Called after every refund is sent. Never throws (a failed check must not undo or block a refund).
async function watch(now = new Date()) {
    try {
        const { count, sum } = await recent(now);
        const maxN = num(process.env.REFUND_SURGE_COUNT, 10), maxSum = num(process.env.REFUND_SURGE_AMOUNT, 200000);
        if (count > maxN || sum > maxSum) {
            await monitor.alert("refund-surge", "Unusual number of refunds",
                `${count} refunds worth ₹${Math.round(sum).toLocaleString("en-IN")} were sent in the last 10 minutes (alert above ${maxN} refunds or ₹${maxSum.toLocaleString("en-IN")}). Check Admin > Payments and the security log.`,
                { area: "refund" });
            return { surge: true, count, sum };
        }
        return { surge: false, count, sum };
    } catch (e) {
        return { error: e.message };
    }
}

module.exports = { threshold, needsApproval, watch, recent };
