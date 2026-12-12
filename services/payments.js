// Payment gateway adapter.
//
//  * RAZORPAY_KEY_ID + RAZORPAY_KEY_SECRET set hon  -> asli Razorpay (test keys se bhi chalta hai).
//    Card (Visa/Mastercard/RuPay), UPI, Netbanking, Wallets sab Razorpay Checkout handle karta hai.
//  * Set na hon                                      -> "sandbox" mode: Stayora ka apna TEST checkout (koi asli paisa nahi).
//    Demo/resume ke liye perfect, aur gateway ka poora flow (order -> pay -> verify -> refund) same rehta hai.
//
// Card ka number/CVV hamare server par KABHI save nahi hota. Sandbox mein bhi sirf brand + last4 rakhte hain.
const crypto = require("crypto");
const { randomToken, safeEqual } = require("../utils/crypto.js");

// Live payments (real money) need TWO things, so they can't be switched on by mistake:
//   1. live keys (rzp_live_...) in RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET, and
//   2. RAZORPAY_LIVE=on.
// Live keys without RAZORPAY_LIVE=on are refused: the site uses its own test checkout and logs why.
// rzp_test_ keys always run Razorpay's test mode (no real money), whatever RAZORPAY_LIVE says.
const RAW_KEY_ID = process.env.RAZORPAY_KEY_ID || "";
const LIVE_KEY = /^rzp_live_/.test(RAW_KEY_ID);
const LIVE_SWITCH = String(process.env.RAZORPAY_LIVE || "").trim().toLowerCase() === "on";
const LIVE_KEY_REFUSED = LIVE_KEY && !LIVE_SWITCH;
if (LIVE_KEY_REFUSED) console.error("[payments] RAZORPAY_KEY_ID is a LIVE key but RAZORPAY_LIVE is not \"on\", so real payments stay off and the built-in test checkout is used. Set RAZORPAY_LIVE=on to take real money, or use rzp_test_ keys.");
const KEY_ID = LIVE_KEY_REFUSED ? "" : RAW_KEY_ID;
const KEY_SECRET = LIVE_KEY_REFUSED ? "" : process.env.RAZORPAY_KEY_SECRET;
const MODE = (KEY_ID && KEY_SECRET) ? "razorpay" : "sandbox";
// LIVE: real money moves. TEST: Stayora's sandbox or Razorpay test keys (no real money).
const LIVE = MODE === "razorpay" && LIVE_KEY && LIVE_SWITCH;
const TEST = !LIVE;
// RAZORPAY_LIVE=on means the owner wants real money. If the live keys are missing or are test keys, the site must not
// quietly fall back to a test checkout: guests would "pay" with test cards and real hosts would get confirmed
// bookings with no money behind them. So bookings and payments stop until the settings are fixed (fail closed).
const UNAVAILABLE = LIVE_SWITCH && !LIVE;
if (LIVE) console.log("[payments] Razorpay LIVE mode: real payments and refunds are on.");
if (UNAVAILABLE) console.error("[payments] RAZORPAY_LIVE is \"on\" but RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are not live (rzp_live_) keys, so bookings and payments are switched OFF until this is fixed.");
const API = "https://api.razorpay.com/v1";
const auth = () => "Basic " + Buffer.from(`${KEY_ID}:${KEY_SECRET}`).toString("base64");

const rp = async (path, body) => {
    const r = await fetch(API + path, {
        method: "POST",
        headers: { Authorization: auth(), "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(12000)
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((j.error && j.error.description) || ("Razorpay " + r.status));
    return j;
};

// Order banao. amountRupees poore rupees mein, gateway ko paise chahiye.
async function createOrder({ amountRupees, receipt, notes }) {
    const amountPaise = Math.round(amountRupees * 100);
    if (MODE === "razorpay") {
        const o = await rp("/orders", { amount: amountPaise, currency: "INR", receipt: String(receipt).slice(0, 40), notes: notes || {} });
        return { id: o.id, amountPaise, provider: "razorpay", keyId: KEY_ID };
    }
    return { id: "order_sbx_" + randomToken(8), amountPaise, provider: "sandbox" };
}

// Browser se aaya payment signature verify karo: HMAC_SHA256(order_id|payment_id, secret)
function verifyCheckoutSignature({ orderId, paymentId, signature }) {
    if (MODE !== "razorpay" || !orderId || !paymentId || !signature) return false;
    const expected = crypto.createHmac("sha256", KEY_SECRET).update(`${orderId}|${paymentId}`).digest("hex");
    return safeEqual(expected, String(signature));
}

// Razorpay webhook: raw body par HMAC (RAZORPAY_WEBHOOK_SECRET)
function verifyWebhookSignature(rawBody, signature) {
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
    if (!secret || !signature) return false;
    const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
    return safeEqual(expected, String(signature));
}

// Razorpay se payment ki detail (method, card network, last4) taaki slip par sahi likha ho. Fail ho to {} (zaroori nahi).
async function fetchPayment(paymentId) {
    if (MODE !== "razorpay") return {};
    try {
        const r = await fetch(`${API}/payments/${encodeURIComponent(paymentId)}`, { headers: { Authorization: auth() }, signal: AbortSignal.timeout(8000) });
        if (!r.ok) return {};
        return describePayment(await r.json());
    } catch (e) { return {}; }
}

// Booking tabhi confirm ho jab paisa sach mein aa gaya: status "captured" (sirf "authorized" nahi, wo kuch din
// baad apne aap wapas ho jata hai), isi order ki payment, aur poora amount.
function isCapturedFor(details, { orderId, amountRupees }) {
    return !!details && details.status === "captured" && details.orderId === orderId
        && Number(details.amountPaise) === Math.round(Number(amountRupees) * 100)
        && (details.currency === undefined || details.currency === "INR");
}

// Razorpay ka payment object (API ya webhook entity) -> hamara chhota format
function describePayment(j) {
    if (!j || typeof j !== "object") return {};
    const method = ["card", "upi", "netbanking", "wallet"].includes(j.method) ? j.method : "other";
    // Only the card network and last 4 digits are kept, never the full number, CVV, OTP or UPI PIN (Razorpay never sends them)
    return { method, brand: j.card && j.card.network ? String(j.card.network).toLowerCase() : (method === "upi" ? "upi" : method), last4: j.card && j.card.last4 || "", amountPaise: j.amount, status: j.status, orderId: j.order_id, ...(j.currency ? { currency: String(j.currency).toUpperCase() } : {}),
        ...(j.error_code ? { errorCode: String(j.error_code).slice(0, 60) } : {}), ...(j.error_description ? { errorDescription: String(j.error_description).slice(0, 200) } : {}) };
}

// Refund. status is exactly what the gateway said ("pending" = accepted, still with the bank; "processed"; "failed").
// receipt (our booking code) shows on the Razorpay dashboard, to match refunds to bookings.
// Sandbox: a test refund, marked test: true (no real money moves).
// testPayment: the payment was made in test mode. After switching to live keys, Razorpay's live API doesn't know
// test payments, so those are refunded as a test (nothing real was paid, so nothing real is sent back).
async function refund({ provider, paymentId, amountRupees, receipt, testPayment = false }) {
    const amountPaise = Math.round(amountRupees * 100);
    if (provider === "razorpay" && MODE === "razorpay" && !(testPayment && LIVE)) {
        const r = await rp(`/payments/${encodeURIComponent(paymentId)}/refund`, { amount: amountPaise, speed: "normal", ...(receipt ? { receipt: String(receipt).slice(0, 40) } : {}) });
        return describeRefund(r);
    }
    return { id: "rfnd_sbx_" + randomToken(8), status: "processed", test: true, amountPaise };
}

// Razorpay refund object (API or webhook) -> our small format
function describeRefund(j) {
    if (!j || typeof j !== "object") return {};
    const status = ["pending", "processed", "failed"].includes(j.status) ? j.status : "pending";
    const arn = j.acquirer_data && (j.acquirer_data.arn || j.acquirer_data.rrn || j.acquirer_data.utr);
    return { id: j.id, status, arn: arn ? String(arn).slice(0, 60) : "", paymentId: j.payment_id, amountPaise: j.amount, test: TEST, ...(j.receipt ? { receipt: String(j.receipt).slice(0, 40) } : {}) };
}

// Latest refund status from Razorpay. Sandbox / no keys: null (nothing more to ask).
async function fetchRefund(refundId) {
    if (MODE !== "razorpay" || !refundId || /^rfnd_sbx_/.test(refundId)) return null;
    const r = await fetch(`${API}/refunds/${encodeURIComponent(refundId)}`, { headers: { Authorization: auth() }, signal: AbortSignal.timeout(8000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((j.error && j.error.description) || ("Razorpay " + r.status));
    return describeRefund(j);
}

// Read-only questions for reconciliation (services/reconcile.js). They only ask; they never create, capture or refund.
// They throw when Razorpay can't be reached, so the caller can tell "nothing there" from "couldn't ask".
const rget = async (path) => {
    const r = await fetch(API + path, { headers: { Authorization: auth() }, signal: AbortSignal.timeout(10000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((j.error && j.error.description) || ("Razorpay " + r.status));
    return j;
};
// Every payment attempt Razorpay has for this order (id + our small format)
async function fetchOrderPayments(orderId) {
    if (MODE !== "razorpay" || !orderId || /^order_sbx_/.test(orderId)) return null;
    const j = await rget(`/orders/${encodeURIComponent(orderId)}/payments`);
    return (j.items || []).map(p => ({ id: p.id, ...describePayment(p) }));
}
// Every refund Razorpay has for this payment
async function fetchPaymentRefunds(paymentId) {
    if (MODE !== "razorpay" || !paymentId || /^pay_sbx_/.test(paymentId)) return null;
    const j = await rget(`/payments/${encodeURIComponent(paymentId)}/refunds`);
    return (j.items || []).map(describeRefund);
}

// ---------------- Sandbox (test) checkout ----------------
const BANKS = ["HDFC Bank", "ICICI Bank", "State Bank of India", "Axis Bank", "Kotak Mahindra Bank", "Punjab National Bank", "Bank of Baroda", "Yes Bank"];
const WALLETS = ["Paytm", "PhonePe", "Amazon Pay", "Mobikwik"];

const luhn = (num) => {
    let sum = 0, alt = false;
    for (let i = num.length - 1; i >= 0; i--) {
        let n = num.charCodeAt(i) - 48;
        if (alt) { n *= 2; if (n > 9) n -= 9; }
        sum += n; alt = !alt;
    }
    return num.length > 0 && sum % 10 === 0;
};

function cardBrand(num) {
    if (/^4/.test(num)) return "visa";
    if (/^(5[1-5]|2(2[2-9][1-9]|2[3-9]\d|[3-6]\d\d|7[01]\d|720))/.test(num)) return "mastercard";
    if (/^3[47]/.test(num)) return "amex";
    if (/^(60|65|81|82|508)/.test(num)) return "rupay";
    return "";
}

// Test cards:
//   4111 1111 1111 1111 (Visa)   5555 5555 5555 4444 (Mastercard)   6521 6900 0000 0004 (RuPay)  -> success
//   ... 0002 par khatam hone wala card -> "declined",   ... 9995 -> "insufficient funds"
function sandboxCharge(input) {
    const method = ["card", "upi", "netbanking", "wallet"].includes(input && input.method) ? input.method : null;
    if (!method) return { ok: false, reason: "Choose a payment method." };
    const pid = "pay_sbx_" + randomToken(9);

    if (method === "card") {
        const num = String(input.number || "").replace(/[\s-]/g, "");
        const brand = cardBrand(num);
        if (!/^\d{12,19}$/.test(num) || !luhn(num) || !brand) return { ok: false, reason: "Card number is not valid." };
        const m = /^(\d{1,2})\s*\/\s*(\d{2,4})$/.exec(String(input.expiry || "").trim());
        if (!m) return { ok: false, reason: "Enter expiry as MM/YY." };
        const mm = Number(m[1]); let yy = Number(m[2]); if (yy < 100) yy += 2000;
        const now = new Date();
        if (mm < 1 || mm > 12 || yy < now.getFullYear() || (yy === now.getFullYear() && mm < now.getMonth() + 1)) return { ok: false, reason: "This card has expired." };
        if (!new RegExp("^\\d{" + (brand === "amex" ? 4 : 3) + "}$").test(String(input.cvv || ""))) return { ok: false, reason: "CVV is not valid." };
        if (String(input.name || "").trim().length < 2) return { ok: false, reason: "Enter the name on the card." };
        const last4 = num.slice(-4);
        if (last4 === "0002") return { ok: false, reason: "Your card was declined by the bank.", method, brand, last4 };
        if (last4 === "9995") return { ok: false, reason: "Insufficient funds on this card.", method, brand, last4 };
        return { ok: true, method, brand, last4, paymentId: pid };
    }
    if (method === "upi") {
        const vpa = String(input.upi || "").trim().toLowerCase();
        if (!/^[a-z0-9._-]{2,}@[a-z][a-z0-9]{1,}$/.test(vpa)) return { ok: false, reason: "Enter a valid UPI ID, like name@bank." };
        if (vpa.startsWith("fail@")) return { ok: false, reason: "UPI payment was declined.", method };
        return { ok: true, method, brand: "upi", last4: "", paymentId: pid };
    }
    if (method === "netbanking") {
        if (!BANKS.includes(input.bank)) return { ok: false, reason: "Choose your bank." };
        return { ok: true, method, brand: "netbanking", last4: "", paymentId: pid };
    }
    if (!WALLETS.includes(input.wallet)) return { ok: false, reason: "Choose a wallet." };
    return { ok: true, method, brand: "wallet", last4: "", paymentId: pid };
}

module.exports = { MODE, TEST, LIVE, LIVE_KEY_REFUSED, UNAVAILABLE, BANKS, WALLETS, createOrder, fetchPayment, fetchOrderPayments, fetchPaymentRefunds, describePayment, isCapturedFor, verifyCheckoutSignature, verifyWebhookSignature, refund, describeRefund, fetchRefund, sandboxCharge, luhn, cardBrand };
