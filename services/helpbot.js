// Smart Help bot: bina AI ke, bilkul free. User ka sawaal (English / Hinglish / Hindi) pehchano, phir uski ASLI
// bookings dekh kar jawab do (refund kab aayega, payment ka kya hua, ticket kahan hai ...).
// detectIntent() aur answer() pure functions hain (database nahi chhoote), isliye unit test aasaan.
const pricing = require("../utils/pricing.js");

const INTENTS = {
    refund: "Refund status",
    payment: "Money taken, no booking",
    booking: "Booking not working",
    dates: "Change my dates",
    cancel: "Cancel a booking",
    ticket: "My e-ticket / check-in",
    address: "Address, door code, WiFi",
    host: "Talk to my host",
    account: "Login or password",
    safety: "Safety problem"
};

// Har intent ke shabd. Pehla match jeetta hai, isliye zyada khaas wale (refund, payment) upar.
/** @type {Array<[string, string[]]>} */
const WORDS = [
    ["safety", ["unsafe", "danger", "emergency", "harass", "police", "fire", "theft", "chori", "khatra", "suraksha", "असुरक्षित", "खतरा", "पुलिस", "सुरक्षा"]],
    ["refund", ["refund", "money back", "paisa wapas", "paise wapas", "paisa nahi aaya", "paise nahi aaye", "rifund", "रिफंड", "पैसा वापस", "पैसे वापस"]],
    ["payment", ["payment", "paid", "deduct", "debited", "kat gaya", "kat gaye", "cut", "charged", "upi", "card", "transaction", "भुगतान", "पेमेंट", "कट गया", "कट गए"]],
    ["dates", ["change date", "change my date", "change the date", "change booking date", "reschedule", "other dates", "new dates", "date badal", "dates badal", "date badl", "date change", "dates change", "तारीख बदल", "तारीखें बदल"]],
    ["cancel", ["cancel", "radd", "रद्द", "कैंसल"]],
    ["address", ["exact address", "full address", "house address", "address of", "address kya", "address kaha", "address nahi", "address batao", "door code", "lock code", "key box", "keybox", "the key", "chabi", "wifi", "wi-fi", "how to get in", "how to reach", "how do i reach", "directions", "ghar ka pata", "poora pata", "pura pata", "kaise pahunch", "kaise pahuch", "पूरा पता", "सही पता", "घर का पता", "चाबी", "कोड क्या", "वाई-फ़ाई", "वाईफाई", "कैसे पहुँच"]],
    ["ticket", ["ticket", "e-ticket", "qr", "check in", "check-in", "checkin", "booking code", "slip", "invoice", "टिकट", "चेक इन"]],
    ["host", ["host", "owner", "contact", "message", "call host", "malik", "होस्ट", "मालिक"]],
    ["account", ["login", "log in", "password", "sign in", "otp", "email verify", "email address", "verify", "account", "लॉगिन", "पासवर्ड", "अकाउंट"]],
    ["booking", ["book", "booking", "reserve", "dates", "not working", "error", "nahi ho rahi", "nahi ho raha", "available", "बुकिंग", "बुक"]],
    ["address", ["address", "पता"]]
];

function detectIntent(text) {
    const t = String(text || "").toLowerCase().slice(0, 500);
    if (!t.trim()) return null;
    for (const [intent, words] of WORDS) if (words.some(w => t.includes(w))) return intent;
    return null;
}

const inr = (n) => "₹" + (Number(n) || 0).toLocaleString("en-IN");
const day = (d) => d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "";
const when = (d) => d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" }) : "";
const link = (label, href) => ({ label, href });
const title = (b) => (b.snapshot && b.snapshot.title) || "your stay";
const addWorkingDays = (d, n) => { const x = new Date(d); let k = 0; while (k < n) { x.setDate(x.getDate() + 1); const w = x.getDay(); if (w !== 0 && w !== 6) k++; } return x; };

// bookings: is user ki (guest wali) bookings, nayi pehle. user null = login nahi kiya.
/** @param {string} intent @param {{ user?: any, bookings?: any[], now?: Date }} [ctx] */
function answer(intent, { user, bookings = [], now = new Date() } = {}) {
    const lines = [], actions = [];
    const need = (m) => ({ lines: [m], actions: [link("Log in", "/login?next=/support")] });
    const mine = bookings.map(b => ({ ...b, stage: pricing.stageOf(b, now) }));

    switch (intent) {
        case "refund": {
            if (!user) return need("Log in and I will check the refund for your booking right here.");
            const c = mine.find(b => b.status === "cancelled" && b.paymentStatus !== "unpaid");
            if (!c) { lines.push("You have no cancelled paid bookings, so there is no refund pending."); break; }
            const r = c.cancel || {};
            if (r.refundStatus === "failed") {
                lines.push(`The automatic refund of ${inr(r.refundAmount)} for ${c.code} (${title(c)}) did not go through. Our team has been alerted.`);
                lines.push("Please open a support request so we can send it to you manually.");
                actions.push(link("Report refund problem", `/support/new?category=refund&booking=${c._id}`));
            } else if (!r.refundAmount) {
                lines.push(`Booking ${c.code} (${title(c)}) was cancelled on ${when(r.at)}. Under the cancellation policy no refund was due for it.`);
                lines.push(pricing.cancellationPolicyText());
            } else {
                const by = addWorkingDays(r.at || now, 7);
                lines.push(`Your refund of ${inr(r.refundAmount)} for ${c.code} (${title(c)}) was started on ${when(r.at)}.`);
                lines.push(now > by
                    ? "It is now more than 7 working days. Please check your bank statement; if it is still not there, open a support request with the statement."
                    : `Banks usually take 5 to 7 working days. You should see it by ${when(by)}.`);
                if (now > by) actions.push(link("Report refund problem", `/support/new?category=refund&booking=${c._id}`));
            }
            actions.push(link("Open booking", `/bookings/${c._id}`));
            break;
        }
        case "payment": {
            if (!user) return need("Log in and I will check what happened to your payment.");
            const b = mine[0];
            if (!b) { lines.push("I can't find any booking on your account. If money was taken from your bank without a booking, it comes back automatically in 5 to 7 working days."); break; }
            if (b.paymentStatus === "paid" && b.status === "confirmed") {
                lines.push(`Good news: your payment for ${b.code} (${title(b)}) went through and the booking is confirmed.`);
                actions.push(link("Open e-ticket", `/bookings/${b._id}`));
            } else if (b.stage === "pending_payment") {
                lines.push(`Your booking ${b.code} is waiting for payment. Nothing is confirmed yet. You can finish paying now.`);
                actions.push(link("Continue to pay", `/bookings/${b._id}/checkout`));
            } else {
                lines.push(`Your last booking ${b.code} (${title(b)}) was not paid in time, so it was not confirmed.`);
                lines.push("If money was taken from your bank for it, the bank returns it automatically in 5 to 7 working days. You don't need to do anything.");
                actions.push(link("Report payment problem", `/support/new?category=payment&booking=${b._id}`));
            }
            break;
        }
        case "booking": {
            lines.push("Common reasons a booking does not go through:");
            if (user && user.emailVerified === false) lines.push("• Your email is not verified yet. Verify it first (link below).");
            lines.push("• Someone else booked those dates. Booked dates are crossed out in the calendar; pick other dates or see similar places.");
            lines.push("• The place has a minimum number of nights or a guest limit.");
            lines.push("• After you press Reserve you have 15 minutes to pay; after that the dates are released.");
            if (user && user.emailVerified === false) actions.push(link("Verify email", "/profile#verify"));
            actions.push(link("Browse stays", "/listings"));
            break;
        }
        case "dates": {
            if (!user) return need("Log in and I will check whether your dates can be changed.");
            const up = mine.filter(b => b.stage === "confirmed").sort((a, b) => +new Date(a.checkIn) - +new Date(b.checkIn));
            if (!up.length) { lines.push("You have no upcoming confirmed booking to move."); break; }
            lines.push("You can move a booking to other free dates yourself, up to " + pricing.RULES.FULL_REFUND_HOURS / 24 + " days before check-in. If the new dates cost more you pay the difference, and if they cost less you get it back.");
            lines.push("Open the booking and press Change dates.");
            up.slice(0, 3).forEach(b => actions.push(link(`${b.code}, ${day(b.checkIn)}`, `/bookings/${b._id}`)));
            break;
        }
        case "cancel": {
            if (!user) return need("Log in and I will show you how much you would get back.");
            const up = mine.find(b => b.stage === "confirmed");
            if (!up) { lines.push("You have no upcoming confirmed booking to cancel."); break; }
            const r = pricing.refundFor(up, "guest", now);
            lines.push(`Your next booking is ${up.code} (${title(up)}), check-in ${day(up.checkIn)}.`);
            lines.push(`If you cancel now: ${r.label}${r.amount ? " (" + inr(r.amount) + ")" : ""}.`);
            lines.push("To cancel, open the booking and press Cancel booking.");
            actions.push(link("Open booking", `/bookings/${up._id}`));
            break;
        }
        case "ticket": {
            if (!user) return need("Log in to see your e-ticket.");
            const up = mine.find(b => b.stage === "confirmed" || b.stage === "checked_in");
            if (!up) { lines.push("You have no upcoming confirmed booking, so there is no e-ticket right now."); actions.push(link("My trips", "/trips")); break; }
            lines.push(`Your booking code is ${up.code} for ${title(up)}, check-in ${day(up.checkIn)}.`);
            lines.push("Show the QR code or this code to your host at check-in, with a photo ID.");
            actions.push(link("Download e-ticket (PDF)", `/bookings/${up._id}/slip.pdf`), link("Open booking", `/bookings/${up._id}`));
            break;
        }
        case "address": {
            if (!user) return need("Log in and I will show you where to find it.");
            const up = mine.filter(b => b.stage === "confirmed" || b.stage === "checked_in").sort((a, b) => +new Date(a.checkIn) - +new Date(b.checkIn))[0];
            if (!up) { lines.push("You have no upcoming confirmed booking. You get the exact address of a stay when your booking is confirmed."); actions.push(link("Find a stay", "/listings")); break; }
            lines.push(`Open your booking ${up.code} (${title(up)}) and go to Address and check-in. The exact address is there.`);
            lines.push(`If your host added a door code, the WiFi or how to get in, you see them in the same place from ${pricing.RULES.HALF_REFUND_HOURS / 24} days before check-in.`);
            lines.push("Is something missing? Message your host from the same page.");
            actions.push(link("Open booking", `/bookings/${up._id}#arrive`), link("Message host", `/bookings/${up._id}#chat`));
            break;
        }
        case "host": {
            if (!user) return need("Log in to message your host.");
            const b = mine.find(x => x.status === "confirmed") || mine[0];
            if (!b) { lines.push("Open a stay and press Ask the host. You can write to the host before you book."); actions.push(link("Find a stay", "/listings")); break; }
            lines.push(`You can message the host of ${title(b)} directly from the booking page. They usually reply within 24 hours.`);
            actions.push(link("Message host", `/bookings/${b._id}#chat`));
            break;
        }
        case "account":
            lines.push("Forgot your password? Reset it with your email. Not getting the verification email? Check spam, or send it again from your profile.");
            actions.push(link("Reset password", "/forgot"), link("Profile and security", "/profile"));
            break;
        case "safety":
            lines.push("If you are in danger right now, call 112 (India emergency) first.");
            lines.push("Then tell us what happened. Safety requests are answered first.");
            actions.push(link("Report safety problem", "/support/new?category=safety"));
            break;
        default:
            lines.push("Sorry, I didn't understand that. Pick one of the topics below, or talk to our team.");
    }
    return { lines, actions };
}

module.exports = { INTENTS, detectIntent, answer };
