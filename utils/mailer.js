// Email bhejna. SMTP set ho to asli email jata hai, warna terminal (console) mein print hota hai.
// Isse bina kisi account ke bhi poora flow (verify, reset, booking) chal jata hai.
//
// .env mein (Gmail App Password, Brevo, SendGrid, Mailtrap... koi bhi SMTP):
//   SMTP_HOST=smtp.gmail.com
//   SMTP_PORT=587
//   SMTP_USER=you@gmail.com
//   SMTP_PASS=app-password
//   MAIL_FROM="Stayora <you@gmail.com>"
let nodemailer = null;
try { nodemailer = require("nodemailer"); } catch (e) { /* optional: npm i nodemailer */ }

const esc = (s) => String(s === undefined || s === null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const isProd = process.env.NODE_ENV === "production";

let transport = null;
const smtpOn = () => !!(nodemailer && process.env.SMTP_HOST);
if (isProd && !smtpOn()) {
    console.warn("[warn] Production mein SMTP set nahi hai: verify / reset / booking emails users tak nahi jayenge (aur email verify kiye bina booking nahi hoti).");
}
function getTransport() {
    if (transport) return transport;
    transport = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT) || 587,
        secure: Number(process.env.SMTP_PORT) === 465,
        auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
        pool: true, maxConnections: 3, connectionTimeout: 10000, socketTimeout: 15000
    });
    return transport;
}

// Development mein last kuch emails yaad rakho (flash mein link dikhane ke liye)
const outbox = [];

// Kabhi throw nahi karta: email fail hone se booking/signup nahi rukna chahiye
async function sendMail({ to, subject, html, text, attachments }) {
    const from = process.env.MAIL_FROM || "Stayora <no-reply@stayora.example>";
    if (!smtpOn()) {
        // Production mein email ka text KABHI log mat karo: usme password reset / verify links hote hain,
        // aur logs padhne wala koi bhi unse kisi ka account le sakta hai. Sirf itna batao ki email nahi gaya.
        if (isProd) {
            console.error(`[mail] SMTP set nahi hai: email nahi bheja gaya ("${subject}"). SMTP_HOST, SMTP_USER, SMTP_PASS set karo.`);
            return { ok: false, error: "smtp_not_configured" };
        }
        outbox.unshift({ to, subject, text, at: Date.now() });
        outbox.length = Math.min(outbox.length, 20);
        console.log(`\n[mail:console] To: ${to}\n  Subject: ${subject}\n  ${String(text || "").replace(/\n/g, "\n  ")}\n`);
        return { ok: true, dev: true };
    }
    try {
        await getTransport().sendMail({ from, to, subject, html, text, attachments });
        return { ok: true, dev: false };
    } catch (e) {
        console.error("[mail] bhejne mein error:", e.message);
        return { ok: false, error: e.message };
    }
}

// ---------- Template ----------
function layout(title, bodyHtml, cta) {
    const btn = cta ? `<p style="margin:26px 0"><a href="${esc(cta.url)}" style="background:#ff385c;color:#fff;text-decoration:none;font-weight:700;padding:13px 26px;border-radius:12px;display:inline-block">${esc(cta.label)}</a></p>` : "";
    return `<!doctype html><html><body style="margin:0;background:#f7f7f7;font-family:Arial,Helvetica,sans-serif;color:#222">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:28px 12px">
<table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:16px;overflow:hidden;border:1px solid #ebebeb">
<tr><td style="background:linear-gradient(135deg,#ff385c,#ff7a45);padding:20px 28px;color:#fff;font-size:22px;font-weight:800">Stayora</td></tr>
<tr><td style="padding:28px"><h2 style="margin:0 0 14px;font-size:20px">${esc(title)}</h2>${bodyHtml}${btn}
<p style="color:#888;font-size:12px;margin:26px 0 0">You received this email because of activity on your Stayora account. If this wasn't you, you can ignore it.</p></td></tr>
</table></td></tr></table></body></html>`;
}
const p = (s) => `<p style="line-height:1.55;margin:0 0 12px;color:#444">${s}</p>`;
const rupee = (n) => "₹" + (Number(n) || 0).toLocaleString("en-IN");
const dateStr = (d) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

const templates = {
    verifyEmail(user, link) {
        return {
            subject: "Verify your email for Stayora",
            text: `Hi ${user.username}, verify your email: ${link}\n(The link works for 24 hours.)`,
            html: layout("Verify your email", p(`Hi ${esc(user.username)}, welcome to Stayora! Please confirm this is your email so you can book stays and host.`) + p("The link works for 24 hours."), { url: link, label: "Verify email" })
        };
    },
    resetPassword(user, link) {
        return {
            subject: "Reset your Stayora password",
            text: `Hi ${user.username}, reset your password: ${link}\n(The link works for 1 hour. Ignore this email if you didn't ask for it.)`,
            html: layout("Reset your password", p(`Hi ${esc(user.username)}, we got a request to reset your password.`) + p("The link works for 1 hour. If you didn't ask for this, you can safely ignore this email."), { url: link, label: "Choose a new password" })
        };
    },
    bookingConfirmed(b, link) {
        const body = p(`Your stay at <strong>${esc(b.snapshot && b.snapshot.title)}</strong> is confirmed.`) +
            p(`Booking code: <strong>${esc(b.code)}</strong><br>Check-in: ${dateStr(b.checkIn)} (from 2 PM)<br>Checkout: ${dateStr(b.checkOut)}<br>Guests: ${esc(b.guests)}<br>Total paid: <strong>${rupee(b.total)}</strong>`) +
            p("Your e-ticket (PDF with QR code) is attached. Show it to the host at check-in.");
        return {
            subject: `Booking confirmed: ${b.code}`,
            text: `Booking ${b.code} confirmed. ${b.snapshot && b.snapshot.title}, ${dateStr(b.checkIn)} to ${dateStr(b.checkOut)}. Total ${rupee(b.total)}. Details: ${link}`,
            html: layout("Booking confirmed", body, { url: link, label: "View booking" })
        };
    },
    newBookingHost(b, link) {
        return {
            subject: `New booking: ${b.snapshot && b.snapshot.title} (${b.code})`,
            text: `${b.guestName} booked ${b.snapshot && b.snapshot.title} for ${dateStr(b.checkIn)} to ${dateStr(b.checkOut)}. ${link}`,
            html: layout("You have a new booking", p(`<strong>${esc(b.guestName)}</strong> booked <strong>${esc(b.snapshot && b.snapshot.title)}</strong>.`) + p(`${dateStr(b.checkIn)} to ${dateStr(b.checkOut)} · ${esc(b.guests)} guest(s)<br>Booking code: ${esc(b.code)}<br>Your earnings: ${rupee(b.subtotal)}`), { url: link, label: "Open dashboard" })
        };
    },
    bookingCancelled(b, who, link) {
        const refund = b.cancel && b.cancel.refundAmount ? `A refund of ${rupee(b.cancel.refundAmount)} has been started and usually reaches you in 5 to 7 working days.` : "No refund applies to this cancellation.";
        return {
            subject: `Booking cancelled: ${b.code}`,
            text: `Booking ${b.code} was cancelled by ${who}. ${refund}`,
            html: layout("Booking cancelled", p(`Booking <strong>${esc(b.code)}</strong> for ${esc(b.snapshot && b.snapshot.title)} (${dateStr(b.checkIn)} to ${dateStr(b.checkOut)}) was cancelled by ${esc(who)}.`) + p(esc(refund)), { url: link, label: "View booking" })
        };
    }
};

module.exports = { sendMail, templates, outbox, smtpOn, esc, isProd };
