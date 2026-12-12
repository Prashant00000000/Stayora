// Measures the CPU-heavy work on this machine: password hashing (Argon2id) and PDF e-ticket / invoice generation,
// and how long each blocks the event loop (the time other requests would wait).
// Local only, no database, no network:   node scripts/bench-cpu.js
const { monitorEventLoopDelay, performance } = require("perf_hooks");
process.env.HIBP_OFF = "true";
const pw = require("../utils/password.js");
const pdf = require("../utils/pdf.js");

const booking = {
    _id: "000000000000000000000001", code: "STY-BENCH01", status: "confirmed", guestName: "Bench Guest", guestEmail: "guest@example.test",
    checkIn: new Date("2027-01-10"), checkOut: new Date("2027-01-13"), nights: 3, guests: 2, subtotal: 9000, serviceFee: 900, tax: 1080, total: 10980,
    snapshot: { title: "Bench listing", location: "Goa", country: "India", price: 3000 }, createdAt: new Date(), paymentStatus: "paid"
};
const payment = { provider: "sandbox", method: "card", brand: "visa", last4: "4242", amount: 10980, providerPaymentId: "pay_sbx_bench", capturedAt: new Date(), test: true };

async function measure(name, n, fn) {
    const h = monitorEventLoopDelay({ resolution: 1 }); h.enable();
    const t0 = performance.now();
    for (let i = 0; i < n; i++) await fn();
    const ms = (performance.now() - t0) / n;
    h.disable();
    console.log(`${name.padEnd(28)} ${ms.toFixed(1).padStart(7)} ms each   event-loop delay p99 ${(h.percentile(99) / 1e6).toFixed(1)} ms, max ${(h.max / 1e6).toFixed(1)} ms`);
}

(async () => {
    console.log(`Node ${process.version}, Argon2 built in: ${pw.hasArgon2}`);
    await measure("Argon2id hash (1 at a time)", 10, () => pw.hashPassword("correct horse battery staple 9"));
    const t0 = performance.now();
    await Promise.all(Array.from({ length: 8 }, () => pw.hashPassword("correct horse battery staple 9")));
    console.log(`Argon2id hash x8 in parallel  ${(performance.now() - t0).toFixed(1)} ms total (libuv threadpool, UV_THREADPOOL_SIZE=${process.env.UV_THREADPOOL_SIZE || 4})`);
    await measure("PDF e-ticket (with QR)", 10, () => pdf.buildSlip(booking, payment, { baseUrl: "http://localhost" }));
    await measure("PDF tax invoice", 10, () => pdf.buildInvoice(booking, payment, {}));
})().catch(e => { console.error(e); process.exit(1); });
