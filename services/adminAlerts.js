// Call request ka admin ko turant alert: email (SUPPORT_NOTIFY_EMAIL). Set na ho to alert nahi jaata, par request
// admin ke support page par hamesha dikhti hai.
// Bheed mein inbox na bhar jaye: 10 minute mein pehle 5 call requests ke alag alert, 6th par ek "bahut saari requests"
// alert, phir 10 minute chup. Agli khidki ke pehle alert mein bataya jaata hai ki beech mein kitni aayi.
// Kabhi throw nahi karta (alert fail ho to bhi user ka kaam ho jaaye).
const NotifyState = require("../Models/notifyState.js");
const { sendMail } = require("../utils/mailer.js");

const WINDOW_MS = 10 * 60 * 1000;
const MAX_SINGLE = 5;
const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const emailOn = () => !!process.env.SUPPORT_NOTIFY_EMAIL;
const status = () => ({ email: emailOn() });
const mail = (m) => emailOn() ? sendMail({ to: process.env.SUPPORT_NOTIFY_EMAIL, ...m }).catch(e => console.error("[admin alert]", e.message)) : null;

// Is 10 minute ki khidki mein ye kaunsi request hai? { mode: single|surge|quiet, missed }
async function gate(key, now = new Date()) {
    try {
        const cur = await NotifyState.findOneAndUpdate({ _id: key, windowStart: { $gt: new Date(now.getTime() - WINDOW_MS) } },
            { $inc: { count: 1 } }, { returnDocument: "after" }).lean();
        if (cur) return { mode: cur.count <= MAX_SINGLE ? "single" : cur.count === MAX_SINGLE + 1 ? "surge" : "quiet", missed: 0, count: cur.count };
        const prev = await NotifyState.findOneAndUpdate({ _id: key }, { $set: { windowStart: now, count: 1 } }, { upsert: true, returnDocument: "before" }).lean();
        return { mode: "single", missed: prev && prev.count > MAX_SINGLE ? prev.count - MAX_SINGLE : 0, count: 1 };
    } catch (e) {
        return { mode: "single", missed: 0, count: 0 };   // ginti na ho paye to bhi alert bhejo
    }
}

// Nayi call request. phone = poora number (sirf admin ke apne email par jaata hai).
async function callRequest({ t, phone, langLabel, position, waiting, link, queueLink }) {
    const g = await gate("callback");
    if (g.mode === "quiet") return g;
    if (g.mode === "surge") {
        await mail({ subject: `[Stayora] Many call requests: ${waiting} waiting`,
            text: `${g.count} call requests in the last 10 minutes, ${waiting} people waiting. Alerts are paused for 10 minutes.\n\nIf something is broken (for example payments), post an announcement and reply to everyone at once: ${queueLink}` });
        return g;
    }
    const issue = (t.messages && t.messages[0] && t.messages[0].body) || "";
    const missed = g.missed ? `(${g.missed} more call requests came in while alerts were paused.)` : "";
    await mail({
        subject: `[Call request] ${t.userName} (${langLabel}) - #${position} in line`,
        text: `${t.userName} asked for a call in ${langLabel} (#${position} in line).\nNumber: ${phone}\n${issue ? "Issue: " + issue + "\n" : ""}${t.bookingCode ? "Booking: " + t.bookingCode + "\n" : ""}${missed ? missed + "\n" : ""}\nOpen: ${link}`,
        html: `<p><b>${esc(t.userName)}</b> asked for a call in <b>${esc(langLabel)}</b> (#${position} in line).</p>` +
            `<p style="font-size:20px"><a href="tel:${esc(phone)}">📞 ${esc(phone)}</a></p>` +
            (issue ? `<p>Issue: ${esc(issue)}</p>` : "") + (t.bookingCode ? `<p>Booking: ${esc(t.bookingCode)}</p>` : "") +
            (missed ? `<p>${missed}</p>` : "") +
            `<p><a href="${esc(link)}">Open in admin</a></p>`
    });
    return g;
}

// Safety (aur har naya ticket) ka email routes/support.js ka notifyAdmin() pehle se bhejta hai; safety tickets
// admin ki list mein sabse upar aate hain.
module.exports = { callRequest, status, gate, WINDOW_MS, MAX_SINGLE };
