// Email bhejna. SMTP set ho to asli email jata hai, warna terminal (console) mein print hota hai.
// Isse bina kisi account ke bhi poora flow (verify, reset, booking) chal jata hai.
//
// .env mein (Gmail App Password, Brevo, SendGrid, Mailtrap... koi bhi SMTP):
//   SMTP_HOST=smtp.gmail.com
//   SMTP_PORT=587
//   SMTP_USER=you@gmail.com
//   SMTP_PASS=app-password
//   MAIL_FROM="Stayora <you@gmail.com>"
// nodemailer loads when the first email is sent, not at startup (faster cold starts)
let nodemailer;
const mailLib = () => {
    if (nodemailer === undefined) { try { nodemailer = require("nodemailer"); } catch (e) { nodemailer = null; /* optional: npm i nodemailer */ } }
    return nodemailer;
};

const ENTRY_DAYS = require("./pricing.js").RULES.HALF_REFUND_HOURS / 24;   // when a guest sees the door code (services/stayGuide.js)
const esc = (s) => String(s === undefined || s === null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const isProd = process.env.NODE_ENV === "production";

let transport = null;
const smtpOn = () => !!(process.env.SMTP_HOST && mailLib());
if (isProd && !process.env.SMTP_HOST) {
    console.warn("[warn] Production mein SMTP set nahi hai: verify / reset / booking emails users tak nahi jayenge (aur email verify kiye bina booking nahi hoti).");
}
function getTransport() {
    if (transport) return transport;
    transport = mailLib().createTransport({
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
/** @param {{ to: any, subject: string, html?: string, text?: string, attachments?: any[] }} msg */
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
        // The mail server had a problem: try again in the background (services/jobs.js, with backoff), instead of
        // losing the email. Emails with attachments (invoices) are not queued; they can be downloaded from the site.
        if (!attachments || !attachments.length) {
            try { await require("../services/jobs.js").enqueue("mail", { to, subject, html, text }, { runAt: new Date(Date.now() + 60 * 1000) }); return { ok: false, queued: true, error: e.message }; }
            catch (x) { console.error("[mail] couldn't queue a retry:", x.message); }
        }
        return { ok: false, error: e.message };
    }
}
// Background retry of an email that failed (registered as the "mail" job). Throws so the queue retries it.
require("../services/jobs.js").register("mail", async ({ to, subject, html, text }) => {
    if (!smtpOn()) throw new Error("SMTP is not configured");
    await getTransport().sendMail({ from: process.env.MAIL_FROM || "Stayora <no-reply@stayora.example>", to, subject, html, text });
});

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
// Label / value table for emails (rows with no value are left out)
const rowsTable = (rows) => {
    rows = rows.filter(r => r[1] !== undefined && r[1] !== null && r[1] !== "");
    return `<table cellpadding="0" cellspacing="0" style="width:100%;margin:0 0 14px;border-collapse:collapse">${rows.map(r => `<tr><td style="padding:7px 0;color:#717171;border-bottom:1px solid #f0f0f0">${esc(r[0])}</td><td style="padding:7px 0;text-align:right;font-weight:700;border-bottom:1px solid #f0f0f0">${esc(r[1])}</td></tr>`).join("")}</table>`;
};
const rowsText = (rows) => rows.filter(r => r[1] !== undefined && r[1] !== null && r[1] !== "").map(r => r[0] + ": " + r[1]).join("\n");
const TEST_NOTE = "Test mode: this was a simulated payment. No real money was charged.";
// A guest is coming and the host hasn't written the exact address yet (services/stayGuide.js). add: the link to the form, or ""
const addAddress = (add) => ({ text: add ? `\nYour guest can't see the exact address yet. Add it here: ${add}` : "", html: add ? p(`<strong>Your guest can't see the exact address yet.</strong> <a href="${esc(add)}">Add it now</a>.`) : "" });

const templates = {
    // Security notice: new login, password changed, passkey added... `what` is a short line we wrote, never user input
    securityAlert(user, what, details, link) {
        const lines = (details || []).filter(Boolean);
        return {
            subject: `Stayora security alert: ${what}`,
            text: `Hi ${user.username}, ${what}.\n${lines.join("\n")}\nIf this was you, you don't need to do anything. If not, change your password and log out of other devices: ${link}`,
            html: layout("Security alert", p(`Hi ${esc(user.username)}, <strong>${esc(what)}</strong>.`) +
                (lines.length ? p(lines.map(esc).join("<br>")) : "") +
                p("If this was you, you don't need to do anything. If it wasn't, change your password now and log out of your other devices."),
                { url: link, label: "Check my account" })
        };
    },
    accountDeleted(user) {
        const kept = "Booking and payment records stay with us, without your email address. Reviews you wrote are shown as \"Deleted user\", without their photos.";
        return {
            subject: "Your Stayora account was deleted",
            text: `Hi ${user.username}, your Stayora account was deleted, as you asked.\n${kept}\nIf this wasn't you, reply to this email or use the contact form on our site.`,
            html: layout("Your account was deleted", p(`Hi ${esc(user.username)}, your Stayora account was deleted, as you asked.`) + p(esc(kept)) +
                p("If this wasn't you, reply to this email or use the contact form on our site."))
        };
    },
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
    // Sent only after the server verified the payment with the gateway (confirmPaid)
    /** @param {any} b @param {string} link @param {{ pay?: any, name?: string, place?: { address: string, more: boolean, missing: boolean } }} [opts] place: services/stayGuide.js placeOf() */
    bookingConfirmed(b, link, { pay, name, place = { address: "", more: false, missing: false } } = {}) {
        const rows = [["Guest", name || b.guestName], ["Property", b.snapshot && b.snapshot.title], ["Address", place.address], ["Booking ID", b.code], ["Check-in", dateStr(b.checkIn) + " (from 2 PM)"], ["Check-out", dateStr(b.checkOut)],
            ["Guests", b.guests], ["Amount paid", rupee(b.total)], ["Payment ID", pay && pay.providerPaymentId], ["Payment status", pay ? "Paid (captured)" : "Paid"]];
        const test = pay && pay.test;
        const arrive = place.missing ? "Your host hasn't added the exact address yet. It appears on your booking page as soon as they add it, and we'll tell you."
            : place.more ? `The door code, WiFi and other check-in details appear on your booking page ${ENTRY_DAYS} days before check-in.` : "";
        const body = p(`Hello ${esc(name || b.guestName || "there")}, your stay at <strong>${esc(b.snapshot && b.snapshot.title)}</strong> is confirmed.`) + rowsTable(rows) +
            (test ? p(`<em>${esc(TEST_NOTE)}</em>`) : "") + (arrive ? p(esc(arrive)) : "") +
            p("Your e-ticket (PDF with QR code) is attached. Show it to the host at check-in.");
        return {
            subject: "Your Stayora Booking is Confirmed!",
            text: `Your Stayora booking is confirmed.\n\n${rowsText(rows)}${test ? "\n\n" + TEST_NOTE : ""}${arrive ? "\n\n" + arrive : ""}\n\nDetails: ${link}`,
            html: layout("Your booking is confirmed", body, { url: link, label: "View booking" })
        };
    },
    newBookingHost(b, link, add = "") {
        const more = addAddress(add);
        return {
            subject: `New booking: ${b.snapshot && b.snapshot.title} (${b.code})`,
            text: `${b.guestName} booked ${b.snapshot && b.snapshot.title} for ${dateStr(b.checkIn)} to ${dateStr(b.checkOut)}. ${link}${more.text}`,
            html: layout("You have a new booking", p(`<strong>${esc(b.guestName)}</strong> booked <strong>${esc(b.snapshot && b.snapshot.title)}</strong>.`) + p(`${dateStr(b.checkIn)} to ${dateStr(b.checkOut)} · ${esc(b.guests)} guest(s)<br>Booking code: ${esc(b.code)}<br>Your earnings: ${rupee(b.subtotal)}`) + more.html, { url: link, label: "Open dashboard" })
        };
    },
    datesChanged(b, m, link) {
        const rows = [["Property", b.snapshot && b.snapshot.title], ["Booking ID", b.code], ["New check-in", dateStr(b.checkIn) + " (from 2 PM)"], ["New check-out", dateStr(b.checkOut)],
            ["Old dates", dateStr(m.fromCheckIn) + " to " + dateStr(m.fromCheckOut)],
            ...(m.diff > 0 ? [["Paid now", rupee(m.diff)], ["New total", rupee(b.total)]] : m.diff < 0 ? [["Goes back to you", rupee(-m.diff)], ["New total", rupee(b.total)]] : [["Extra to pay", "Nothing"]])];
        const note = (m.diff < 0 ? "You get a separate email about the refund. " : "") + "Your new e-ticket is attached. The old one shows the old dates.";
        return {
            subject: `Your dates are changed: ${b.code}`,
            text: `Your booking has new dates.\n\n${rowsText(rows)}\n\n${note}\n\nDetails: ${link}`,
            html: layout("Your booking has new dates", rowsTable(rows) + p(note), { url: link, label: "View booking" })
        };
    },
    datesChangedHost(b, m, link) {
        const old = `${dateStr(m.fromCheckIn)} to ${dateStr(m.fromCheckOut)}`, now = `${dateStr(b.checkIn)} to ${dateStr(b.checkOut)}`;
        const earn = m.diff ? `Your earnings from this booking are now ${rupee(b.subtotal)}.` : "Your earnings stay the same.";
        return {
            subject: `Dates changed: ${b.snapshot && b.snapshot.title} (${b.code})`,
            text: `${b.guestName} moved booking ${b.code}.\nOld dates: ${old}\nNew dates: ${now}\nThe old nights are open again for other guests. ${earn}\n${link}`,
            html: layout("A guest changed their dates", p(`<strong>${esc(b.guestName)}</strong> moved booking ${esc(b.code)} at <strong>${esc(b.snapshot && b.snapshot.title)}</strong>.`) + p(`Old dates: ${old}<br>New dates: <strong>${now}</strong>`) + p("The old nights are open again for other guests. " + earn), { url: link, label: "View booking" })
        };
    },
    // The guest paid for other dates, but the booking could not be moved any more
    datesNotChanged(user, b, amount, link) {
        const rows = [["Property", b.snapshot && b.snapshot.title], ["Booking ID", b.code], ["Your dates", dateStr(b.checkIn) + " to " + dateStr(b.checkOut)], ["Goes back to you", rupee(amount)]];
        const say = "The dates you paid for could not be booked any more, so your booking was not changed and this payment goes back to you in full. You get a separate email about the refund.";
        return {
            subject: `Your dates were not changed: ${b.code}`,
            text: `Hello ${user.username}, ${say}\n\n${rowsText(rows)}\n\n${link}`,
            html: layout("Your dates were not changed", p(`Hello ${esc(user.username)}, ${say}`) + rowsTable(rows), { url: link, label: "View booking" })
        };
    },
    // Host payouts (services/payouts.js). where: "bank account ••••6789" or "UPI ID ra•••@okaxis", never the full number
    payoutSent(user, x, where, link) {
        const rows = [["Payout", x.code], ["Amount", rupee(x.amount)], ["Sent to", where], ["Reference", x.reference], ["Stays", x.stays.map(s => s.code).slice(0, 12).join(", ") + (x.stays.length > 12 ? ` and ${x.stays.length - 12} more` : "")]];
        const say = x.test ? "Your guests paid with test payments, so this is a test payout: no real money was sent." : "We have sent your money. Banks usually show it within one working day.";
        return {
            subject: x.test ? `Test payout recorded: ${x.code}` : `We sent you ${rupee(x.amount)}`,
            text: `Hello ${user.username}, ${say}\n\n${rowsText(rows)}\n\n${link}`,
            html: layout(x.test ? "Test payout recorded" : "Your money is on its way", p(`Hello ${esc(user.username)}, ${say}`) + rowsTable(rows), { url: link, label: "See your payouts" })
        };
    },
    payoutReturned(user, x, where, link) {
        const say = `The bank sent your payout of ${rupee(x.amount)} back, so it did not reach your ${where}. Nothing is lost: the amount is waiting for you again. Please check your bank details and save them once more, then we send it again.`;
        return {
            subject: `Your payout came back: ${x.code}`,
            text: `Hello ${user.username}, ${say}${x.test ? "\nTest payout: no real money was involved." : ""}\n${link}`,
            html: layout("Your payout came back", p(`Hello ${esc(user.username)}, ${esc(say)}`) + (x.test ? p("<em>Test payout: no real money was involved.</em>") : ""), { url: link, label: "Check bank details" })
        };
    },
    payoutAsk(user, link) {
        const say = "guests have stayed at your place and your share is waiting, but we don't know where to send it. Add your UPI ID or bank account on your Payouts page.";
        return {
            subject: "Where should we send your money?",
            text: `Hello ${user.username}, ${say}\n${link}\nStayora never asks for your UPI PIN, card number or an OTP.`,
            html: layout("Where should we send your money?", p(`Hello ${esc(user.username)}, ${say}`) + p("Stayora never asks for your UPI PIN, card number or an OTP."), { url: link, label: "Add bank details" })
        };
    },
    bookingCancelled(b, who, link) {
        // Never "refund done" here: what the payment provider said comes in its own email (refundUpdate)
        const c = b.cancel || {};
        const refund = !c.refundAmount ? "No refund applies to this cancellation."
            : c.refundTest ? `Test mode: a simulated refund of ${rupee(c.refundAmount)} was made. No real money was charged or returned.`
            : c.refundStatus === "failed" ? `A refund of ${rupee(c.refundAmount)} is due. The payment provider could not complete it yet; our team has been told and will fix it.`
            : `A refund of ${rupee(c.refundAmount)} is due. We have sent it to our payment provider and will email you when they confirm each step. You can track it on your Refunds page.`;
        return {
            subject: `Booking cancelled: ${b.code}`,
            text: `Booking ${b.code} was cancelled by ${who}. ${refund}`,
            html: layout("Booking cancelled", p(`Booking <strong>${esc(b.code)}</strong> for ${esc(b.snapshot && b.snapshot.title)} (${dateStr(b.checkIn)} to ${dateStr(b.checkOut)}) was cancelled by ${esc(who)}.`) + p(esc(refund)), { url: link, label: "View booking" })
        };
    },
    // A calendar of another site has a booking on nights that are booked on Stayora too (services/calendarSync.js)
    calendarClash(user, b, name, link) {
        const t = b.snapshot && b.snapshot.title, when = `${dateStr(b.checkIn)} to ${dateStr(b.checkOut)}`, say = `${name} also has a booking on some of these nights. Please check both calendars now, so two guests don't arrive at the same time.`;
        return {
            subject: `These nights may be booked twice: ${t} (${b.code})`,
            text: `Hello ${user.username}, ${say}\n${t}, ${when}\nBooking ${b.code}: ${link}`,
            html: layout("These nights may be booked twice", p(`Hello ${esc(user.username)}, ${esc(say)}`) + p(`<strong>${esc(t)}</strong><br>${when}<br>Booking code: ${esc(b.code)}`), { url: link, label: "Open the booking" })
        };
    },
    // The host wrote, moved or updated the address and check-in details (services/stayGuide.js). The email never says what they
    // are: the booking page always shows the newest.
    stayGuide(user, b, what, link) {
        const t = b.snapshot && b.snapshot.title, when = `${dateStr(b.checkIn)} to ${dateStr(b.checkOut)}`;
        const [title, say] = what === "address" ? ["The address of your stay is here", "your host has added the exact address. Open your booking to see it."]
            : what === "moved" ? ["The address of your stay changed", "your host has changed the address or the map link. Please check it on your booking page before you travel."]
            : ["New check-in details", "your host has updated how you get in, the door code or the WiFi. See the newest on your booking page."];
        return {
            subject: `${title}: ${t} (${b.code})`,
            text: `Hello ${user.username}, ${say}\n${t}, ${when}\nBooking ${b.code}: ${link}`,
            html: layout(title, p(`Hello ${esc(user.username)}, ${say}`) + p(`<strong>${esc(t)}</strong><br>${when}<br>Booking code: ${esc(b.code)}`), { url: link, label: "Open your booking" })
        };
    },
    // Check-in se ek din pehle (guest)
    checkinReminderGuest(b, link, place = { address: "", more: false, missing: false }) {
        const t = b.snapshot && b.snapshot.title;
        const arrive = place.missing ? "Your host hasn't added the exact address yet. Please ask them now: send a message from your booking page."
            : place.more ? "How to get in, the door code and the WiFi are on your booking page." : "";
        return {
            subject: `Tomorrow: your stay at ${t} (${b.code})`,
            text: `Your stay at ${t} starts tomorrow, ${dateStr(b.checkIn)} (check-in from 2 PM). Booking code ${b.code}.${place.address ? "\nAddress: " + place.address : ""}${arrive ? "\n" + arrive : ""}\nYour e-ticket: ${link}`,
            html: layout("Your trip starts tomorrow", p(`Your stay at <strong>${esc(t)}</strong> starts on <strong>${dateStr(b.checkIn)}</strong>. Check-in is from 2 PM.`) +
                (place.address ? p(`Address: <strong>${esc(place.address)}</strong>`) : "") + (arrive ? p(esc(arrive)) : "") +
                p(`Booking code: <strong>${esc(b.code)}</strong>. Show the e-ticket QR code and a photo ID to your host.`) + p("Need to tell your host something? Send a message from your booking page."), { url: link, label: "Open e-ticket" })
        };
    },
    // Check-in se ek din pehle (host)
    checkinReminderHost(b, link, add = "") {
        const t = b.snapshot && b.snapshot.title, more = addAddress(add);
        return {
            subject: `Guest arriving tomorrow: ${b.guestName} (${b.code})`,
            text: `${b.guestName} arrives at ${t} tomorrow, ${dateStr(b.checkIn)}, for ${b.nights} night(s), ${b.guests} guest(s). Booking ${b.code}: ${link}${more.text}`,
            html: layout("A guest arrives tomorrow", p(`<strong>${esc(b.guestName)}</strong> arrives at <strong>${esc(t)}</strong> on ${dateStr(b.checkIn)}.`) +
                p(`${esc(b.nights)} night(s) · ${esc(b.guests)} guest(s) · Booking code ${esc(b.code)}`) + more.html + p("Check the guest in by scanning their QR code or entering the booking code on your host dashboard."), { url: link, label: "View booking" })
        };
    },
    // Checkout ke baad review ki yaad
    reviewReminder(b, link) {
        const t = b.snapshot && b.snapshot.title;
        return {
            subject: `How was your stay at ${t}?`,
            text: `Thanks for staying at ${t}. Tell other travellers how it was, with photos if you like: ${link}`,
            html: layout("How was your stay?", p(`Thanks for staying at <strong>${esc(t)}</strong>. A short review helps other travellers and your host. You can add your own photos too.`), { url: link, label: "Write a review" })
        };
    },
    // The host answered a guest's review
    reviewReply(listing, reply, link) {
        return {
            subject: `The host replied to your review of ${listing.title}`,
            text: `The host of ${listing.title} replied to your review:\n\n${reply}\n\n${link}`,
            html: layout("The host replied to your review", p(`About your stay at <strong>${esc(listing.title)}</strong>:`) + p(esc(reply).replace(/\n/g, "<br>")), { url: link, label: "See the reply" })
        };
    },
    // Booking par naya message
    newMessage(b, fromName, body, link) {
        const short = String(body || "").slice(0, 300);
        return {
            subject: `New message from ${fromName} (${b.code})`,
            text: `${fromName} wrote about booking ${b.code}:\n\n${short}\n\nReply: ${link}`,
            html: layout(`New message from ${fromName}`, p(`About booking <strong>${esc(b.code)}</strong> · ${esc(b.snapshot && b.snapshot.title)}`) +
                `<blockquote style="margin:0 0 14px;padding:12px 16px;background:#f7f7f7;border-radius:10px;color:#333;white-space:pre-wrap">${esc(short)}</blockquote>`, { url: link, label: "Reply" })
        };
    },
    // A question before booking, or the host's answer to it
    question(q, fromName, body, link, toHost) {
        const short = String(body || "").slice(0, 300), head = toHost ? `${fromName} has a question about your place` : `${fromName} answered your question`;
        return {
            subject: `${head}: ${q.title}`,
            text: `${fromName} wrote about ${q.title}:\n\n${short}\n\nReply: ${link}`,
            html: layout(head, p(`About <strong>${esc(q.title)}</strong>${q.checkIn ? ` · ${esc(q.checkIn)} to ${esc(q.checkOut)}` : ""}`) +
                `<blockquote style="margin:0 0 14px;padding:12px 16px;background:#f7f7f7;border-radius:10px;color:#333;white-space:pre-wrap">${esc(short)}</blockquote>`, { url: link, label: "Reply" })
        };
    },
    // Wishlist ki listing sasti hui
    priceDrop(listing, oldPrice, link) {
        return {
            subject: `Price drop: ${listing.title} is now ${rupee(listing.price)} a night`,
            text: `${listing.title} in ${listing.location} dropped from ${rupee(oldPrice)} to ${rupee(listing.price)} a night. ${link}\n\nTurn off price alerts on your profile page.`,
            html: layout("A place you saved is cheaper", p(`<strong>${esc(listing.title)}</strong> in ${esc(listing.location)} is now <strong>${rupee(listing.price)}</strong> a night (was <s>${rupee(oldPrice)}</s>).`) +
                p(`<span style="font-size:12px;color:#888">You get this because the place is on your wishlist. Turn off price alerts on your profile page.</span>`), { url: link, label: "See the place" })
        };
    },
    // Saved search mein nayi listings
    savedSearchMatches(name, listings, link) {
        const items = listings.slice(0, 6).map(l => `<li style="margin:0 0 6px"><strong>${esc(l.title)}</strong> · ${esc(l.location)} · ${rupee(l.price)}/night</li>`).join("");
        return {
            subject: `${listings.length} new stay${listings.length > 1 ? "s" : ""} for "${name}"`,
            text: `New stays for your saved search "${name}":\n` + listings.slice(0, 6).map(l => `- ${l.title}, ${l.location}, ${rupee(l.price)}/night`).join("\n") + `\n\nSee all: ${link}`,
            html: layout("New stays for your search", p(`New places match your saved search <strong>${esc(name)}</strong>:`) + `<ul style="padding-left:18px;color:#444">${items}</ul>`, { url: link, label: "See them all" })
        };
    },
    // Support request par Stayora team ka jawab
    supportReply(ticket, ref, body, link) {
        const short = String(body || "").slice(0, 600);
        return {
            subject: `Stayora support replied: ${ref} ${ticket.subject}`,
            text: `Our support team replied to your request ${ref} ("${ticket.subject}"):\n\n${short}\n\nReply or mark it solved: ${link}`,
            html: layout("Our support team replied", p(`About your request <strong>${esc(ref)}</strong>: ${esc(ticket.subject)}`) +
                `<blockquote style="margin:0 0 14px;padding:12px 16px;background:#f7f7f7;border-radius:10px;color:#333;white-space:pre-wrap">${esc(short)}</blockquote>`, { url: link, label: "Open your request" })
        };
    },
    // Naya support request (SUPPORT_NOTIFY_EMAIL par admin ko)
    supportNew(ticket, ref, categoryLabel, link) {
        return {
            subject: `${ticket.urgent ? "[Urgent] " : ""}New support request ${ref}: ${ticket.subject}`,
            text: `${ticket.userName} opened ${ref} (${categoryLabel}${ticket.bookingCode ? ", booking " + ticket.bookingCode : ""}): ${ticket.subject}\n\n${link}`,
            html: layout("New support request", p(`<strong>${esc(ticket.userName)}</strong> opened <strong>${esc(ref)}</strong> · ${esc(categoryLabel)}${ticket.bookingCode ? " · booking " + esc(ticket.bookingCode) : ""}`) + p(esc(ticket.subject)), { url: link, label: "Open in admin" })
        };
    },
    // Admin ki warning
    accountWarning(user, reason, link) {
        return {
            subject: "A warning about your Stayora account",
            text: `Hi ${user.username}, our team reviewed a report about your account or content.\n\nReason: ${reason}\n\nPlease follow the Stayora terms. Repeated problems can lead to suspension. ${link}`,
            html: layout("A warning about your account", p(`Hi ${esc(user.username)}, our team reviewed a report about your account or content.`) +
                p(`<strong>Reason:</strong> ${esc(reason)}`) + p("Please follow the Stayora terms. Repeated problems can lead to suspension."), { url: link, label: "Read the terms" })
        };
    },
    // Refund status changed (initiated / processed / failed / being checked). info = refunds.explain(b)
    refundUpdate(user, b, info, link, paymentRef) {
        const c = b.cancel || {};
        const head = { initiated: "Your Stayora Refund Has Been Initiated", processed: c.refundTest ? "Your Stayora Test Refund Has Been Processed" : "Your Stayora Refund Has Been Processed", failed: "Your refund needs our help", attention: "Update on your Stayora refund" }[c.refundStatus] || "Update on your Stayora refund";
        const rows = [["Booking", b.code], ["Stay", b.snapshot && b.snapshot.title], ["Refund amount", rupee(c.refundAmount)], ["Original payment", paymentRef], ["Refund ID", c.refundId], ["Bank reference (ARN)", c.refundArn], ["Status", info.label]].filter(r => r[1]);
        const table = `<table cellpadding="0" cellspacing="0" style="width:100%;margin:0 0 14px;border-collapse:collapse">${rows.map(r => `<tr><td style="padding:7px 0;color:#717171;border-bottom:1px solid #f0f0f0">${esc(r[0])}</td><td style="padding:7px 0;text-align:right;font-weight:700;border-bottom:1px solid #f0f0f0">${esc(r[1])}</td></tr>`).join("")}</table>`;
        const lines = [info.next, info.timeline].filter(Boolean);
        return {
            subject: head,
            text: `Hello ${user.username}, ${head.toLowerCase()}.\n\n${rows.map(r => r[0] + ": " + r[1]).join("\n")}\n\n${lines.join("\n\n")}\n\nTrack it: ${link}`,
            html: layout(head, p(`Hello ${esc(user.username)},`) + table + lines.map(l => p(esc(l))).join("") + p("Thank you for choosing Stayora."), { url: link, label: "Track your refund" })
        };
    },
    // New support request (to the user who opened it)
    supportCreated(ticket, link) {
        const refund = ticket.category === "refund";
        const head = refund ? "Update regarding your Stayora refund" : "We received your support request";
        const body = refund ? "We understand that you are waiting for your refund. We have received your request and are checking the latest status with our payment provider. We will keep you updated here." : "Our support team will reply in your request. You will get an email when they do.";
        return {
            subject: `${head} (${ticket.ref})`,
            text: `${body}\n\nYour support request ID is ${ticket.ref}: ${ticket.subject}\n\n${link}`,
            html: layout(head, p(esc(body)) + p(`Your support request ID is <strong>${esc(ticket.ref)}</strong>: ${esc(ticket.subject)}`) + p("Thank you for your patience."), { url: link, label: "Open your request" })
        };
    },
    // Request solved (with what was done) or reopened
    supportStatus(ticket, kind, note, link) {
        const head = kind === "resolved" ? "Your support request is solved" : kind === "reopened" ? "Your support request is open again" : "Your support request was escalated";
        const body = kind === "resolved" ? "Our team marked your request as solved. If the problem is not fixed, open the request and press \"Not solved, reopen\"."
            : kind === "reopened" ? "Your request is open again and our team will look at it." : "Your request has been passed to a senior member of our team, who will reply soon.";
        return {
            subject: `${head}: ${ticket.ref}`,
            text: `${body}${note ? "\n\nResolution: " + note : ""}\n\n${link}`,
            html: layout(head, p(`About your request <strong>${esc(ticket.ref)}</strong>: ${esc(ticket.subject)}`) + (note ? `<blockquote style="margin:0 0 14px;padding:12px 16px;background:#f7f7f7;border-radius:10px;color:#333;white-space:pre-wrap">${esc(String(note).slice(0, 600))}</blockquote>` : "") + p(esc(body)), { url: link, label: "Open your request" })
        };
    },
    // Payment did not go through (no booking was confirmed)
    // link: the checkout while the dates are still held, otherwise the listing (choose dates again)
    /** @param {any} b @param {string} reason @param {string} link @param {{ name?: string, held?: boolean }} [opts] */
    paymentFailed(b, reason, link, { name, held } = {}) {
        const rows = [["Booking ID", b.code], ["Property", b.snapshot && b.snapshot.title], ["Dates", `${dateStr(b.checkIn)} to ${dateStr(b.checkOut)}`], ["Amount", rupee(b.total)], ["Reason", reason]];
        const retry = held ? "You can try the payment again while we hold your dates." : "Your hold on these dates has ended, so please choose your dates again.";
        return {
            subject: "Payment Unsuccessful – Stayora",
            text: `Hello ${name || "there"}, we're sorry: your payment could not be completed, so no booking has been confirmed.\n\n${rowsText(rows)}\n\n${retry} If money was deducted from your account, contact support from your booking page and we will check it with the payment provider.\n\n${link}`,
            html: layout("We're sorry, your payment didn't go through", p(`Hello ${esc(name || "there")}, your payment could not be completed, so no booking has been confirmed.`) + rowsTable(rows) +
                p(esc(retry)) + p("If money was deducted from your account, contact support from your booking page and we will check it with the payment provider."), { url: link, label: held ? "Retry payment" : "Choose dates again" })
        };
    },
    // A second payment for a booking that was already paid was sent back
    duplicateRefund(user, b, pay, r, link) {
        const rows = [["Booking ID", b.code], ["Property", b.snapshot && b.snapshot.title], ["Refund amount", rupee(pay.amount)], ["Original payment", pay.providerPaymentId], ["Refund ID", r.id], ["Status", r.status === "processed" ? "Refund processed" : "Refund initiated"]];
        const note = r.test ? "Test mode: no real money was charged or returned." : "The payment provider is sending it back to your account. Your bank decides when it shows up.";
        return {
            subject: "Your Stayora Refund Has Been Initiated",
            text: `Hello ${user.username}, booking ${b.code} was already paid, so we refunded the extra payment.\n\n${rowsText(rows)}\n\n${note}\n\n${link}`,
            html: layout("We refunded an extra payment", p(`Hello ${esc(user.username)}, booking <strong>${esc(b.code)}</strong> was already paid, so we sent the extra payment back.`) + rowsTable(rows) + p(esc(note)), { url: link, label: "See your payments" })
        };
    },
    // Admin approved or turned down a new listing
    listingDecision(user, listing, approved, reason, link) {
        const head = approved ? "Your listing is live" : "Your listing was not approved";
        const msg = approved
            ? `Good news! "${listing.title}" was approved and guests can now find and book it.`
            : `"${listing.title}" was not approved.`;
        const fix = approved ? "" : "You can edit the listing and it will be sent for review again.";
        return {
            subject: approved ? `Approved: ${listing.title}` : `Not approved: ${listing.title}`,
            text: `Hi ${user.username}, ${msg}${reason ? "\n\nReason: " + reason : ""}${fix ? "\n\n" + fix : ""}\n\n${link}`,
            html: layout(head, p(`Hi ${esc(user.username)}, ${esc(msg)}`) + (reason ? p(`<strong>Reason:</strong> ${esc(reason)}`) : "") + (fix ? p(fix) : ""), { url: link, label: approved ? "View listing" : "Edit listing" })
        };
    }
};

module.exports = { sendMail, templates, outbox, smtpOn, esc, isProd };
