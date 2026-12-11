// Admin ke phone par turant alert: Telegram (TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID) aur email (SUPPORT_NOTIFY_EMAIL).
// Bheed mein phone hang na ho: 10 minute mein pehle 5 call requests ke alag alert, 6th par ek "bahut saari requests"
// alert, phir 10 minute chup. Agli khidki ke pehle alert mein bataya jaata hai ki beech mein kitni aayi.
// Safety wali request hamesha turant. Kabhi throw nahi karta (alert fail ho to bhi user ka kaam ho jaaye).
const NotifyState = require("../Models/notifyState.js");
const { sendMail } = require("../utils/mailer.js");

const WINDOW_MS = 10 * 60 * 1000;
const MAX_SINGLE = 5;
const isProd = process.env.NODE_ENV === "production";
const outbox = [];                       // tests / development: bheje gaye Telegram messages yahan
const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const telegramOn = () => !!(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID);
const emailOn = () => !!process.env.SUPPORT_NOTIFY_EMAIL;
const status = () => ({ telegram: telegramOn(), email: emailOn() });

async function telegram(html) {
    if (!telegramOn()) {
        if (!isProd) { outbox.unshift(html); outbox.length = Math.min(outbox.length, 50); }
        return { ok: false, skipped: true };
    }
    try {
        const r = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
            method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ chat_id: process.env.TELEGRAM_CHAT_ID, text: html, parse_mode: "HTML", disable_web_page_preview: true }),
            signal: AbortSignal.timeout(5000)
        });
        if (!r.ok) console.error("[telegram] status", r.status);
        return { ok: r.ok };
    } catch (e) {
        console.error("[telegram]", e.name);
        return { ok: false };
    }
}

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

// Nayi call request. phone = poora number (sirf admin ke apne Telegram / email par jaata hai).
async function callRequest({ t, phone, langLabel, position, waiting, link, queueLink }) {
    const g = await gate("callback");
    if (g.mode === "quiet") return g;
    if (g.mode === "surge") {
        const msg = `⚠️ <b>Many call requests</b>\n${g.count} in the last 10 minutes, ${waiting} people waiting.\nAlerts are paused for 10 minutes so your phone doesn't flood.\n\nIf something is broken (for example payments), post an announcement and reply to everyone at once:\n${esc(queueLink)}`;
        await Promise.all([
            telegram(msg),
            emailOn() ? sendMail({ to: process.env.SUPPORT_NOTIFY_EMAIL, subject: `[Stayora] Many call requests: ${waiting} waiting`,
                text: `${g.count} call requests in the last 10 minutes, ${waiting} people waiting. Alerts are paused for 10 minutes.\n\nOpen the queue: ${queueLink}` }) : null
        ]);
        return g;
    }
    const issue = (t.messages && t.messages[0] && t.messages[0].body) || "";
    const lines = [
        `📞 <b>Call request (${esc(langLabel)})</b>  #${position} in line`,
        `User: <b>${esc(t.userName)}</b>${t.userEmail ? " (" + esc(t.userEmail) + ")" : ""}`,
        `Number: ${esc(phone)}`,
        issue ? `Issue: ${esc(issue.slice(0, 300))}` : "",
        t.bookingCode ? `Booking: ${esc(t.bookingCode)}` : "",
        g.missed ? `\n(${g.missed} more call requests came in while alerts were paused.)` : "",
        `\nOpen: ${esc(link)}`
    ].filter(Boolean);
    await Promise.all([
        telegram(lines.join("\n")),
        emailOn() ? sendMail({
            to: process.env.SUPPORT_NOTIFY_EMAIL,
            subject: `[Call request] ${t.userName} (${langLabel}) - #${position} in line`,
            text: `${t.userName} asked for a call in ${langLabel}.\nNumber: ${phone}\n${issue ? "Issue: " + issue + "\n" : ""}${t.bookingCode ? "Booking: " + t.bookingCode + "\n" : ""}\nOpen: ${link}`,
            html: `<p><b>${esc(t.userName)}</b> asked for a call in <b>${esc(langLabel)}</b> (#${position} in line).</p>` +
                `<p style="font-size:20px"><a href="tel:${esc(phone)}">📞 ${esc(phone)}</a></p>` +
                (issue ? `<p>Issue: ${esc(issue)}</p>` : "") + (t.bookingCode ? `<p>Booking: ${esc(t.bookingCode)}</p>` : "") +
                `<p><a href="${esc(link)}">Open in admin</a></p>`
        }) : null
    ]);
    return g;
}

// Safety: hamesha turant (koi throttle nahi)
async function safetyRequest({ t, link }) {
    const issue = (t.messages && t.messages[0] && t.messages[0].body) || "";
    await telegram(`🚨 <b>Safety request</b>\nUser: <b>${esc(t.userName)}</b>\nSubject: ${esc(t.subject)}\n${issue ? "Details: " + esc(issue.slice(0, 400)) + "\n" : ""}${t.bookingCode ? "Booking: " + esc(t.bookingCode) + "\n" : ""}\nOpen: ${esc(link)}`);
}

async function test(link) {
    return telegram(`✅ <b>Stayora alerts are working.</b>\nYou will get call requests and safety requests here.\n${esc(link)}`);
}

module.exports = { callRequest, safetyRequest, test, status, outbox, gate, WINDOW_MS, MAX_SINGLE };
