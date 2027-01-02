// Payment ke baad milne wali PDF slip (e-ticket) + QR code. Host QR scan karke guest ko check-in kara sakta hai.
// pdfkit ka built-in Helvetica font rupee symbol nahi dikhata, isliye amount "INR 12,345" likha jata hai.
// pdfkit and qrcode load on the first PDF, not at startup (faster cold starts; most requests never make a PDF)
const newPdf = (opts) => new (require("pdfkit"))(opts);
const QRCode = { toBuffer: (...a) => require("qrcode").toBuffer(...a) };
const { codeSig } = require("./crypto.js");
const { cancellationPolicyText } = require("./pricing.js");

const inr = (n) => "INR " + (Number(n) || 0).toLocaleString("en-IN");
const dstr = (d) => new Date(d).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const tstr = (d) => new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });
const istDay = (at) => dstr(new Date(new Date(at).getTime() + 330 * 60000));   // the day in India of a moment in time (stays are saved as plain days and use dstr)
const clean = (s) => String(s === undefined || s === null ? "" : s).replace(/[^\x20-\x7E -ÿ]/g, "?");   // Helvetica ke bahar ke akshar "?" ban jate hain

// An address as the built-in font can print it. "" when it has letters the font doesn't know (Hindi): then the ticket points to the booking page
function printable(s) {
    const t = String(s).replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2010-\u2015\u2212]/g, "-").replace(/\u2026/g, "...");
    return clean(t) === t ? t : "";
}

// Price ki lines (weekend raatein, lambe stay ki chhoot, coupon ke saath). Total alag se.
function priceRows(b) {
    const n = (k) => `${k} night${k > 1 ? "s" : ""}`;
    const wk = Number(b.weekendNights) || 0;
    const wd = typeof b.weekdayNights === "number" ? b.weekdayNights : b.nights - wk;
    const rows = [];
    if (wk > 0) {
        if (wd > 0) rows.push([`${inr(b.pricePerNight)} x ${n(wd)}`, inr(b.pricePerNight * wd)]);
        rows.push([`${inr(b.weekendPrice)} x ${n(wk)} (weekend)`, inr(b.weekendPrice * wk)]);
    } else {
        rows.push([`${inr(b.pricePerNight)} x ${n(b.nights)}`, inr(b.baseAmount || b.subtotal)]);
    }
    if (b.lengthDiscount > 0) rows.push([`Long stay discount (${Math.round(b.lengthDiscountRate * 100)}%)`, "- " + inr(b.lengthDiscount)]);
    rows.push(["Service fee", inr(b.serviceFee)]);
    rows.push([`GST (${Math.round((b.taxRate || 0) * 100)}%)`, inr(b.tax)]);
    if (b.couponDiscount > 0) rows.push([`Coupon ${clean(b.couponCode)}`, "- " + inr(b.couponDiscount)]);
    return rows;
}

function verifyUrl(baseUrl, code) {
    return `${baseUrl.replace(/\/$/, "")}/verify/${encodeURIComponent(code)}?s=${codeSig(code)}`;
}

// "Dates changed on ..." with the money that was paid or sent back for it ("" when the dates were never changed)
function changeNote(b) {
    const list = b.dateChanges || [], last = list[list.length - 1];
    if (!last) return "";
    const more = list.reduce((n, m) => n + Math.max(0, m.diff || 0), 0), less = list.reduce((n, m) => n + Math.max(0, -(m.diff || 0)), 0);
    return `Dates changed on ${tstr(last.at)}.` + (more ? ` Paid afterwards: ${inr(more)}.` : "") + (less ? ` Sent back: ${inr(less)}.` : "");
}

// booking: Booking doc/object, payment: Payment doc/object ya null, extra: { hostName, baseUrl, address (one line, only for the guest and the host) }
// Payments from before the "test" field existed were all test payments (no real money was ever taken then)
const isTestPayment = (p) => !(p && p.test === false);

async function buildSlip(booking, payment, extra = {}) {
    const baseUrl = extra.baseUrl || process.env.BASE_URL || "http://localhost:3000";
    const url = verifyUrl(baseUrl, booking.code);
    const qr = await QRCode.toBuffer(url, { type: "png", width: 320, margin: 1, errorCorrectionLevel: "M" });

    const doc = newPdf({ size: "A4", margin: 0, info: { Title: "Stayora e-ticket " + booking.code, Author: "Stayora" } });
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
    if (extra.address) {
        const text = printable(extra.address) || "You find the address on your booking page on Stayora.", box = { width: W - 2 * M - 154, lineGap: 1.5 };
        doc.fillColor(MUTE).font("Helvetica-Bold").fontSize(9).text("ADDRESS", M, y + 74);
        doc.fillColor(INK).font("Helvetica");
        for (let size = 11; doc.fontSize(size).heightOfString(text, box) > 66 && size > 6; size -= 0.5);   // a long address gets smaller letters, never cut off
        doc.text(text, M, y + 87, box);
    }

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
    const lines = priceRows(booking);
    const note = changeNote(booking);
    const boxH = Math.max(150, 16 + lines.length * 19 + 10 + 22 + (payment ? 22 : 6) + (note ? 13 : 0) + 8);
    doc.roundedRect(M, y, W - 2 * M, boxH, 12).fillAndStroke("#fafafa", LINE);
    let py = y + 16;
    const row = (label, value, bold) => {
        doc.fillColor(bold ? INK : "#444").font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(bold ? 13 : 11).text(label, M + 18, py);
        doc.text(value, M + 18, py, { width: W - 2 * M - 36, align: "right" });
        py += bold ? 22 : 19;
    };
    for (const [label, value] of lines) row(label, value);
    doc.moveTo(M + 18, py + 2).lineTo(W - M - 18, py + 2).strokeColor(LINE).stroke(); py += 10;
    row("Total paid", inr(booking.total), true);
    if (payment) {
        const how = payment.method === "card" ? `${(payment.brand || "card").toUpperCase()} card ending ${payment.last4 || "----"}` : (payment.method || "online").toUpperCase();
        doc.fillColor(MUTE).font("Helvetica").fontSize(9).text(`Paid via ${how}  |  Ref: ${clean(payment.providerPaymentId || "-")}  |  ${tstr(payment.createdAt || new Date())}`, M + 18, py + 2, { width: W - 2 * M - 36 });
        if (note) doc.text(note, M + 18, py + 15, { width: W - 2 * M - 36 });
    }
    y += boxH + 22;

    // Check-in info
    doc.fillColor(MUTE).font("Helvetica-Bold").fontSize(9).text("AT CHECK-IN", M, y);
    doc.fillColor("#444").font("Helvetica").fontSize(10).text(
        "1. Show this e-ticket (printed or on your phone) and a valid photo ID to your host.\n" +
        "2. The host scans the QR code or enters the booking code to confirm your arrival.\n" +
        "3. Cancellation: " + cancellationPolicyText(),
        M, y + 14, { width: W - 2 * M, lineGap: 3 });

    // Footer
    doc.moveTo(M, 790).lineTo(W - M, 790).strokeColor(LINE).stroke();
    doc.fillColor(MUTE).fontSize(8).text("Computer-generated e-ticket. Verify: " + clean(url), M, 798, { width: W - 2 * M, align: "center" });
    // Only test payments say so; a real payment's ticket doesn't carry a test notice
    if (isTestPayment(payment)) doc.text("Test mode: this payment was not a real transaction and no money was charged.", M, 810, { width: W - 2 * M, align: "center" });

    doc.end();
    return done;
}

// ---------- Tax invoice ----------
// Invoice number booking code aur financial year (Apr-Mar) se: INV/2026-27/ABC123 (har booking ka ek, kabhi nahi badalta)
function invoiceNumber(booking) {
    const d = new Date(new Date(booking.createdAt || Date.now()).getTime() + 330 * 60000);   // IST
    const y = d.getUTCFullYear(), fy = d.getUTCMonth() >= 3 ? y : y - 1;
    return `INV/${fy}-${String((fy + 1) % 100).padStart(2, "0")}/${String(booking.code).replace(/^STY-/, "")}`;
}

// booking, payment (ya null), extra: { hostName, location }
async function buildInvoice(booking, payment, extra = {}) {
    const doc = newPdf({ size: "A4", margin: 0, info: { Title: "Stayora tax invoice " + booking.code, Author: "Stayora" } });
    const chunks = [];
    doc.on("data", (c) => chunks.push(c));
    const done = new Promise((resolve, reject) => { doc.on("end", () => resolve(Buffer.concat(chunks))); doc.on("error", reject); });
    const W = doc.page.width, M = 44, INK = "#222222", MUTE = "#6a6a6a", LINE = "#dddddd";
    const gstin = process.env.STAYORA_GSTIN || "";
    const legal = process.env.STAYORA_LEGAL_NAME || "Stayora";
    const address = process.env.STAYORA_ADDRESS || "India";
    const snap = booking.snapshot || {};
    const no = booking.invoiceNo || invoiceNumber(booking);

    doc.fillColor("#ff385c").font("Helvetica-Bold").fontSize(24).text("Stayora", M, 40);
    doc.fillColor(INK).fontSize(16).text("TAX INVOICE", M, 44, { width: W - 2 * M, align: "right" });
    doc.fillColor(MUTE).font("Helvetica").fontSize(9.5)
        .text(`Invoice no: ${clean(no)}`, M, 66, { width: W - 2 * M, align: "right" })
        .text(`Invoice date: ${istDay(payment && payment.createdAt || booking.createdAt || new Date())}`, { width: W - 2 * M, align: "right" })
        .text(`Booking: ${clean(booking.code)}`, { width: W - 2 * M, align: "right" });
    // Other dates, another price: the same invoice number, with a note that this one replaces the earlier one
    const moved = (booking.dateChanges || []).at(-1);
    if (moved) doc.text(`Revised on ${istDay(moved.at)} (new dates)`, { width: W - 2 * M, align: "right" });

    let y = 120;
    doc.moveTo(M, y).lineTo(W - M, y).strokeColor(LINE).stroke();
    y += 14;
    const half = (W - 2 * M) / 2;
    doc.fillColor(MUTE).font("Helvetica-Bold").fontSize(8.5).text("SUPPLIED THROUGH", M, y).text("BILLED TO", M + half, y);
    doc.fillColor(INK).font("Helvetica-Bold").fontSize(11).text(clean(legal), M, y + 13, { width: half - 10 }).text(clean(booking.guestName || "Guest"), M + half, y + 13, { width: half });
    doc.fillColor("#444").font("Helvetica").fontSize(9.5)
        .text(clean(address), M, y + 29, { width: half - 10 })
        .text(gstin ? "GSTIN: " + clean(gstin) : "GSTIN: not registered", M, doc.y + 2, { width: half - 10 })
        .text("Accommodation provided by host: " + clean(extra.hostName || "-"), M, doc.y + 2, { width: half - 10 });
    doc.text(clean(booking.guestEmail || ""), M + half, y + 29, { width: half });
    y = Math.max(doc.y, y + 80) + 16;

    doc.fillColor(MUTE).font("Helvetica-Bold").fontSize(8.5).text("PLACE OF SUPPLY", M, y);
    doc.fillColor(INK).font("Helvetica").fontSize(10).text(clean([snap.title, snap.location, snap.country].filter(Boolean).join(", ")), M, y + 12, { width: W - 2 * M });
    doc.fillColor(MUTE).fontSize(9.5).text(`Stay: ${dstr(booking.checkIn)} to ${dstr(booking.checkOut)} (${booking.nights} night${booking.nights > 1 ? "s" : ""}, ${booking.guests} guest${booking.guests > 1 ? "s" : ""})`, M, doc.y + 3);
    y = doc.y + 18;

    // Table
    const cols = [M, M + 250, M + 330, W - M - 100];
    doc.rect(M, y, W - 2 * M, 22).fill("#f4f4f4");
    doc.fillColor(INK).font("Helvetica-Bold").fontSize(9)
        .text("Description", cols[0] + 8, y + 7).text("SAC", cols[1], y + 7).text("GST rate", cols[2], y + 7).text("Amount", cols[3], y + 7, { width: 92, align: "right" });
    y += 30;
    const line = (desc, sac, rate, amount, bold) => {
        doc.fillColor(bold ? INK : "#333").font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(9.5)
            .text(desc, cols[0] + 8, y, { width: 236 }).text(sac, cols[1], y).text(rate, cols[2], y).text(amount, cols[3], y, { width: 92, align: "right" });
        y = Math.max(doc.y, y + 12) + 8;
    };
    const ratePct = Math.round((booking.taxRate || 0) * 100) + "%";
    for (const [label, value] of priceRows(booking)) {
        if (/^Service fee|^GST|^Coupon/.test(label)) continue;
        line("Accommodation: " + label, "996311", ratePct, value);
    }
    line("Taxable value (room charges)", "", "", inr(booking.subtotal), true);
    const tax = Number(booking.tax) || 0, cg = Math.floor(tax / 2);
    if (tax > 0) {
        line(`CGST @ ${(booking.taxRate * 50).toFixed(1)}%`, "", "", inr(cg));
        line(`SGST @ ${(booking.taxRate * 50).toFixed(1)}%`, "", "", inr(tax - cg));
    } else {
        line("GST: exempt (nightly price below INR 1,000)", "", "0%", inr(0));
    }
    line("Stayora service fee (taxes included)", "998599", "-", inr(booking.serviceFee));
    if (booking.couponDiscount > 0) line(`Coupon ${clean(booking.couponCode)} (given by Stayora)`, "", "", "- " + inr(booking.couponDiscount));
    doc.moveTo(M, y).lineTo(W - M, y).strokeColor(LINE).stroke(); y += 10;
    line("Total", "", "", inr(booking.total), true);
    if (payment) {
        const how = payment.method === "card" ? `${(payment.brand || "card").toUpperCase()} card ending ${payment.last4 || "----"}` : (payment.method || "online").toUpperCase();
        doc.fillColor(MUTE).font("Helvetica").fontSize(9).text(`Paid via ${how} · Ref ${clean(payment.providerPaymentId || "-")} · ${tstr(payment.createdAt || new Date())}`, M, y);
        y = doc.y + 6;
        const note = changeNote(booking);
        if (note) { doc.text(note, M, y); y = doc.y + 6; }
    }
    if (booking.status === "cancelled" && booking.cancel && booking.cancel.refundAmount) {
        doc.fillColor("#b42318").font("Helvetica-Bold").fontSize(9.5).text(`Booking cancelled. Refund of ${inr(booking.cancel.refundAmount)} issued against this invoice.`, M, y + 4);
        y = doc.y + 6;
    }

    doc.moveTo(M, 780).lineTo(W - M, 780).strokeColor(LINE).stroke();
    doc.fillColor(MUTE).font("Helvetica").fontSize(8)
        .text("This is a computer-generated invoice and needs no signature. GST is charged on room charges at the rate for the nightly value.", M, 788, { width: W - 2 * M, align: "center" })
        .text(isTestPayment(payment) ? "Test mode: this payment was not a real transaction and no money was charged." : "", { width: W - 2 * M, align: "center" });
    doc.end();
    return done;
}

module.exports = { buildSlip, buildInvoice, invoiceNumber, verifyUrl };
