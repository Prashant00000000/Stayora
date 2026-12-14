// Measures how long the main requests take and how many database calls each makes, against a local
// throwaway database (never production). No email, SMS, payment gateway or other outside calls.
//   node scripts/perf-probe.js
process.env.NODE_ENV = "test";
process.env.SESSION_STORE = process.env.SESSION_STORE || "mongo";
process.env.ADMIN_MFA = "off";
process.env.AUTH_RATE_LIMIT = "100000";
process.env.SESSION_SECRET = "perf-secret-perf-secret-perf-secret-42";
process.env.MONGO_URL = "mongodb://127.0.0.1:27017/stayora_perf_probe";
process.env.REQUIRE_VERIFIED_EMAIL = "true";
for (const k of ["SMTP_HOST", "SMTP_USER", "SMTP_PASS", "CLOUDINARY_URL", "CLOUDINARY_CLOUD_NAME", "RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_LIVE", "TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY", "GOOGLE_CLIENT_ID", "GITHUB_CLIENT_ID", "BASE_URL", "OPS_ALERT_EMAIL"]) process.env[k] = "";
process.env.SMS_PROVIDER = "console";
process.env.DATA_KEY = "ab".repeat(32);
delete process.env.VERCEL; delete process.env.TRUST_PROXY;

const mongoose = require("mongoose");
let ops = 0;
mongoose.set("debug", () => { ops++; });
const { app, main } = require("../app.js");
const User = require("../Models/user.js");
const Listing = require("../Models/listing.js");

const jar = {};
async function req(method, path, form) {
    const h = { cookie: Object.entries(jar).map(([k, v]) => k + "=" + v).join("; "), accept: "text/html" };
    let body;
    if (form) { h["content-type"] = "application/x-www-form-urlencoded"; body = new URLSearchParams(form); }
    ops = 0;
    const t = performance.now();
    const r = await fetch(base + path, { method, redirect: "manual", headers: h, body });
    await r.arrayBuffer();
    const ms = performance.now() - t;
    (r.headers.getSetCookie ? r.headers.getSetCookie() : []).forEach((c) => { const [kv] = c.split(";"); const i = kv.indexOf("="); jar[kv.slice(0, i)] = kv.slice(i + 1); });
    return { status: r.status, ms, ops, timing: r.headers.get("server-timing") || "" };
}
let base;
(async () => {
    { const c = await mongoose.createConnection(process.env.MONGO_URL).asPromise(); await c.db.dropDatabase(); await c.close(); }
    await main();
    const host = await User.create({ username: "perfhost", email: "perfhost@example.com", emailVerified: true });
    const docs = [];
    for (let i = 0; i < 30; i++) docs.push({ title: "Perf Stay " + i, description: "A place used for timing the app.", price: 1000 + i * 100, location: i % 2 ? "Goa" : "Udaipur", country: "India", owner: host._id, category: i % 2 ? "beach" : "lake" });
    const ls = await Listing.insertMany(docs);
    const server = app.listen(0); base = "http://127.0.0.1:" + server.address().port;
    const rows = [];
    const run = async (label, method, path, form, n = 5) => {
        const out = [];
        for (let i = 0; i < n; i++) out.push(await req(method, typeof path === "function" ? path(i) : path, typeof form === "function" ? form(i) : form));
        const ms = out.map(o => o.ms).sort((a, b) => a - b);
        rows.push({ label, status: out[0].status, median_ms: +ms[Math.floor(ms.length / 2)].toFixed(1), db_calls: out[out.length - 1].ops, timing: out[out.length - 1].timing });
    };
    await run("GET / (visitor)", "GET", "/");
    await run("GET /listings (visitor)", "GET", "/listings");
    await run("GET /listings?q=goa", "GET", "/listings?q=goa");
    await run("GET /listings/:id (visitor)", "GET", "/listings/" + ls[0]._id);
    await run("GET /login", "GET", "/login");
    await run("POST /signup", "POST", "/signup", { username: "perfguest", email: "perfguest@example.com", password: "Perf-Guest-Pass-2026!" }, 1);
    await User.updateOne({ username: "perfguest" }, { emailVerified: true });
    await run("POST /logout", "POST", "/logout", null, 1);
    await run("POST /login", "POST", "/login", { username: "perfguest", password: "Perf-Guest-Pass-2026!" }, 1);
    await run("GET / (logged in)", "GET", "/");
    await run("GET /listings (logged in)", "GET", "/listings");
    await run("GET /listings/:id (logged in)", "GET", "/listings/" + ls[0]._id);
    await run("GET /trips (logged in)", "GET", "/trips");
    await run("GET /quote (logged in)", "GET", (i) => `/listings/${ls[1]._id}/quote?checkIn=2027-03-0${i + 1}&checkOut=2027-03-0${i + 3}&guests=1`);
    await run("POST /book (logged in)", "POST", (i) => `/listings/${ls[2 + i]._id}/book`, { checkIn: "2027-04-10", checkOut: "2027-04-12", guests: "1" }, 3);
    console.table(rows);
    server.close(); await mongoose.connection.db.dropDatabase(); await mongoose.disconnect(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
