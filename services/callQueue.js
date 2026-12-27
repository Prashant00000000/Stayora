// "Call me" ki line: user kaunse number par hai, aur call kab tak aayega (andaza).
// SUPPORT_HOURS="10-19" (IST, 10 AM se 7 PM), CALLS_PER_HOUR=10 (team ek ghante mein kitni calls kar leti hai).
const SupportTicket = require("../Models/supportTicket.js");

const IST_MS = 5.5 * 3600000;
const BUSY_AT = () => Number(process.env.CALL_BUSY_AT) || 50;
const perHour = () => Math.max(1, Number(process.env.CALLS_PER_HOUR) || 10);
function hours() {
    const m = /^(\d{1,2})-(\d{1,2})$/.exec(String(process.env.SUPPORT_HOURS || "10-19").trim());
    const open = m ? Number(m[1]) : 10, close = m ? Number(m[2]) : 19;
    return (open >= 0 && close <= 24 && open < close) ? { open, close } : { open: 10, close: 19 };
}
const fmtHour = (h) => `${((h + 11) % 12) + 1} ${h < 12 || h === 24 ? "AM" : "PM"}`;
const hoursText = () => { const { open, close } = hours(); return `${fmtHour(open)} to ${fmtHour(close)} (IST), every day`; };

// pos log pehle hain to (pos-1) calls ke baad iski baari. Kab tak? (sirf call hours ginte hain)
function estimate(pos, now = new Date()) {
    const { open, close } = hours();
    let need = (Math.max(1, pos) / perHour()) * 3600000;           // is user ki call khatam hone tak ka kaam
    let t = now.getTime();
    for (let guard = 0; guard < 400; guard++) {
        const ist = new Date(t + IST_MS);
        const dayStart = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - IST_MS;   // IST midnight (UTC ms)
        const openAt = dayStart + open * 3600000, closeAt = dayStart + close * 3600000;
        if (t < openAt) t = openAt;
        if (t >= closeAt) { t = dayStart + 24 * 3600000; continue; }
        const avail = closeAt - t;
        if (need <= avail) return new Date(t + need);
        need -= avail; t = dayStart + 24 * 3600000;
    }
    return new Date(t);
}

// "today around 4:30 PM" / "tomorrow around 11 AM" / "on 14 Dec around 2 PM"
function whenText(d, now = new Date()) {
    const dayKey = (x) => new Date(x.getTime() + IST_MS).toISOString().slice(0, 10);
    const time = d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).replace(":00", "").toUpperCase();
    const diff = (Date.parse(dayKey(d)) - Date.parse(dayKey(now))) / 86400000;
    const day = diff === 0 ? "today" : diff === 1 ? "tomorrow" : "on " + d.toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
    return `${day} around ${time}`;
}

// Is the support team working right now (inside SUPPORT_HOURS, IST)?
function isOpenNow(now = new Date()) {
    const { open, close } = hours();
    const h = new Date(now.getTime() + IST_MS).getUTCHours();
    return h >= open && h < close;
}

// Still to be called. A request someone took ("assigned") or that waited too long ("escalated") is still in line.
const IN_LINE = ["open", "assigned", "in_progress", "escalated"];
const inLine = { category: "callback", status: { $in: IN_LINE } };
const waiting = () => SupportTicket.countDocuments(inLine);
const nextInLine = () => SupportTicket.findOne(inLine).sort({ _id: 1 }).select("_id").lean();

async function positionOf(t) {
    if (t.category !== "callback" || !IN_LINE.includes(t.status)) return null;
    return 1 + await SupportTicket.countDocuments({ ...inLine, _id: { $lt: t._id } });
}

module.exports = { IN_LINE, nextInLine, estimate, whenText, waiting, positionOf, hoursText, isOpenNow, BUSY_AT };
