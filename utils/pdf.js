// Payment ke baad milne wali PDF slip (e-ticket) + QR code. Host QR scan karke guest ko check-in kara sakta hai.
// pdfkit ka built-in Helvetica font rupee symbol nahi dikhata, isliye amount "INR 12,345" likha jata hai.
const PDFDocument = require("pdfkit");
const QRCode = require("qrcode");
const { codeSig } = require("./crypto.js");

const inr = (n) => "INR " + (Number(n) || 0).toLocaleString("en-IN");
const dstr = (d) => new Date(d).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const tstr = (d) => new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });
const clean = (s) => String(s === undefined || s === null ? "" : s).replace(/[^\x20-\x7E -ÿ]/g, "?");   // Helvetica ke bahar ke akshar "?" ban jate hain

function verifyUrl(baseUrl, code) {
    return `${baseUrl.replace(/\/$/, "")}/verify/${encodeURIComponent(code)}?s=${codeSig(code)}`;
}

// booking: Booking doc/object, payment: Payment doc/object ya null, extra: { hostName, baseUrl }
async function buildSlip(booking, payment, extra = {}) {
    const baseUrl = extra.baseUrl || process.env.BASE_URL || "http://localhost:3000";
    const url = verifyUrl(baseUrl, booking.code);
    const qr = await QRCode.toBuffer(url, { type: "png", width: 320, margin: 1, errorCorrectionLevel: "M" });

    const doc = new PDFDocument({ size: "A4", margin: 0, info: { Title: "Stayora e-ticket " + booking.code, Author: "Stayora" } });
    const chunks = [];
    doc.on("data", (c) => chunks.push(c));
    const done = new Promise((resolve, reject) => { doc.on("end", () => resolve(Buffer.concat(chunks))); doc.on("error", reject); });

    const W = doc.page.width, M = 44;
    const RED = "#ff385c", INK = "#222222", MUTE = "#6a6a6a", LINE = "#ebebeb";

    // Header band
    const g = doc.linearGradient(0, 0, W, 0); g.stop(0, "#ff385c").stop(1, "#ff7a45");
    doc.rect(0, 0, W, 96).fill(g);
    doc.fillColor("#fff").font("Helvetica-Bold").fontSize(26).text("Stayora", M, 30);
    doc.font("Helvetica").fontSize(11).text("E-ticket / Booking confirmation", M, 62);
    const cancelled = booking.status === "cancelled";
    doc.roundedRect(W - M - 120, 34, 120, 28, 14).fill(cancelled ? "#7a1230" : "#ffffff");
    doc.fillColor(cancelled ? "#fff" : "#067647").font("Helvetica-Bold").fontSize(11).text(cancelled ? "CANCELLED" : "CONFIRMED", W - M - 120, 43, { width: 120, align: "center" });

    // Booking code + QR
    let y = 124;
    doc.fillColor(MUTE).font("Helvetica").fontSize(10).text("BOOKING CODE", M, y);
    doc.fillColor(INK).font("Helvetica-Bold").fontSize(30).text(clean(booking.code), M, y + 14);
    doc.fillColor(MUTE).font("Helvetica").fontSize(10).text("Show this code or the QR at check-in.", M, y + 54);
    doc.image(qr, W - M - 130, y - 6, { width: 130 });
    doc.fillColor(MUTE).fontSize(8).text("Scan to verify", W - M - 130, y + 126, { width: 130, align: "center" });

    y = 280;
    doc.moveTo(M, y).lineTo(W - M, y).strokeColor(LINE).lineWidth(1).stroke();

    // Stay
    y += 18;
    const snap = booking.snapshot || {};
    doc.fillColor(MUTE).font("Helvetica-Bold").fontSize(9).text("YOUR STAY", M, y);
    doc.fillColor(INK).font("Helvetica-Bold").fontSize(16).text(clean(snap.title || "Stay"), M, y + 14, { width: W - 2 * M });
    doc.fillColor(MUTE).font("Helvetica").fontSize(11).text(clean([snap.location, snap.country].filter(Boolean).join(", ")), M, doc.y + 2);
    if (extra.hostName) doc.text("Hosted by " + clean(extra.hostName), M, doc.y + 2);

    // Dates grid
    y = doc.y + 18;
    const col = (x, label, value, sub) => {
        doc.fillColor(MUTE).font("Helvetica-Bold").fontSize(9).text(label, x, y);
        doc.fillColor(INK).font("Helvetica-Bold").fontSize(12.5).text(value, x, y + 13, { width: 150 });
        if (sub) doc.fillColor(MUTE).font("Helvetica").fontSize(9.5).text(sub, x, y + 31, { width: 150 });
    };
    col(M, "CHECK-IN", dstr(booking.checkIn), "From 2:00 PM");
    col(M + 160, "CHECKOUT", dstr(booking.checkOut), "Before 11:00 AM");
    col(M + 320, "GUESTS", String(booking.guests), booking.nights + (booking.nights > 1 ? " nights" : " night"));
    y += 62;

    // Guest
    doc.fillColor(MUTE).font("Helvetica-Bold").fontSize(9).text("GUEST", M, y);
    doc.fillColor(INK).font("Helvetica").fontSize(11.5).text(clean(booking.guestName || ""), M, y + 13);
    doc.fillColor(MUTE).fontSize(10).text(clean(booking.guestEmail || ""), M, y + 29);
    y += 62;

    // Price box
    doc.roundedRect(M, y, W - 2 * M, 150, 12).fillAndStroke("#fafafa", LINE);
    let py = y + 16;
    const row = (label, value, bold) => {
        doc.fillColor(bold ? INK : "#444").font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(bold ? 13 : 11).text(label, M + 18, py);
        doc.text(value, M + 18, py, { width: W - 2 * M - 36, align: "right" });
        py += bold ? 22 : 19;
    };
    row(`${inr(booking.pricePerNight)} x ${booking.nights} night${booking.nights > 1 ? "s" : ""}`, inr(booking.subtotal));
    row("Service fee", inr(booking.serviceFee));
    row(`GST (${Math.round((booking.taxRate || 0) * 100)}%)`, inr(booking.tax));
    doc.moveTo(M + 18, py + 2).lineTo(W - M - 18, py + 2).strokeColor(LINE).stroke(); py += 10;
    row("Total paid", inr(booking.total), true);
    if (payment) {
        const how = payment.method === "card" ? `${(payment.brand || "card").toUpperCase()} card ending ${payment.last4 || "----"}` : (payment.method || "online").toUpperCase();
        doc.fillColor(MUTE).font("Helvetica").fontSize(9).text(`Paid via ${how}  |  Ref: ${clean(payment.providerPaymentId || "-")}  |  ${tstr(payment.createdAt || new Date())}`, M + 18, py + 2, { width: W - 2 * M - 36 });
    }
    y += 172;

    // Check-in info
    doc.fillColor(MUTE).font("Helvetica-Bold").fontSize(9).text("AT CHECK-IN", M, y);
    doc.fillColor("#444").font("Helvetica").fontSize(10).text(
        "1. Show this e-ticket (printed or on your phone) and a valid photo ID to your host.\n" +
        "2. The host scans the QR code or enters the booking code to confirm your arrival.\n" +
        "3. Cancellation: full refund 7+ days before check-in, 50% of room charges 2 to 7 days before, none after that.",
        M, y + 14, { width: W - 2 * M, lineGap: 3 });

    // Footer
    doc.moveTo(M, 790).lineTo(W - M, 790).strokeColor(LINE).stroke();
    doc.fillColor(MUTE).fontSize(8).text("Computer-generated e-ticket. Verify: " + clean(url), M, 798, { width: W - 2 * M, align: "center" });
    doc.text("Stayora is a learning project. Payments made in test mode are not real transactions.", M, 810, { width: W - 2 * M, align: "center" });

    doc.end();
    return done;
}

module.exports = { buildSlip, verifyUrl };
