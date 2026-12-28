// Shared helpers for the browser tests.
const path = require("node:path");
const fs = require("node:fs");
const mongoose = require("mongoose");

const ROOT = path.join(__dirname, "..", "..");
const MONGO_URL = process.env.MONGO_URL_TEST_E2E || "mongodb://127.0.0.1:27017/stayora_test_e2e";

// Some pages still load flatpickr (date picker) from a CDN. Tests make no network calls, so that exact version
// is served from node_modules (a dev dependency) and every other outside request (maps, photos) is dropped.
// Bootstrap and Font Awesome are served by the app itself (public/vendor).
const LOCAL = {
    "https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/": "node_modules/bootstrap/dist/",
    "https://cdn.jsdelivr.net/npm/flatpickr@4.6.13/dist/": "node_modules/flatpickr/dist/",
};
const TYPES = { ".js": "application/javascript", ".css": "text/css", ".map": "application/json" };

async function offline(page) {
    const external = [];
    await page.route((url) => !/^http:\/\/127\.0\.0\.1(:\d+)?\//.test(url.href), async (route) => {
        const url = route.request().url();
        const prefix = Object.keys(LOCAL).find((p) => url.startsWith(p));
        if (prefix) {
            const file = path.join(ROOT, LOCAL[prefix], url.slice(prefix.length).split("?")[0]);
            if (fs.existsSync(file)) {
                return route.fulfill({ status: 200, contentType: TYPES[path.extname(file)] || "application/octet-stream", body: fs.readFileSync(file) });
            }
        }
        external.push(url);
        return route.abort();
    });
    return external;
}

// Collects JavaScript errors and Content-Security-Policy violations on a page. Blocked outside requests
// (aborted above) are not counted.
function watchErrors(page) {
    const errors = [];
    page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
    page.on("console", (m) => {
        if (m.type() !== "error") return;
        const t = m.text();
        if (/net::ERR_FAILED|ERR_BLOCKED|Failed to load resource/i.test(t)) return;
        errors.push("console: " + t);
    });
    return errors;
}

// Email links can't be clicked in a test, so a new account is marked verified straight in the test database.
async function markVerified(username) {
    const conn = await mongoose.createConnection(MONGO_URL).asPromise();
    try {
        const r = await conn.db.collection("users").updateOne({ username }, { $set: { emailVerified: true } });
        if (!r.matchedCount) throw new Error("No user " + username);
    } finally { await conn.close(); }
}

async function findBooking(code) {
    const conn = await mongoose.createConnection(MONGO_URL).asPromise();
    try { return await conn.db.collection("bookings").findOne({ code }); } finally { await conn.close(); }
}

// A stay that ended a few days ago, so this guest may write a review. Returns the listing's id.
async function addPastStay(username) {
    const conn = await mongoose.createConnection(MONGO_URL).asPromise();
    try {
        const [guest, listing] = await Promise.all([conn.db.collection("users").findOne({ username }), conn.db.collection("listings").findOne({ title: "Playwright Lake House" })]);
        const day = (n) => new Date(new Date().setUTCHours(0, 0, 0, 0) + n * 86400000);
        await conn.db.collection("bookings").insertOne({
            code: "STY-" + username.slice(-8).toUpperCase(), listing: listing._id, host: listing.owner, guest: guest._id, guestName: username, guestEmail: guest.email,
            checkIn: day(-6), checkOut: day(-4), nights: 2, guests: 1, pricePerNight: 2500, subtotal: 5000, serviceFee: 250, taxRate: 5, tax: 150, total: 5400,
            status: "confirmed", paymentStatus: "paid", snapshot: { title: listing.title }, createdAt: day(-9),
        });
        return String(listing._id);
    } finally { await conn.close(); }
}

// Signs a new guest up through the real form, then marks the email verified.
async function signUp(page, username, password) {
    await page.goto("/signup");
    await page.fill("#saUser", username);
    await page.fill("#saEmail", `${username}@example.com`);
    await page.fill("#saPass", password);
    await Promise.all([page.waitForURL((u) => !u.pathname.startsWith("/signup")), page.click("#saBtn")]);
    await markVerified(username);
}

// A date `days` from today, as YYYY-MM-DD in local time (the date picker uses local dates)
function isoIn(days) {
    const d = new Date(); d.setDate(d.getDate() + days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

module.exports = { offline, watchErrors, markVerified, findBooking, addPastStay, signUp, isoIn };
