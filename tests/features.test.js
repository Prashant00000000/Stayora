// Integration tests for the newer features: pricing options, coupons, invoice, messages, CSV, reports/warnings,
// saved searches, price alerts, reminders, 2-step login, map search, language, PWA files.
// Run: npm run test:int (MongoDB chalu ho; database "stayora_test_features", kabhi asli data nahi)
process.env.NODE_ENV = "test";
process.env.SESSION_STORE = "memory";
process.env.ADMIN_MFA = "off";   // most admin tests log in with a password only; the admin 2-step tests turn it back on
process.env.AUTH_RATE_LIMIT = "1000";
process.env.SESSION_SECRET = "test-secret";
process.env.MONGO_URL = process.env.MONGO_URL_TEST_FEATURES || "mongodb://127.0.0.1:27017/stayora_test_features";
process.env.REVIEW_POLICY = "stay";
process.env.REQUIRE_VERIFIED_EMAIL = "true";
process.env.SMTP_HOST = "";
process.env.SMS_PROVIDER = "console";
process.env.CLOUDINARY_URL = "";
process.env.CLOUDINARY_CLOUD_NAME = "";
process.env.RAZORPAY_KEY_ID = "";
process.env.RAZORPAY_KEY_SECRET = "";
process.env.CRON_SECRET = "cron-test-secret";
process.env.GOOGLE_CLIENT_ID = "test-google-id"; process.env.GOOGLE_CLIENT_SECRET = "test-google-secret";
process.env.GITHUB_CLIENT_ID = ""; process.env.GITHUB_CLIENT_SECRET = "";
process.env.BASE_URL = "";
delete process.env.ALLOW_UNOWNED_EDIT;
delete process.env.TRUST_PROXY;
delete process.env.VERCEL;

const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { app, main } = require("../app.js");
const User = require("../Models/user.js");
const Listing = require("../Models/listing.js");
const Booking = require("../Models/booking.js");
const Coupon = require("../Models/coupon.js");
const Report = require("../Models/report.js");
const Review = require("../Models/reviews.js");
const Message = require("../Models/message.js");
const SavedSearch = require("../Models/savedSearch.js");
const pricing = require("../utils/pricing.js");
const totp = require("../utils/totp.js");
const { decrypt } = require("../utils/crypto.js");
const { outbox } = require("../utils/mailer.js");
const alerts = require("../services/alerts.js");
const svc = require("../services/bookingService.js");

let server, base;
function client() {
  const jar = {};
  const req = async (method, path, form, headers = {}) => {
    const h = { cookie: Object.entries(jar).map(([k, v]) => k + "=" + v).join("; "), ...headers };
    let body;
    if (form instanceof FormData) body = form;
    else if (form) { h["content-type"] = "application/x-www-form-urlencoded"; body = new URLSearchParams(form); }
    const r = await fetch(base + path, { method, redirect: "manual", headers: h, body });
    (r.headers.getSetCookie ? r.headers.getSetCookie() : []).forEach((c) => {
      const [kv] = c.split(";"); const i = kv.indexOf("="); jar[kv.slice(0, i)] = kv.slice(i + 1);
    });
    return r;
  };
  return { get: (p, h) => req("GET", p, null, h), post: (p, f, h) => req("POST", p, f, h), jar };
}
const loc = (r) => r.headers.get("location");
const FETCH = { "x-requested-with": "fetch", accept: "application/json" };
const day = (n) => pricing.toISO(pricing.addDays(pricing.todayIST(), n));
// Aage ka pehla Friday (kam se kam `after` din baad)
const nextFriday = (after = 20) => { for (let n = after; ; n++) if (pricing.addDays(pricing.todayIST(), n).getUTCDay() === 5) return n; };
const signup = async (c, name) => {
  await c.post("/signup", { username: name, email: name + "@example.com", password: "Blue-Train-7pm!" });
  await User.updateOne({ username: name }, { emailVerified: true });
  return User.findOne({ username: name });
};
const mailsTo = (email, re) => outbox.filter(m => m.to === email && (!re || re.test(m.subject)));
const payBooking = async (c, id) => c.post(`/bookings/${id}/pay/sandbox`, { method: "card", number: "4111 1111 1111 1111", expiry: "12/34", cvv: "123", name: "Test" });

before(async () => {
  await main();
  await mongoose.connection.dropDatabase();
  await Promise.all([User.init(), Listing.init(), Booking.init(), Coupon.init(), Report.init(), Review.init(), require("../Models/bookingNight.js").init(),
    require("../Models/payment.js").init(), require("../Models/paymentWebhookEvent.js").init()]);
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = "http://127.0.0.1:" + server.address().port;
});
after(async () => {
  if (server) await new Promise((r) => server.close(r));
  await mongoose.connection.dropDatabase();
  await mongoose.connection.close();
});

const host = client(), guest = client(), guest2 = client(), admin = client(), anon = client();
let hostU, guestU, guest2U, adminU, lid;

describe("host pricing options", () => {
  it("host sets a weekend price, weekly discount and minimum nights", async () => {
    hostU = await signup(host, "fhost");
    guestU = await signup(guest, "fguest");
    guest2U = await signup(guest2, "fguest2");
    adminU = await signup(admin, "fadmin");
    await User.updateOne({ _id: adminU._id }, { role: "admin" });
    const f = new FormData();
    Object.entries({ title: "Weekend Beach House", description: "A bright house close to the sea", price: "2000", location: "Goa", country: "India",
      guests: "4", weekendPrice: "3000", weeklyDiscount: "10", minNights: "2" }).forEach(([k, v]) => f.append("listing[" + k + "]", v));
    const r = await host.post("/listings", f);
    assert.equal(r.status, 302);
    const l = await Listing.findOne({ title: "Weekend Beach House" });
    lid = String(l._id);
    assert.equal(l.approval, "pending");
    assert.equal((await admin.post(`/admin/listings/${lid}/approve`, {})).status, 302);
    assert.equal(l.weekendPrice, 3000); assert.equal(l.weeklyDiscount, 10); assert.equal(l.minNights, 2);
  });

  it("quote uses weekend nights and enforces the minimum stay", async () => {
    const fri = nextFriday();
    let q = await (await guest.get(`/listings/${lid}/quote?checkIn=${day(fri)}&checkOut=${day(fri + 1)}&guests=1`)).json();
    assert.equal(q.ok, false); assert.match(q.message, /at least 2 nights/);
    q = await (await guest.get(`/listings/${lid}/quote?checkIn=${day(fri)}&checkOut=${day(fri + 3)}&guests=1`)).json();
    assert.equal(q.ok, true); assert.equal(q.weekendNights, 2); assert.equal(q.subtotal, 3000 * 2 + 2000);
    q = await (await guest.get(`/listings/${lid}/quote?checkIn=${day(fri)}&checkOut=${day(fri + 7)}&guests=1`)).json();
    assert.equal(q.lengthDiscount, Math.round((3000 * 2 + 2000 * 5) * 0.1));
    const r = await guest.post(`/listings/${lid}/book`, { checkIn: day(fri), checkOut: day(fri + 1), guests: "1" });
    assert.equal(loc(r), `/listings/${lid}`, "1 night is refused");
    assert.equal(await Booking.countDocuments({ listing: lid }), 0);
  });

  it("clearing the weekend price on edit goes back to the normal price", async () => {
    const f = new FormData();
    Object.entries({ title: "Weekend Beach House", description: "A bright house close to the sea", price: "2000", location: "Goa", country: "India",
      guests: "4", weekendPrice: "", weeklyDiscount: "10", minNights: "2" }).forEach(([k, v]) => f.append("listing[" + k + "]", v));
    assert.equal((await host.post(`/listings/${lid}?_method=PUT`, f)).status, 302);
    assert.equal((await Listing.findById(lid)).weekendPrice, null);
    await Listing.updateOne({ _id: lid }, { weekendPrice: 3000 });
  });
});

describe("coupons", () => {
  let bookingId;
  it("admin creates coupons; only admins can", async () => {
    assert.equal((await guest.post("/admin/coupons", { code: "HACK", kind: "flat", value: "100" })).status, 403);
    await admin.post("/admin/coupons", { code: "first10", kind: "percent", value: "10", maxDiscount: "500", maxUses: "1" });
    await admin.post("/admin/coupons", { code: "BIG95", kind: "percent", value: "95" });
    const c = await Coupon.findOne({ code: "FIRST10" });
    assert.ok(c); assert.equal(c.maxUses, 1);
    assert.equal(await Coupon.countDocuments({ code: "BIG95" }), 0, "more than 90% is refused");
    const page = await (await admin.get("/admin")).text();
    assert.ok(page.includes("FIRST10"));
  });

  it("quote shows the coupon discount, or why it doesn't work", async () => {
    const fri = nextFriday(40);
    let q = await (await guest.get(`/listings/${lid}/quote?checkIn=${day(fri)}&checkOut=${day(fri + 3)}&guests=1&coupon=first10`)).json();
    assert.equal(q.couponDiscount, 500, "10% of 8,000 capped at 500");
    assert.equal(q.total, q.subtotal + q.serviceFee + q.tax - 500);
    q = await (await guest.get(`/listings/${lid}/quote?checkIn=${day(fri)}&checkOut=${day(fri + 3)}&guests=1&coupon=NOPE1`)).json();
    assert.equal(q.ok, true); assert.equal(q.couponDiscount, 0); assert.match(q.couponError, /isn't valid/);
  });

  it("booking with a coupon saves the discount and uses it up; a bad code books nothing", async () => {
    const fri = nextFriday(40);
    let r = await guest.post(`/listings/${lid}/book`, { checkIn: day(fri), checkOut: day(fri + 3), guests: "1", coupon: "BADCODE" });
    assert.equal(loc(r), `/listings/${lid}`);
    assert.equal(await Booking.countDocuments({ listing: lid }), 0);

    r = await guest.post(`/listings/${lid}/book`, { checkIn: day(fri), checkOut: day(fri + 3), guests: "1", coupon: "first10" });
    assert.match(loc(r), /\/checkout$/);
    const b = await Booking.findOne({ listing: lid, guest: guestU._id });
    bookingId = String(b._id);
    assert.equal(b.couponCode, "FIRST10"); assert.equal(b.couponDiscount, 500); assert.equal(b.weekendNights, 2);
    assert.equal((await Coupon.findOne({ code: "FIRST10" })).usedCount, 1);
    const ck = await (await guest.get(`/bookings/${bookingId}/checkout`)).text();
    assert.ok(ck.includes("Coupon") && ck.includes("FIRST10"), "checkout shows the coupon line");

    // Fully used: the other guest can't use it
    const q = await (await guest2.get(`/listings/${lid}/quote?checkIn=${day(fri + 10)}&checkOut=${day(fri + 12)}&guests=1&coupon=FIRST10`)).json();
    assert.match(q.couponError, /fully used/);
  });

  it("an expired hold gives the coupon back", async () => {
    await Booking.updateOne({ _id: bookingId }, { holdExpiresAt: new Date(Date.now() - 1000) });
    await svc.sweepExpired();
    assert.equal((await Booking.findById(bookingId)).status, "expired");
    assert.equal((await Coupon.findOne({ code: "FIRST10" })).usedCount, 0);
    await svc.sweepExpired();
    assert.equal((await Coupon.findOne({ code: "FIRST10" })).usedCount, 0, "given back only once");
  });
});

describe("paid booking: invoice, messages, CSV", () => {
  let bid;
  it("pays, then guest and host download the tax invoice; others can't", async () => {
    const fri = nextFriday(60);
    const r = await guest.post(`/listings/${lid}/book`, { checkIn: day(fri), checkOut: day(fri + 3), guests: "2", coupon: "FIRST10" });
    bid = loc(r).split("/")[2];
    assert.equal(loc(await payBooking(guest, bid)), `/bookings/${bid}?paid=1`);
    const b = await Booking.findById(bid);
    assert.equal(b.status, "confirmed"); assert.equal(b.couponDiscount, 500);
    for (const c of [guest, host, admin]) {
      const pdf = await c.get(`/bookings/${bid}/invoice.pdf`);
      assert.equal(pdf.status, 200);
      assert.equal(Buffer.from(await pdf.arrayBuffer()).slice(0, 4).toString(), "%PDF");
    }
    assert.match((await Booking.findById(bid)).invoiceNo, /^INV\/\d{4}-\d{2}\//);
    assert.equal((await guest2.get(`/bookings/${bid}/invoice.pdf`)).status, 404);
    const page = await (await guest.get(`/bookings/${bid}`)).text();
    assert.ok(page.includes("invoice.pdf") && page.includes('id="chat"'));
  });

  it("guest and host message each other; the other side gets an email and an unread badge", async () => {
    const before = mailsTo("fhost@example.com", /New message/).length;
    let r = await guest.post(`/bookings/${bid}/messages`, { body: "Hi! We arrive around 4 PM. <script>alert(1)</script>" }, FETCH);
    assert.equal(r.status, 200);
    assert.equal((await r.json()).ok, true);
    await guest.post(`/bookings/${bid}/messages`, { body: "Is parking available?" }, FETCH);
    await new Promise(res => setTimeout(res, 50));
    assert.equal(mailsTo("fhost@example.com", /New message/).length - before, 1, "one email for a burst of messages");

    const nav = await (await host.get("/trips")).text();
    assert.match(nav, /aria-label="Messages \(2\)"/);
    const j = await (await host.get(`/bookings/${bid}/messages`, FETCH)).json();
    assert.equal(j.messages.length, 2);
    assert.equal(j.messages[0].mine, false);
    assert.ok(j.messages[0].body.includes("<script>"), "stored as plain text; the page shows it with textContent");
    assert.equal(await Message.countDocuments({ to: hostU._id, readAt: null }), 0, "reading marks them read");

    r = await host.post(`/bookings/${bid}/messages`, { body: "Yes, free parking." }, FETCH);
    assert.equal(r.status, 200);
    const inbox = await (await guest.get("/inbox")).text();
    assert.ok(inbox.includes("Yes, free parking."));
  });

  it("outsiders can't read or write; empty messages are refused", async () => {
    assert.equal((await guest2.get(`/bookings/${bid}/messages`, FETCH)).status, 404);
    assert.equal((await guest2.post(`/bookings/${bid}/messages`, { body: "hello" }, FETCH)).status, 404);
    const r = await guest.post(`/bookings/${bid}/messages`, { body: "   " }, FETCH);
    assert.equal(r.status, 400);
    assert.equal((await anon.get(`/bookings/${bid}/messages`, FETCH)).status, 401);
  });

  it("host and admin download CSV; guests can't get the admin CSV", async () => {
    let r = await host.get("/host/bookings.csv");
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-type"), /text\/csv/);
    const code = (await Booking.findById(bid)).code;
    assert.ok((await r.text()).includes(code));
    r = await admin.get("/admin/bookings.csv");
    assert.equal(r.status, 200);
    assert.ok((await r.text()).includes("FIRST10"));
    assert.equal((await guest.get("/admin/bookings.csv")).status, 403);
  });
});

describe("reports, hiding and warnings", () => {
  it("can't report your own listing; a guest's report reaches the admin", async () => {
    let r = await host.post("/report", { kind: "listing", target: lid, reason: "spam" }, FETCH);
    assert.equal(r.status, 400);
    r = await guest.post("/report", { kind: "listing", target: lid, reason: "scam", details: "Asked me to pay on WhatsApp" }, FETCH);
    assert.equal((await r.json()).ok, true);
    r = await guest.post("/report", { kind: "listing", target: lid, reason: "scam" }, FETCH);
    assert.match((await r.json()).message, /already reported/);
    assert.equal(await Report.countDocuments({ target: lid }), 1);
    assert.ok((await (await admin.get("/admin")).text()).includes("Asked me to pay on WhatsApp"));
  });

  it("admin hides the listing: gone from search and can't be booked; showing it again brings it back", async () => {
    const rep = await Report.findOne({ target: lid });
    await admin.post(`/admin/reports/${rep._id}`, { action: "hide", reason: "Scam reports" });
    assert.equal((await Listing.findById(lid)).hidden, true);
    assert.equal((await Report.findById(rep._id)).status, "hidden");
    assert.ok(!(await (await anon.get("/listings?q=Weekend+Beach")).text()).includes("Weekend Beach House"));
    const q = await (await guest2.get(`/listings/${lid}/quote?checkIn=${day(100)}&checkOut=${day(103)}&guests=1`)).json();
    assert.equal(q.ok, false);
    assert.ok((await (await host.get(`/listings/${lid}`)).text()).includes("Hidden by Stayora"));
    await admin.post(`/admin/listings/${lid}/unhide`, {});
    assert.equal((await Listing.findById(lid)).hidden, false);
  });

  it("admin warns a user: email + banner until they press I understand", async () => {
    await admin.post(`/admin/users/${guest2U._id}/warn`, { reason: "Please be polite in reviews" });
    assert.equal(mailsTo("fguest2@example.com", /warning/i).length, 1);
    let page = await (await guest2.get("/listings")).text();
    assert.ok(page.includes("Please be polite in reviews"));
    await guest2.post("/account/warnings/seen", { next: "/listings" });
    page = await (await guest2.get("/listings")).text();
    assert.ok(!page.includes("sx-warnbar"));
    assert.ok((await (await guest2.get("/profile")).text()).includes("Please be polite in reviews"), "still listed on the profile");
  });

  it("a reported review can be removed by the admin", async () => {
    const rv = await Review.create({ rating: 1, comment: "This is a spam review text", author: guest2U._id, listing: lid, name: "fguest2" });
    await Listing.updateOne({ _id: lid }, { $push: { reviews: rv._id } });
    await guest.post("/report", { kind: "review", target: String(rv._id), reason: "spam" }, FETCH);
    const rep = await Report.findOne({ target: rv._id });
    await admin.post(`/admin/reports/${rep._id}`, { action: "remove" });
    assert.equal(await Review.countDocuments({ _id: rv._id }), 0);
    assert.equal((await Listing.findById(lid)).reviews.map(String).includes(String(rv._id)), false);
  });
});

describe("saved searches, price alerts, reminders", () => {
  it("saves a search and emails new matching places once a day", async () => {
    const r = await guest2.post("/saved-searches", { q: "Kerala", max: "5000" });
    assert.match(loc(r), /^\/listings\?/);
    await guest2.post("/saved-searches", { q: "Kerala", max: "5000" });
    assert.equal(await SavedSearch.countDocuments({ user: guest2U._id }), 1, "no duplicates");
    assert.ok((await (await guest2.get("/saved-searches")).text()).includes("Kerala"));

    await SavedSearch.updateMany({}, { lastCheckedAt: new Date(Date.now() - 25 * 3600 * 1000) });
    await Listing.create({ title: "Kerala Backwater Home", description: "Quiet home on the backwaters", price: 4000, location: "Kerala", country: "India", owner: hostU._id });
    await Listing.create({ title: "Kerala Palace", description: "Too expensive for the search", price: 9000, location: "Kerala", country: "India", owner: hostU._id });
    assert.equal(await alerts.savedSearchDigests(), 1);
    const m = mailsTo("fguest2@example.com", /new stay/i)[0];
    assert.ok(m && m.text.includes("Kerala Backwater Home") && !m.text.includes("Kerala Palace"));
    assert.equal(await alerts.savedSearchDigests(), 0, "not again the same day");
  });

  it("price drop on a wishlisted place emails the saver (unless alerts are off)", async () => {
    await guest.post(`/wishlist/${lid}`, {}, FETCH);
    await guest2.post(`/wishlist/${lid}`, {}, FETCH);
    await guest2.post("/account/alerts", { priceAlerts: "0" });
    assert.equal((await User.findById(guest2U._id)).priceAlerts, false);
    const f = new FormData();
    Object.entries({ title: "Weekend Beach House", description: "A bright house close to the sea", price: "1800", location: "Goa", country: "India", guests: "4", weekendPrice: "3000", weeklyDiscount: "10", minNights: "2" })
      .forEach(([k, v]) => f.append("listing[" + k + "]", v));
    await host.post(`/listings/${lid}?_method=PUT`, f);
    await new Promise(res => setTimeout(res, 100));
    assert.equal(mailsTo("fguest@example.com", /Price drop/).length, 1);
    assert.equal(mailsTo("fguest2@example.com", /Price drop/).length, 0);
  });

  it("check-in reminder the day before (guest + host), review reminder after checkout, each only once", async () => {
    const mk = (ci, co, code) => Booking.create({ code, listing: lid, guest: guestU._id, host: hostU._id, checkIn: pricing.addDays(pricing.todayIST(), ci), checkOut: pricing.addDays(pricing.todayIST(), co),
      nights: co - ci, guests: 1, pricePerNight: 2000, subtotal: 2000 * (co - ci), serviceFee: 0, taxRate: 0, tax: 0, total: 2000 * (co - ci), status: "confirmed", paymentStatus: "paid", guestName: "fguest", snapshot: { title: "Weekend Beach House" } });
    await mk(1, 3, "STY-REMIND");
    await mk(-3, -1, "STY-REVIEW");
    assert.equal(await alerts.checkinReminders(), 1);
    assert.equal(await alerts.checkinReminders(), 0);
    assert.ok(mailsTo("fguest@example.com", /Tomorrow/).length >= 1);
    assert.ok(mailsTo("fhost@example.com", /arriving tomorrow/).length >= 1);
    assert.equal(await alerts.reviewReminders(), 1);
    assert.equal(await alerts.reviewReminders(), 0);
  });

  it("the cron endpoint needs the secret", async () => {
    assert.equal((await anon.get("/internal/cron")).status, 404);
    assert.equal((await anon.get("/internal/cron", { authorization: "Bearer wrong" })).status, 404);
    const r = await anon.get("/internal/cron", { authorization: "Bearer cron-test-secret" });
    assert.equal(r.status, 200);
    assert.equal((await r.json()).ok, true);
  });
});

describe("2-step verification", () => {
  const u2 = client();
  let secret;
  it("setup shows a QR and turns on only with a correct code", async () => {
    await signup(u2, "twofa1");
    assert.equal(loc(await u2.post("/account/2fa/setup", {})), "/account/2fa");
    assert.ok((await (await u2.get("/account/2fa")).text()).includes("data:image/png;base64"));
    secret = decrypt((await User.findOne({ username: "twofa1" }).select("+totpPendingEnc")).totpPendingEnc);
    assert.equal(loc(await u2.post("/account/2fa/enable", { code: "000000" === totp.codeAt(secret, totp.stepNow()) ? "111111" : "000000" })), "/account/2fa");
    const page = await (await u2.post("/account/2fa/enable", { code: totp.codeAt(secret, totp.stepNow()) })).text();
    assert.ok(page.includes("Save your backup codes"));
    assert.equal((await User.findOne({ username: "twofa1" })).totpEnabled, true);
    u2.backup = [...page.matchAll(/<code>([a-z0-9]{4}-[a-z0-9]{4})<\/code>/g)].map(m => m[1]);
    assert.equal(u2.backup.length, 8);
  });

  it("an old PBKDF2 account logs in normally and is upgraded to Argon2id; login also works with the email", async () => {
    const crypto = require("crypto");
    const salt = crypto.randomBytes(32).toString("hex");
    const hash = crypto.pbkdf2Sync("Old-Pass-1234!", salt, 25000, 512, "sha256").toString("hex");
    await User.collection.insertOne({ username: "oldtimer", email: "oldtimer@example.com", hash, salt, emailVerified: true, role: "user", createdAt: new Date() });
    assert.equal((await client().post("/login", { username: "oldtimer", password: "Old-Pass-1234!" })).status, 302);
    const u = await User.findOne({ username: "oldtimer" }).select("+passwordHash +hash +salt");
    assert.match(u.passwordHash, /^(argon2id|scrypt)\$/);
    assert.ok(!u.hash && !u.salt, "old PBKDF2 hash removed");
    assert.equal((await client().post("/login", { username: "OldTimer@Example.com", password: "Old-Pass-1234!" })).status, 302, "email works too, any case");
    assert.equal((await client().post("/login", { username: "oldtimer", password: "Old-Pass-1235!" })).status, 401);
  });

  it("sign-up and reset refuse a weak password with a clear reason", async () => {
    let r = await client().post("/signup", { username: "weakling", email: "weakling@example.com", password: "weakling12345" });
    assert.equal(r.status, 400);
    assert.match(await r.text(), /uppercase letter/);
    r = await client().post("/signup", { username: "kiran77", email: "kiran@example.com", password: "Kiran77-Home!" });
    assert.equal(r.status, 400);
    assert.match(await r.text(), /username or email/);
    assert.equal(await User.countDocuments({ username: { $in: ["weakling", "kiran77"] } }), 0);
    const page = await (await client().get("/signup")).text();
    assert.ok(page.includes("data-pw-rules") && page.includes("/js/password.js"), "sign-up shows the live checklist");
  });

  it("one wrong password doesn't block the right one; 5 in a row lock the account for a while", async () => {
    const c = client();
    assert.equal((await c.post("/login", { username: "fguest", password: "WrongPass99" })).status, 401);
    assert.equal((await client().post("/login", { username: "fguest", password: "Blue-Train-7pm!" })).status, 302, "one mistake is fine");
    for (let i = 0; i < 4; i++) assert.equal((await c.post("/login", { username: "fguest", password: "WrongPass99" })).status, 401);
    let r = await c.post("/login", { username: "fguest", password: "WrongPass99" });
    assert.equal(r.status, 429, "5th wrong password locks");
    assert.match(await r.text(), /wait 1 minute/);
    r = await c.post("/login", { username: "fguest", password: "Blue-Train-7pm!" });
    assert.equal(r.status, 429, "even the right password waits while locked");
    // An unknown user gets the same answer as a wrong password (no account guessing)
    const unknown = await client().post("/login", { username: "nobody-here", password: "WrongPass99" });
    assert.equal(unknown.status, 401); assert.match(await unknown.text(), /Incorrect username or password/);
    await User.updateOne({ username: "fguest" }, { $set: { failedLogins: 0 }, $unset: { lockUntil: 1 } });
  });

  it("login asks for the code; wrong code fails, right code logs in, a code works only once", async () => {
    const c = client();
    let r = await c.post("/login", { username: "twofa1", password: "Blue-Train-7pm!" });
    assert.equal(loc(r), "/login/2fa");
    assert.equal(loc(await c.get("/trips")), "/login", "not logged in yet");
    r = await c.post("/login/2fa", { code: "123456" === totp.codeAt(secret, totp.stepNow() + 1) ? "654321" : "123456" });
    assert.equal(r.status, 401);
    const code = totp.codeAt(secret, totp.stepNow() + 1);   // agla code (pichhla enable mein use ho chuka)
    r = await c.post("/login/2fa", { code });
    assert.equal(r.status, 302);
    assert.equal((await c.get("/trips")).status, 200);

    const c2 = client();
    await c2.post("/login", { username: "twofa1", password: "Blue-Train-7pm!" });
    assert.equal((await c2.post("/login/2fa", { code })).status, 401, "same code can't be used twice");
    r = await c2.post("/login/2fa", { code: u2.backup[0] });
    assert.equal(r.status, 302, "backup code works");
    const c3 = client();
    await c3.post("/login", { username: "twofa1", password: "Blue-Train-7pm!" });
    assert.equal((await c3.post("/login/2fa", { code: u2.backup[0] })).status, 401, "backup code only once");
  });

  it("turning it off needs the password and a code", async () => {
    let r = await u2.post("/account/2fa/disable", { password: "wrong-pass1", code: u2.backup[1] });
    assert.equal((await User.findOne({ username: "twofa1" })).totpEnabled, true);
    r = await u2.post("/account/2fa/disable", { password: "Blue-Train-7pm!", code: "000000" === totp.codeAt(secret, totp.stepNow()) ? "999999" : "000000" });
    assert.equal((await User.findOne({ username: "twofa1" })).totpEnabled, true, "wrong code: still on");
    r = await u2.post("/account/2fa/disable", { password: "Blue-Train-7pm!", code: u2.backup[1] });
    assert.equal(loc(r), "/profile#twofa");
    assert.equal((await User.findOne({ username: "twofa1" })).totpEnabled, false);
  });
});

describe("map search, language, app install, pages", () => {
  it("map API returns places inside the box only", async () => {
    await Listing.updateOne({ _id: lid }, { lat: 15.5, lng: 73.8 });
    let j = await (await anon.get("/api/map?bbox=15,73,16,74")).json();
    assert.ok(j.items.some(i => i.id === lid));
    j = await (await anon.get("/api/map?bbox=28,76,29,78")).json();
    assert.ok(!j.items.some(i => i.id === lid));
    j = await (await anon.get("/api/map?bbox=bad")).json();
    assert.equal(j.ok, false);
    const page = await (await anon.get("/listings?view=map&bbox=15,73,16,74")).text();
    assert.ok(page.includes('id="ixMap"') && page.includes("Weekend Beach House"));
  });

  it("switches to Hindi and back", async () => {
    const c = client();
    const r = await c.post("/lang", { lang: "hi", next: "/" });
    assert.equal(loc(r), "/");
    let page = await (await c.get("/")).text();
    assert.ok(page.includes('lang="hi"') && page.includes("अपनी जगह खोजें"));
    await c.post("/lang", { lang: "en", next: "/" });
    page = await (await c.get("/")).text();
    assert.ok(page.includes("Find your place."));
    assert.equal(loc(await c.post("/lang", { lang: "hi", next: "//evil.example" })), "/listings", "no open redirect");
  });

  it("serves the app manifest, icons, service worker and offline page", async () => {
    const m = await anon.get("/manifest.webmanifest");
    assert.equal(m.status, 200);
    assert.equal((await m.json()).short_name, "Stayora");
    const sw = await anon.get("/sw.js");
    assert.equal(sw.status, 200);
    assert.match(sw.headers.get("cache-control"), /no-cache/);
    for (const p of ["/icons/icon-192.png", "/icons/icon-512.png", "/icons/icon-maskable-512.png", "/apple-touch-icon.png", "/offline.html"]) {
      assert.equal((await anon.get(p)).status, 200, p);
    }
  });

  it("new pages render for every role without errors", async () => {
    await Listing.updateOne({ _id: lid }, { image: "https://example.com/beach.jpg" });
    for (const [c, p] of [[guest, "/inbox"], [guest, "/saved-searches"], [guest, "/profile"], [guest, `/listings/${lid}`], [admin, "/admin"], [host, "/host"], [anon, `/listings/${lid}`], [anon, "/listings?view=map"], [guest, "/trips"]]) {
      const r = await c.get(p);
      assert.equal(r.status, 200, p);
    }
    const show = await (await guest.get(`/listings/${lid}`)).text();
    assert.ok(show.includes('id="glDialog"') && show.includes('id="rpDialog"') && show.includes("bw-coupon"));
  });
});

describe("help & support, bulk reply, announcements", () => {
  const SupportTicket = require("../Models/supportTicket.js");
  const Announcement = require("../Models/announcement.js");
  let bid, tid;

  it("guest opens a request about their booking; writing again joins the same request", async () => {
    bid = String((await Booking.findOne({ guest: guestU._id, status: "confirmed" }))._id);
    const form = await (await guest.get(`/support/new?booking=${bid}&category=refund`)).text();
    assert.ok(form.includes('value="refund" selected'), "category pre-selected");
    let r = await guest.post("/support", { category: "refund", booking: bid, subject: "Refund not received yet", body: "I cancelled 10 days ago, no money yet." });
    const t = await SupportTicket.findOne({ user: guestU._id });
    tid = String(t._id);
    assert.equal(loc(r), `/support/${tid}`);
    assert.equal(t.urgent, true); assert.match(t.ref, /^SR-[0-9A-F]{6}$/); assert.ok(t.bookingCode);
    r = await guest.post("/support", { category: "refund", booking: bid, subject: "Refund still not here", body: "Please help, writing again." });
    assert.equal(loc(r), `/support/${tid}`);
    assert.equal(await SupportTicket.countDocuments({ user: guestU._id }), 1, "no duplicate request");
    assert.equal((await SupportTicket.findById(tid)).messages.length, 2);
    // someone else's booking is refused
    r = await guest2.post("/support", { category: "booking", booking: bid, subject: "Not my booking", body: "trying another booking" });
    assert.match(loc(r), /^\/support\/new/);
    assert.equal(await SupportTicket.countDocuments({ user: guest2U._id }), 0);
  });

  it("only the owner (and admins) can see a request", async () => {
    assert.equal((await guest2.get(`/support/${tid}`)).status, 404);
    assert.equal((await guest2.post(`/support/${tid}/reply`, { body: "hacking in" })).status, 404);
    assert.equal((await guest.get(`/support/${tid}`)).status, 200);
    assert.equal((await guest.get("/admin/support")).status, 403);
    assert.equal((await guest.post("/admin/support/bulk", { scope: "all", action: "resolve" })).status, 403);
    assert.equal((await admin.get(`/admin/support/${tid}`)).status, 200);
  });

  it("admin reply shows a badge to the user and sends one email", async () => {
    const before = mailsTo("fguest@example.com", /support replied/i).length;
    await admin.post(`/admin/support/${tid}/reply`, { body: "Your refund is on the way.", status: "answered" });
    const t = await SupportTicket.findById(tid);
    assert.equal(t.status, "answered"); assert.equal(t.unreadUser, true);
    assert.equal(mailsTo("fguest@example.com", /support replied/i).length - before, 1);
    let page = await (await guest.get("/trips")).text();
    assert.ok(page.includes("sn-dot"), "unread dot in the navbar");
    page = await (await guest.get(`/support/${tid}`)).text();
    assert.ok(page.includes("Your refund is on the way."));
    assert.equal((await SupportTicket.findById(tid)).unreadUser, false, "seen after opening");
  });

  it("admin replies to ALL matching requests at once (outage)", async () => {
    // 40 users write about the same failed booking problem
    const users = await User.insertMany(Array.from({ length: 40 }, (_, i) => ({ username: "bulk" + i, email: `bulk${i}@example.com` })));
    await SupportTicket.insertMany(users.map(u => ({ user: u._id, userName: u.username, userEmail: u.email, category: "booking", subject: "Booking is not going through", messages: [{ from: "user", body: "Payment page fails" }] })));
    const page = await (await admin.get("/admin/support?category=booking")).text();
    assert.ok(page.includes("All 40 matching"));
    // outbox sirf 20 yaad rakhta hai, isliye console par chhape gaye mails gino
    let sent = 0; const log = console.log;
    console.log = (...x) => { if (/\[mail:console\] To: bulk\d+@/.test(String(x[0]))) sent++; else log(...x); };
    let r;
    try { r = await admin.post("/admin/support/bulk", { scope: "all", category: "booking", status: "", q: "", action: "reply", body: "The payment problem is fixed now. Please try again.", notifyEmail: "1" }); }
    finally { console.log = log; }
    assert.equal(r.status, 302);
    assert.equal(await SupportTicket.countDocuments({ category: "booking", status: "answered", unreadUser: true }), 40);
    assert.equal(sent, 25, "email capped, the rest see it on the site");
    assert.equal((await SupportTicket.findById(tid)).status, "answered", "other category untouched");
    const one = await SupportTicket.findOne({ userName: "bulk7" });
    assert.equal(one.messages.at(-1).bulk, true);
    // selected ids only + resolve
    // Solving needs a written resolution, not just a click
    await admin.post("/admin/support/bulk", { scope: "selected", ids: String(one._id), action: "resolve" });
    assert.equal((await SupportTicket.findById(one._id)).status, "answered", "no resolution, nothing solved");
    await admin.post("/admin/support/bulk", { scope: "selected", ids: String(one._id), action: "resolve", body: "Payments were fixed at 3 PM; please book again." });
    const solved = await SupportTicket.findById(one._id);
    assert.equal(solved.status, "resolved"); assert.match(solved.resolution, /Payments were fixed/);
    assert.equal(await SupportTicket.countDocuments({ category: "booking", status: "resolved" }), 1);
  });

  it("announcement reaches the chosen audience and can be closed", async () => {
    await admin.post("/admin/announcements", { title: "Payments are slow right now", body: "We are fixing it.", audience: "hosts", level: "warning", days: "1" });
    const a = await Announcement.findOne();
    assert.ok(a && a.active);
    assert.ok((await (await host.get("/listings")).text()).includes("Payments are slow right now"), "host sees it");
    assert.ok(!(await (await guest2.get("/listings")).text()).includes("Payments are slow right now"), "non-host does not");
    assert.ok(!(await (await anon.get("/listings")).text()).includes("Payments are slow right now"));
    assert.equal(loc(await host.post(`/announcements/${a._id}/dismiss`, { next: "/listings" })), "/listings");
    assert.ok(!(await (await host.get("/listings")).text()).includes("Payments are slow right now"), "closed");
    await admin.post("/admin/announcements", { title: "Diwali offer for everyone", audience: "all", level: "success", days: "3" });
    assert.ok((await (await anon.get("/listings")).text()).includes("Diwali offer for everyone"), "visitors too");
    assert.equal((await guest.post("/admin/announcements", { title: "Not an admin", audience: "all" })).status, 403);
    await admin.post(`/admin/announcements/${a._id}/toggle`);
    assert.equal((await Announcement.findById(a._id)).active, false);
  });

  it("support, duties and failed-refund pages render", async () => {
    await Booking.updateOne({ _id: bid }, { $set: { "cancel.refundStatus": "failed", "cancel.refundAmount": 100 } });
    const ad = await (await admin.get("/admin")).text();
    assert.ok(ad.includes("Admin duties") && ad.includes('id="announcements"') && ad.includes("Refunds needing attention"));
    assert.ok(ad.includes((await Booking.findById(bid)).code), "failed refund listed");
    assert.match(ad, /href="\/admin\/support"><svg class="ic"[^>]*><use href="[^"]+#i-headset"><\/use><\/svg> Support requests/, "admin navbar has support link");
    assert.ok(!(await (await guest.get("/support")).text()).includes("Support requests</a>"), "guest navbar has no admin support link");
    await Booking.updateOne({ _id: bid }, { $set: { "cancel.refundStatus": "none" } });
    for (const [c, p] of [[guest, "/support"], [guest, "/support/new"], [admin, "/admin/support"], [admin, "/admin/support?status=resolved&q=SR-"], [anon, "/hosting"], [anon, "/help"]]) {
      assert.equal((await c.get(p)).status, 200, p);
    }
    assert.ok((await (await host.get("/host")).text()).includes("Your responsibilities as a host"));
    assert.ok((await (await anon.get("/hosting")).text()).includes("Honour every booking"));
    assert.ok((await (await guest.get(`/bookings/${bid}`)).text()).includes(`/support/new?booking=${bid}`));
    assert.equal(loc(await anon.get("/support")).startsWith("/login"), true);
  });

  it("a null byte in a search or form does not cause a server error", async () => {
    for (const p of ["/api/suggest?q=%00goa", "/listings?q=%00goa", "/admin/support?q=%00"]) {
      assert.ok((await admin.get(p)).status < 500, p);
    }
    assert.ok((await guest.post("/help/ask", { q: "refund\u0000" }, FETCH)).status < 500);
  });
});

describe("sold out: sorry message and similar places", () => {
  const BookingNight = require("../Models/bookingNight.js");
  let twin, far, full;
  const fill = async (listing, from, n) => {
    const rows = Array.from({ length: n }, (_, i) => ({ listing, night: pricing.addDays(pricing.todayIST(), from + i), blocked: true }));
    await BookingNight.insertMany(rows, { ordered: false }).catch(() => {});   // pehle se booked raatein skip
  };

  it("shows 'all dates booked' with the next free night, and similar free places", async () => {
    await BookingNight.deleteMany({ listing: lid, blocked: true });
    twin = await Listing.create({ title: "Goa Twin Villa", description: "Another bright house in Goa", price: 2200, location: "Goa", country: "India", owner: hostU._id });
    full = await Listing.create({ title: "Goa Packed Cottage", description: "Always busy cottage in Goa", price: 2100, location: "Goa", country: "India", owner: hostU._id });
    far = await Listing.create({ title: "Shimla Hill Cabin", description: "Cabin in the hills of Shimla", price: 1900, location: "Shimla", country: "India", owner: hostU._id });
    await fill(lid, 0, 31);
    await fill(full._id, 0, 30);
    const page = await (await guest2.get(`/listings/${lid}`)).text();
    assert.match(page, /Sorry, all dates in the next 30 days are booked/);
    assert.ok(page.includes(app.locals.fmtDate(pricing.addDays(pricing.todayIST(), 31))), "next free night shown");
    assert.ok(page.includes('id="similar"') && page.includes("Similar places you can book now"));
    assert.ok(page.includes("Goa Twin Villa"), "same city first");
    assert.ok(!page.includes("Goa Packed Cottage"), "fully booked place is not suggested");
    assert.ok(page.indexOf("Goa Twin Villa") < page.indexOf("Shimla Hill Cabin") || !page.includes("Shimla Hill Cabin"));
  });

  it("dates taken while reserving: sorry + places free on those exact dates", async () => {
    // twin is free on day 5-8, far is busy on those days
    await fill(far._id, 5, 3);
    const r = await guest2.post(`/listings/${lid}/book`, { checkIn: day(5), checkOut: day(8), guests: "1" });
    assert.equal(loc(r), `/listings/${lid}?checkIn=${day(5)}&checkOut=${day(8)}#similar`);
    const page = await (await guest2.get(`/listings/${lid}?checkIn=${day(5)}&checkOut=${day(8)}`)).text();
    assert.match(page, /Sorry, .* is already booked here/);
    assert.match(page, /just booked by someone else/, "flash");
    assert.ok(page.includes("Similar places free on your dates") && page.includes("Goa Twin Villa"));
    assert.ok(!page.includes("Shimla Hill Cabin"), "busy on those dates");
  });

  it("free listing shows no sorry message, only 'you may like'", async () => {
    await BookingNight.deleteMany({ listing: { $in: [lid, full._id, far._id] }, blocked: true });
    const page = await (await anon.get(`/listings/${lid}`)).text();
    assert.ok(!/Sorry, all dates/.test(page));
    assert.ok(page.includes("Similar places you may like"));
    assert.equal((await anon.get(`/listings/${lid}?checkIn=bad&checkOut=2020-01-01`)).status, 200, "bad dates ignored");
    await Listing.deleteMany({ _id: { $in: [twin._id, full._id, far._id] } });
  });
});

describe("versioned CSS / JS links", () => {
  it("pages link CSS and JS with a content version that loads", async () => {
    const page = await (await anon.get(`/listings/${lid}`)).text();
    const links = [...page.matchAll(/(?:href|src)="(\/(?:css|js)\/[^"]+)"/g)].map(m => m[1]);
    assert.ok(links.length >= 5);
    for (const l of links) {
      assert.match(l, /\?v=[0-9a-f]{10}$/, l);
      assert.equal((await anon.get(l)).status, 200, l);
    }
  });
});

describe("smart help bot, call request, WhatsApp", () => {
  const SupportTicket = require("../Models/supportTicket.js");
  it("bot answers from the guest's own bookings", async () => {
    const b = await Booking.findOne({ guest: guestU._id, status: "confirmed" });
    await Booking.updateOne({ _id: b._id }, { $set: { status: "cancelled", "cancel.at": new Date(), "cancel.refundAmount": 1234, "cancel.refundStatus": "processed" } });
    const r = await guest.post("/help/ask", { q: "mera refund kab aayega?" }, FETCH);
    const d = await r.json();
    assert.equal(d.ok, true); assert.equal(d.intent, "refund");
    assert.match(d.lines.join(" "), /₹1,234/);
    assert.match(d.lines.join(" "), new RegExp(b.code));
    await Booking.updateOne({ _id: b._id }, { $set: { status: "confirmed" }, $unset: { cancel: 1 } });
    const other = await (await guest2.post("/help/ask", { intent: "refund" }, FETCH)).json();
    assert.ok(!other.lines.join(" ").includes(b.code), "never another user's booking");
    const anonA = await (await anon.post("/help/ask", { intent: "refund" }, FETCH)).json();
    assert.ok(anonA.actions[0].href.startsWith("/login"));
    const unk = await (await guest.post("/help/ask", { q: "hello there" }, FETCH)).json();
    assert.equal(unk.intent, null);
    assert.equal((await guest.post("/help/ask", { intent: "bogus" }, FETCH)).status, 400);
  });

  it("call request: Hindi, encrypted number, admin sees it, repeats update the same request", async () => {
    const page = await (await guest2.get("/support")).text();
    assert.ok(page.includes('id="assistant"') && page.includes('id="callback"'));
    assert.ok(!page.includes("wa.me/"), "no WhatsApp button without SUPPORT_WHATSAPP");
    let r = await guest2.post("/support/callback", { lang: "hi", phone: "12345" });
    assert.equal(loc(r), "/support#callback");
    r = await guest2.post("/support/callback", { lang: "hi", phone: "98765 43210", note: "refund ke baare mein" });
    const t = await SupportTicket.findOne({ user: guest2U._id, category: "callback" }).select("+callbackPhoneEnc");
    assert.equal(loc(r), `/support/${t._id}`);
    assert.equal(t.callbackLang, "hi"); assert.equal(t.urgent, true); assert.equal(t.callbackLast4, "3210");
    assert.ok(t.callbackPhoneEnc && !t.callbackPhoneEnc.includes("9876543210"), "stored encrypted");
    await guest2.post("/support/callback", { lang: "en", phone: "9876543210" });
    assert.equal(await SupportTicket.countDocuments({ user: guest2U._id, category: "callback" }), 1);
    assert.equal((await SupportTicket.findById(t._id)).callbackLang, "en");
    const adminPage = await (await admin.get(`/admin/support/${t._id}`)).text();
    assert.ok(adminPage.includes('href="tel:+919876543210"') && adminPage.includes("English"));
    assert.ok(!(await (await guest2.get(`/support/${t._id}`)).text()).includes("9876543210"), "user page doesn't echo the full number");
    assert.equal((await guest.get(`/support/${t._id}`)).status, 404);
    assert.match(loc(await anon.post("/support/callback", { lang: "hi", phone: "9876543210" })), /^\/login/);
    // "callback" can't be picked on the normal form
    assert.ok(!(await (await guest2.get("/support/new")).text()).includes('value="callback"'));
  });

  it("WhatsApp button appears when the number is set", async () => {
    app.locals.SUPPORT_WHATSAPP = "919999999999";
    try { assert.ok((await (await guest2.get("/support")).text()).includes("https://wa.me/919999999999")); }
    finally { app.locals.SUPPORT_WHATSAPP = null; }
  });
});

describe("call alerts, queue, busy mode, call outcomes", () => {
  const SupportTicket = require("../Models/supportTicket.js");
  const NotifyState = require("../Models/notifyState.js");
  const alerts = require("../services/adminAlerts.js");

  it("a call request emails the admin with name, number, language and place in line", async () => {
    await SupportTicket.deleteMany({ category: "callback" });
    await NotifyState.deleteMany({});
    process.env.SUPPORT_NOTIFY_EMAIL = "alerts@example.com";
    let r;
    try { r = await guest.post("/support/callback", { lang: "hi", phone: "9876500011", note: "refund nahi aaya" }); }
    finally { delete process.env.SUPPORT_NOTIFY_EMAIL; }
    const t = await SupportTicket.findOne({ user: guestU._id, category: "callback" });
    assert.equal(loc(r), `/support/${t._id}`);
    const a = mailsTo("alerts@example.com", /Call request/)[0];
    assert.ok(a, "the admin got an email");
    assert.match(a.subject, /\(Hindi\) - #1 in line/);
    assert.match(a.text, /\+919876500011/); assert.match(a.text, /fguest/); assert.match(a.text, /refund nahi aaya/);
    const page = await (await guest.get(`/support/${t._id}`)).text();
    assert.match(page, /You are #1 in the call queue/);
    assert.match(page, /We expect to call you (today|tomorrow|on )/);
  });

  it("a flood of requests sends 5 alerts, one 'many requests' alert, then stays quiet", async () => {
    await NotifyState.deleteMany({});
    const t0 = new Date("2026-12-11T06:00:00Z");
    const modes = [];
    for (let i = 0; i < 9; i++) modes.push((await alerts.gate("flood", new Date(t0.getTime() + i * 1000))).mode);
    assert.deepEqual(modes, ["single", "single", "single", "single", "single", "surge", "quiet", "quiet", "quiet"]);
    const next = await alerts.gate("flood", new Date(t0.getTime() + alerts.WINDOW_MS + 5000));
    assert.equal(next.mode, "single"); assert.equal(next.missed, 4, "tells how many came in while paused");
  });

  it("busy mode warns users when many people are waiting", async () => {
    process.env.CALL_BUSY_AT = "1";
    try { assert.match(await (await guest2.get("/support")).text(), /We are getting a lot of calls right now \(1 person waiting\)/); }
    finally { delete process.env.CALL_BUSY_AT; }
    assert.ok(!(await (await guest2.get("/support")).text()).includes("a lot of calls"));
  });

  it("admin marks 'couldn't reach' and 'called'; the user sees it; next in line opens", async () => {
    await guest2.post("/support/callback", { lang: "en", phone: "9876500022" });
    const [first, second] = await SupportTicket.find({ category: "callback", status: "open" }).sort({ _id: 1 });
    let r = await admin.post(`/admin/support/${first._id}/called`, { outcome: "no_answer" });
    assert.equal(loc(r), `/admin/support/${second._id}`, "jumps to the next person in line");
    let t = await SupportTicket.findById(first._id);
    assert.equal(t.status, "waiting_user"); assert.equal(t.unreadUser, true); assert.match(t.messages.at(-1).body, /couldn't reach you/);
    r = await admin.post(`/admin/support/${second._id}/called`, { outcome: "reached", note: "Explained the refund timeline." });
    t = await SupportTicket.findById(second._id);
    assert.equal(t.status, "resolved"); assert.match(t.messages.at(-1).body, /We called you on .*Explained the refund timeline/s);
    assert.equal((await guest.post(`/admin/support/${first._id}/called`, { outcome: "reached" })).status, 403);

  });

  it("bulk reply can also close every waiting call request", async () => {
    await guest.post("/support/callback", { lang: "hi", phone: "9876500011" });
    assert.ok(await SupportTicket.countDocuments({ category: "callback", status: { $ne: "resolved" } }) >= 1);
    await admin.post("/admin/support/bulk", { scope: "all", category: "booking", status: "", q: "", action: "reply", body: "Payments are working again.", closeCallbacks: "1" });
    assert.equal(await SupportTicket.countDocuments({ category: "callback", status: { $ne: "resolved" } }), 0);
    const t = await SupportTicket.findOne({ user: guestU._id, category: "callback" }).sort({ _id: -1 });
    assert.match(t.messages.at(-1).body, /Payments are working again\.[\s\S]*closing your call request/);
  });

  it("a safety request emails the admin straight away, and Telegram is gone", async () => {
    process.env.SUPPORT_NOTIFY_EMAIL = "alerts@example.com";
    try { await guest2.post("/support", { category: "safety", subject: "Unsafe wiring in the room", body: "Sparks from the switch board" }); }
    finally { delete process.env.SUPPORT_NOTIFY_EMAIL; }
    assert.equal(mailsTo("alerts@example.com", /Unsafe wiring/).length, 1, "one email, not two");
    assert.deepEqual(alerts.status(), { email: false });
    const page = await (await admin.get("/admin/support")).text();
    assert.ok(!/telegram/i.test(page), "no Telegram on the admin page");
    assert.equal((await admin.post("/admin/support/test-alert", {})).status, 404, "the Telegram test route is removed");
  });
});

describe("finishing support requests: cancel, remove, close, delete", () => {
  const SupportTicket = require("../Models/supportTicket.js");
  const Notification = require("../Models/notification.js");
  const callQueue = require("../services/callQueue.js");
  const sla = require("../services/supportSla.js");
  const ask = async (c, u, subject, category = "technical") => { await c.post("/support", { category, subject, body: "Something is wrong here" }); return SupportTicket.findOne({ user: u._id, subject }); };
  // straight into the database: the form takes at most 5 call requests an hour from one address
  const call = (u) => SupportTicket.create({ user: u._id, userName: u.username, userEmail: u.email, category: "callback", priority: "urgent", urgent: true, callbackLast4: "0011", callbackLang: "hi", subject: "Please call me (Hindi)", messages: [{ from: "user", body: "Please call me" }] });
  before(async () => { await SupportTicket.deleteMany({}); });

  it("a user cancels a call request: it leaves the queue and the admin can't call it any more", async () => {
    const t = await call(guestU);
    assert.equal(await callQueue.waiting(), 1);
    assert.match(await (await guest.get("/support")).text(), /you are #1 in line[\s\S]*Cancel call request/);
    assert.equal((await guest2.post(`/support/${t._id}/cancel`)).status, 404, "only your own request");
    assert.equal((await SupportTicket.findById(t._id)).status, "open");
    await guest.post(`/support/${t._id}/cancel`);
    assert.equal((await SupportTicket.findById(t._id)).status, "closed");
    assert.equal(await callQueue.waiting(), 0);
    await admin.post(`/admin/support/${t._id}/called`, { outcome: "reached" });
    assert.equal((await SupportTicket.findById(t._id)).status, "closed", "a cancelled call stays cancelled");
    assert.ok((await (await guest.get("/support")).text()).includes("Request a call"), "a new call can be requested");
  });

  it("a call someone took or that waited long stays in line, and isn't escalated at night", async () => {
    const t = await call(guest2U);
    await admin.post(`/admin/support/${t._id}/update`, { assign: "me" });
    assert.equal((await SupportTicket.findById(t._id)).status, "assigned");
    assert.equal(await callQueue.waiting(), 1);
    assert.match(await (await guest2.get(`/support/${t._id}`)).text(), /You are #1 in the call queue/);
    await SupportTicket.collection.updateOne({ _id: t._id }, { $set: { lastMessageAt: new Date(Date.now() - 9 * 3600000) } });
    await sla.sweep();
    assert.equal((await SupportTicket.findById(t._id)).status, "assigned");
    // no answer: the user is told and gets back in line with one click, without typing the number again
    const bells = await Notification.countDocuments({ user: guest2U._id, title: "We tried to call you" });
    await admin.post(`/admin/support/${t._id}/called`, { outcome: "no_answer" });
    assert.equal(await Notification.countDocuments({ user: guest2U._id, title: "We tried to call you" }), bells + 1);
    assert.ok((await (await guest2.get(`/support/${t._id}`)).text()).includes("Call me again"));
    await guest2.post(`/support/${t._id}/reopen`);
    assert.equal(await callQueue.waiting(), 1);
    await admin.post(`/admin/support/${t._id}/called`, { outcome: "reached" });
  });

  it("a user removes a finished request from the list, not an open one; a new reply brings it back", async () => {
    const t = await ask(guest, guestU, "Map does not load");
    await guest.post(`/support/${t._id}/remove`);
    assert.ok((await (await guest.get("/support")).text()).includes("Map does not load"), "still open: stays");
    await guest.post(`/support/${t._id}/resolve`);
    assert.equal((await guest2.post(`/support/${t._id}/remove`)).status, 404);
    await guest.post(`/support/${t._id}/remove`);
    assert.ok(!(await (await guest.get("/support")).text()).includes("Map does not load"));
    assert.ok(await SupportTicket.exists({ _id: t._id }), "Stayora still has it");
    await admin.post(`/admin/support/${t._id}/reply`, { body: "We also fixed the zoom." });
    assert.ok((await (await guest.get("/support")).text()).includes("Map does not load"));
    await guest.post(`/support/${t._id}/resolve`);
    await guest.post("/support/remove-finished");
    assert.ok(!(await (await guest.get("/support")).text()).includes("Map does not load"));
  });

  it("an admin closes without a reply, reopens, and deletes only finished requests", async () => {
    const t = await ask(guest2, guest2U, "Sent by mistake");
    await admin.post(`/admin/support/${t._id}/delete`);
    assert.ok(await SupportTicket.exists({ _id: t._id }), "an open request can't be deleted");
    for (const p of ["close", "delete"]) assert.equal((await guest2.post(`/admin/support/${t._id}/${p}`)).status, 403, p);
    let r = await admin.post(`/admin/support/${t._id}/close`, { next: "/admin/support?status=" });
    assert.equal(loc(r), "/admin/support?status=");
    assert.equal(loc(await admin.post(`/admin/support/${t._id}/close`, { next: "https://evil.example" })), `/admin/support/${t._id}`);
    assert.equal((await SupportTicket.findById(t._id)).status, "closed");
    assert.match(await (await guest2.get(`/support/${t._id}`)).text(), /This request was closed/);
    await admin.post(`/admin/support/${t._id}/reply`, { body: "Too late to answer" });
    assert.equal((await SupportTicket.findById(t._id)).status, "closed", "a reply doesn't silently reopen it");
    await admin.post(`/admin/support/${t._id}/update`, { status: "open" });
    const again = await SupportTicket.findById(t._id);
    assert.equal(again.status, "open"); assert.ok(!again.resolvedAt && !again.resolution);
    await admin.post(`/admin/support/${t._id}/update`, { status: "closed", priority: "low" });
    const c = await SupportTicket.findById(t._id);
    assert.equal(c.status, "closed"); assert.equal(c.priority, "low", "other changes in the same form are kept");
    r = await admin.post(`/admin/support/${t._id}/delete`);
    assert.equal(await SupportTicket.exists({ _id: t._id }), null);
    assert.equal(await Notification.countDocuments({ link: `/support/${t._id}` }), 0, "no notification to a missing page");
    assert.equal((await guest2.get(`/support/${t._id}`)).status, 404);
  });

  it("many at once: close, delete ticked finished ones, and 'handled by' limits who gets a reply", async () => {
    await SupportTicket.deleteMany({});
    const mk = (n, x = {}) => SupportTicket.create({ user: guestU._id, userName: "fguest", category: "technical", subject: "Many " + n, messages: [{ from: "user", body: "Hi" }], ...x });
    const [a, b, d] = [await mk(1, { assignedTo: adminU._id, assignedName: "me" }), await mk(2), await mk(3, { status: "closed" })];
    await admin.post("/admin/support/bulk", { scope: "all", assigned: "me", action: "reply", body: "Only for my requests" });
    const st = async (x) => (await SupportTicket.findById(x._id)).status;
    assert.equal(await st(a), "answered"); assert.ok((await SupportTicket.findById(a._id)).firstResponseAt);
    assert.equal(await st(b), "open", "someone else's request gets no reply");
    await admin.post("/admin/support/bulk", { scope: "all", status: "all", action: "reply", body: "To everyone with an open one" });
    assert.equal(await st(d), "closed", "closed ones stay closed");
    await admin.post("/admin/support/bulk", { scope: "all", status: "all", action: "delete" });
    assert.equal(await SupportTicket.countDocuments(), 3, "delete needs ticked requests");
    const ids = new URLSearchParams([["scope", "selected"], ["action", "delete"], ["ids", String(a._id)], ["ids", String(d._id)]]);
    await admin.post("/admin/support/bulk", ids);
    assert.equal(await SupportTicket.exists({ _id: d._id }), null); assert.ok(await SupportTicket.exists({ _id: a._id }), "open ones are kept");
    await admin.post("/admin/support/bulk", { scope: "all", action: "close" });
    assert.equal(await SupportTicket.countDocuments({ status: "closed" }), 2);
    const page = await (await admin.get("/admin/support?status=done")).text();
    assert.ok(page.includes("Many 1") && page.includes("Delete"));
  });
});

describe("continue with Google (OAuth with state + PKCE)", () => {
  const oauth = require("../services/oauth.js");
  const realFinish = oauth.finish;
  let next = null;   // what the fake provider answers
  before(() => { oauth.finish = async (key, code, verifier) => { assert.ok(verifier && verifier.length >= 43, "PKCE verifier sent"); return next; }; });
  after(() => { oauth.finish = realFinish; });

  const startLogin = async (c) => {
    const r = await c.get("/auth/google");
    const u = new URL(loc(r));
    return { u, state: u.searchParams.get("state") };
  };

  it("the button sends you to Google with a random state and an S256 PKCE challenge", async () => {
    const page = await (await client().get("/login")).text();
    assert.ok(page.includes('href="/auth/google"') && page.includes("Continue with Google"));
    assert.ok(!page.includes("/auth/github"), "a provider without keys has no button");
    const { u, state } = await startLogin(client());
    assert.equal(u.origin + u.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
    assert.equal(u.searchParams.get("code_challenge_method"), "S256");
    assert.ok(state.length >= 40 && u.searchParams.get("code_challenge").length >= 43);
    assert.match(u.searchParams.get("redirect_uri"), /\/auth\/google\/callback$/);
    assert.equal(loc(await client().get("/auth/github")), "/login", "disabled provider");
  });

  it("a wrong or reused state is refused (no login CSRF)", async () => {
    const c = client();
    const { state } = await startLogin(c);
    next = { id: "g-evil", email: "evil@example.com", name: "Evil", hint: "evil" };
    assert.equal(loc(await c.get("/auth/google/callback?state=wrong" + state.slice(5) + "&code=abc")), "/login");
    assert.equal(loc(await c.get("/auth/google/callback?state=" + state + "&code=abc")), "/login", "state is used up after one try");
    assert.equal(await User.countDocuments({ googleId: "g-evil" }), 0);
  });

  it("a new Google user gets a verified account with no password, and can set one later", async () => {
    const c = client();
    const { state } = await startLogin(c);
    next = { id: "g-100", email: "meera.s@example.com", name: "Meera S", hint: "meera.s" };
    const r = await c.get("/auth/google/callback?state=" + state + "&code=abc");
    assert.equal(r.status, 302); assert.notEqual(loc(r), "/login");
    const u = await User.findOne({ googleId: "g-100" }).select("+passwordHash");
    assert.ok(u && u.emailVerified && u.passwordSet === false && !u.passwordHash);
    assert.equal(u.username, "meeras");
    assert.equal((await c.get("/trips")).status, 200, "logged in");
    assert.equal((await client().post("/login", { username: "meeras", password: "Anything-123!" })).status, 401, "no password yet");
    const prof = await (await c.get("/profile")).text();
    assert.ok(prof.includes("Set a password") && prof.includes("Connected"));
    assert.equal(loc(await c.post("/profile/connected/google/remove", {})), "/profile#security", "can't remove the only way to log in");
    await c.post("/profile/password", { password: "Lotus-Pond-4am!", confirm: "Lotus-Pond-4am!" });
    assert.equal((await client().post("/login", { username: "meera.s@example.com", password: "Lotus-Pond-4am!" })).status, 302, "password set without a current one");
    // Logging in again with Google finds the same account
    const c2 = client(); const s2 = await startLogin(c2);
    await c2.get("/auth/google/callback?state=" + s2.state + "&code=abc");
    assert.equal(await User.countDocuments({ email: "meera.s@example.com" }), 1);
  });

  it("no verified email from Google: refused, nothing created", async () => {
    const c = client(); const { state } = await startLogin(c);
    next = { id: "g-200", email: "", name: "No Mail", hint: "nomail" };
    assert.equal(loc(await c.get("/auth/google/callback?state=" + state + "&code=abc")), "/login");
    assert.equal(await User.countDocuments({ googleId: "g-200" }), 0);
  });

  it("linking to an account that never verified its email removes that account's unknown password", async () => {
    const squat = client();
    await squat.post("/signup", { username: "squatter", email: "victim@example.com", password: "Squat-Pass-77!" });
    const c = client(); const { state } = await startLogin(c);
    next = { id: "g-300", email: "victim@example.com", name: "Real Owner", hint: "victim" };
    await c.get("/auth/google/callback?state=" + state + "&code=abc");
    const u = await User.findOne({ email: "victim@example.com" }).select("+passwordHash");
    assert.equal(u.googleId, "g-300"); assert.equal(u.emailVerified, true); assert.ok(!u.passwordHash && u.passwordSet === false);
    assert.equal((await client().post("/login", { username: "squatter", password: "Squat-Pass-77!" })).status, 401, "the squatter's password no longer works");
    assert.equal(loc(await squat.get("/profile")), "/login", "and their session is closed");
  });

  it("2-step verification still applies after Google", async () => {
    await User.updateOne({ googleId: "g-100" }, { $set: { totpEnabled: true } });
    const c = client(); const { state } = await startLogin(c);
    next = { id: "g-100", email: "meera.s@example.com", name: "Meera S", hint: "meera.s" };
    assert.equal(loc(await c.get("/auth/google/callback?state=" + state + "&code=abc")), "/login/2fa");
    assert.equal(loc(await c.get("/trips")), "/login", "not logged in before the code");
    await User.updateOne({ googleId: "g-100" }, { $set: { totpEnabled: false } });
  });
});

describe("mobile number by SMS code", () => {
  const Setting = require("../Models/setting.js");
  const realFetch = global.fetch, sent = []; let refuse = false, c, id;
  const again = () => User.updateOne({ _id: id }, { $unset: { phoneOtpSentAt: 1 } });   // skip the 45 seconds
  const ask = async (phone = "98765 43210") => { await again(); await c.post("/profile/phone", { phone }); return (await c.get("/profile")).text(); };
  before(async () => {
    c = client(); await signup(c, "smsuser"); id = (await User.findOne({ username: "smsuser" }))._id;
    process.env.SMS_PROVIDER = "fast2sms"; process.env.FAST2SMS_KEY = "k"; process.env.SMS_DAILY_MAX = "6";
    global.fetch = /** @type {any} */ ((url, o) => {
      if (!String(url).startsWith("https://www.fast2sms.com/")) return realFetch(url, o);
      sent.push(JSON.parse(o.body)); return Promise.resolve(new Response(JSON.stringify(refuse ? { return: false, status_code: 416 } : { return: true })));
    });
  });
  after(async () => { global.fetch = realFetch; process.env.SMS_PROVIDER = "console"; delete process.env.FAST2SMS_KEY; delete process.env.SMS_DAILY_MAX; await Setting.deleteOne({ key: "sms-today" }); });

  it("without keys the page says so and shows no form", async () => {
    delete process.env.FAST2SMS_KEY;
    const html = await ask(); process.env.FAST2SMS_KEY = "k";
    assert.match(html, /Phone verification isn&#39;t available right now/); assert.ok(!html.includes('action="/profile/phone"')); assert.equal(sent.length, 0);
  });
  it("a refused SMS: the page doesn't ask for a code nobody got", async () => {
    refuse = true; const html = await ask(); refuse = false;
    assert.match(html, /couldn&#39;t send the SMS/); assert.ok(!html.includes("416"), "the reason is only for admins"); assert.ok(!html.includes('name="otp"'));
  });
  it("the code from the SMS verifies the number, a wrong one doesn't", async () => {
    const html = await ask(); assert.match(html, /name="otp"/); assert.ok(!html.includes("9876543210"));
    const msg = sent[sent.length - 1], code = /code is (\d{6})/.exec(msg.message)[1];
    assert.equal(msg.numbers, "9876543210"); assert.ok(!html.includes(code), "the code is never on the page");
    await c.post("/profile/phone/verify", { otp: code === "111111" ? "222222" : "111111" }); assert.equal((await User.findById(id)).phoneVerified, false);
    await c.post("/profile/phone/verify", { otp: code });
    const u = await User.findById(id); assert.equal(u.phoneVerified, true); assert.equal(u.phoneLast4, "3210");
  });
  it("5 codes a day for one person and a limit for the whole site, also for requests at the same moment", async () => {
    const { takeSms } = require("../services/smsLimit.js");
    await Setting.deleteOne({ key: "sms-today" });
    const me = await Promise.all(Array.from({ length: 9 }, () => takeSms(id)));
    assert.equal(me.filter(x => x === "ok").length, 5); assert.ok(me.filter(x => x !== "ok").every(x => x === "user"));
    const n = sent.length; assert.match(await ask(), /too many codes today/); assert.equal(sent.length, n);
    const others = await Promise.all(["a", "b", "c"].map(x => takeSms(x)));
    assert.equal(others.filter(x => x === "ok").length, 1); assert.equal(others.filter(x => x === "site").length, 2);
    assert.equal(await takeSms(id, new Date(Date.now() + 864e5)), "ok", "a new day starts empty");
  });
});

describe("forgot password: recovery codes and passkeys", () => {
  const crypto = require("crypto");
  const Passkey = require("../Models/passkey.js");
  // POST JSON with the client's cookies
  const fetchJson = async (c, p, body) => {
    const h = { cookie: Object.entries(c.jar).map(([k, v]) => k + "=" + v).join("; "), "content-type": "application/json", accept: "application/json" };
    const r = await fetch(base + p, { method: "POST", redirect: "manual", headers: h, body: JSON.stringify(body || {}) });
    (r.headers.getSetCookie ? r.headers.getSetCookie() : []).forEach((ck) => { const [kv] = ck.split(";"); const i = kv.indexOf("="); c.jar[kv.slice(0, i)] = kv.slice(i + 1); });
    return { status: r.status, body: await r.json() };
  };

  // ---- A tiny software "phone" that makes and uses a passkey (P-256, "none" attestation) ----
  const b64u = (b) => Buffer.from(b).toString("base64url");
  function cbor(v) {
    const head = (major, n) => n < 24 ? Buffer.from([major << 5 | n]) : n < 256 ? Buffer.from([major << 5 | 24, n]) : Buffer.from([major << 5 | 25, n >> 8, n & 255]);
    if (typeof v === "number") return v >= 0 ? head(0, v) : head(1, -1 - v);
    if (typeof v === "string") { const b = Buffer.from(v); return Buffer.concat([head(3, b.length), b]); }
    if (Buffer.isBuffer(v)) return Buffer.concat([head(2, v.length), v]);
    if (v instanceof Map) return Buffer.concat([head(5, v.size), ...[...v].flatMap(([k, x]) => [cbor(k), cbor(x)])]);
    throw new Error("cbor type");
  }
  function makeDevice(origin) {
    const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
    const jwk = publicKey.export({ format: "jwk" });
    const credId = crypto.randomBytes(16);
    let count = 0, userHandle = null;
    const rpHash = (rpId) => crypto.createHash("sha256").update(rpId).digest();
    const cd = (type, challenge) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
    return {
      create(o) {
        userHandle = o.user.id;
        const cose = cbor(new Map([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, "base64url")], [-3, Buffer.from(jwk.y, "base64url")]]));
        const len = Buffer.from([credId.length >> 8, credId.length & 255]);
        const authData = Buffer.concat([rpHash(o.rp.id), Buffer.from([0x45]), Buffer.alloc(4), Buffer.alloc(16), len, credId, cose]);
        const att = cbor(new Map([["fmt", "none"], ["attStmt", new Map()], ["authData", authData]]));
        return { id: b64u(credId), rawId: b64u(credId), type: "public-key", clientExtensionResults: {},
          response: { clientDataJSON: b64u(cd("webauthn.create", o.challenge)), attestationObject: b64u(att), transports: ["internal"] } };
      },
      get(o, { handle } = {}) {
        count++;
        const ctr = Buffer.alloc(4); ctr.writeUInt32BE(count);
        const authData = Buffer.concat([rpHash(o.rpId), Buffer.from([0x05]), ctr]);
        const cdj = cd("webauthn.get", o.challenge);
        const sig = crypto.sign("sha256", Buffer.concat([authData, crypto.createHash("sha256").update(cdj).digest()]), privateKey);
        return { id: b64u(credId), rawId: b64u(credId), type: "public-key", clientExtensionResults: {},
          response: { clientDataJSON: b64u(cdj), authenticatorData: b64u(authData), signature: b64u(sig), userHandle: handle || userHandle } };
      }
    };
  }

  const owner = client();
  before(async () => { await signup(owner, "rosa"); });

  it("recovery codes: shown once, stored hashed, each works only once and opens the reset page", async () => {
    assert.equal(loc(await owner.post("/account/recovery-codes", { password: "wrong-one" })), "/profile#recovery", "needs the password");
    const r = await owner.post("/account/recovery-codes", { password: "Blue-Train-7pm!" });
    assert.equal(r.status, 200);
    assert.match(r.headers.get("cache-control") || "", /no-store/);
    const codes = [...(await r.text()).matchAll(/<code>([a-z0-9-]+)<\/code>/g)].map(m => m[1]);
    assert.equal(codes.length, 10); assert.equal(new Set(codes).size, 10);
    const u = await User.findOne({ username: "rosa" }).select("+recoveryCodes");
    assert.equal(u.recoveryCodes.length, 10);
    assert.ok(!u.recoveryCodes.some(h => codes.some(c => h.includes(c.replace(/-/g, "")))), "only hashes are saved");
    const prof = await (await owner.get("/profile")).text();
    assert.match(prof, /You have 10 unused codes/, prof.slice(prof.indexOf('id="recovery"'), prof.indexOf('id="recovery"') + 900));

    const stranger = client();
    assert.equal((await stranger.post("/forgot/recovery", { login: "rosa", code: "aaaa-bbbb-cccc" })).status, 401, "a made-up code fails");
    assert.equal((await stranger.post("/forgot/recovery", { login: "someone-else", code: codes[0] })).status, 401, "a code only works for its own account");
    const ok = await stranger.post("/forgot/recovery", { login: "ROSA@example.com", code: codes[0].toUpperCase().replace(/-/g, " ") });
    assert.equal(ok.status, 302); assert.match(loc(ok), /^\/reset\/[a-f0-9]{64}$/);
    assert.equal((await stranger.post(loc(ok), { password: "Paper-Kite-5pm!", confirm: "Paper-Kite-5pm!" })).status, 302);
    assert.equal((await client().post("/login", { username: "rosa", password: "Paper-Kite-5pm!" })).status, 302, "new password works");
    assert.equal((await client().post("/forgot/recovery", { login: "rosa", code: codes[0] })).status, 401, "the same code can't be used twice");
    assert.equal((await User.findOne({ username: "rosa" }).select("+recoveryCodes")).recoveryCodes.length, 9);

    // Making new codes cancels the old ones
    const owner2 = client(); await owner2.post("/login", { username: "rosa", password: "Paper-Kite-5pm!" });
    await owner2.post("/account/recovery-codes", { password: "Paper-Kite-5pm!" });
    assert.equal((await client().post("/forgot/recovery", { login: "rosa", code: codes[1] })).status, 401, "old codes stopped working");
  });

  it("forgot page offers the three ways, and no security questions", async () => {
    const html = await (await client().get("/forgot")).text();
    assert.ok(html.includes("Send reset link") && html.includes("Continue with a passkey") && html.includes("Use recovery code"));
    assert.ok(/passkey\.js/.test(await (await client().get("/login")).text()));
  });

  it("passkey: add one, log in with it from 'forgot password', set a new password without the old one", async () => {
    const c = client(); await c.post("/login", { username: "rosa", password: "Paper-Kite-5pm!" });
    const origin = base;
    const phone = makeDevice(origin);
    assert.equal((await fetchJson(client(), "/account/passkeys/options")).status, 401, "must be logged in to add one");
    const o = await fetchJson(c, "/account/passkeys/options");
    assert.equal(o.status, 200); assert.equal(o.body.options.authenticatorSelection.userVerification, "required");
    const saved = await fetchJson(c, "/account/passkeys", { response: phone.create(o.body.options), name: "Rosa's <b>phone</b>" });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const pk = await Passkey.findOne({});
    assert.equal(pk.name, "Rosa's bphone/b", "name cleaned"); assert.equal(String(pk.user), String((await User.findOne({ username: "rosa" }))._id));
    assert.match(await (await c.get("/profile")).text(), /Rosa&#39;s bphone\/b/);

    // An old challenge can't be replayed
    assert.equal((await fetchJson(c, "/account/passkeys", { response: phone.create(o.body.options) })).status, 400);

    // Forgot password -> passkey -> logged in, sent to set a new password
    const lost = client();
    const a = await fetchJson(lost, "/login/passkey/options", { reset: true });
    assert.equal(a.status, 200);
    const done = await fetchJson(lost, "/login/passkey", { response: phone.get(a.body.options) });
    assert.equal(done.status, 200, JSON.stringify(done.body)); assert.equal(done.body.next, "/profile#security");
    assert.ok((await (await lost.get("/profile")).text()).includes("without the old one"));
    await lost.post("/profile/password", { password: "Night-Owl-3am!", confirm: "Night-Owl-3am!" });
    assert.equal((await client().post("/login", { username: "rosa", password: "Night-Owl-3am!" })).status, 302, "changed without the current password");
    assert.ok((await Passkey.findOne({})).lastUsedAt);

    // Same signed answer again (replay) fails; wrong account handle fails
    const again = client(); const a2 = await fetchJson(again, "/login/passkey/options");
    const answer = phone.get(a2.body.options);
    assert.equal((await fetchJson(again, "/login/passkey", { response: answer })).status, 200);
    assert.equal((await fetchJson(again, "/login/passkey", { response: answer })).status, 400, "challenge used up");
    const other = client(); const a3 = await fetchJson(other, "/login/passkey/options");
    assert.equal((await fetchJson(other, "/login/passkey", { response: phone.get(a3.body.options, { handle: b64u(Buffer.alloc(12, 7)) }) })).status, 401);
    // A different device (not saved) fails
    const thief = client(); const a4 = await fetchJson(thief, "/login/passkey/options");
    assert.equal((await fetchJson(thief, "/login/passkey", { response: makeDevice(origin).get(a4.body.options) })).status, 401);
    // Suspended account: refused
    await User.updateOne({ username: "rosa" }, { $set: { disabled: true } });
    const s = client(); const a5 = await fetchJson(s, "/login/passkey/options");
    assert.equal((await fetchJson(s, "/login/passkey", { response: phone.get(a5.body.options) })).status, 403);
    await User.updateOne({ username: "rosa" }, { $unset: { disabled: 1 } });

    // Remove it
    const c3 = client(); await c3.post("/login", { username: "rosa", password: "Night-Owl-3am!" });
    assert.equal(loc(await c3.post(`/account/passkeys/${pk._id}/remove`, {})), "/profile#passkeys");
    assert.equal(await Passkey.countDocuments({}), 0);
  });
});

describe("new listings need admin approval", () => {
  const h = client(), boss = client(), other = client(), nobody = client();
  let id, rejId;
  const make = async (title) => {
    const f = new FormData();
    Object.entries({ title, description: "A calm flat close to the lake", price: "2500", location: "Bhopal", country: "India" })
      .forEach(([k, v]) => f.append("listing[" + k + "]", v));
    assert.equal((await h.post("/listings", f)).status, 302);
    return String((await Listing.findOne({ title }))._id);
  };

  it("a host's new listing is pending: hidden from search and others, not bookable, owner sees 'Request pending'", async () => {
    await signup(h, "aphost"); await signup(other, "apother");
    const bossU = await signup(boss, "apboss"); await User.updateOne({ _id: bossU._id }, { role: "admin" });
    // A guest with no listings sees no "Host dashboard" link; an admin does
    assert.ok(!(await (await other.get("/listings")).text()).includes('href="/host"'));
    assert.ok((await (await boss.get("/listings")).text()).includes('href="/host"'));
    id = await make("Lake View Flat");
    assert.equal((await Listing.findById(id)).approval, "pending");
    assert.ok(!(await (await nobody.get("/listings?q=Lake+View")).text()).includes("Lake View Flat"), "not in search");
    assert.equal((await nobody.get(`/listings/${id}`)).status, 404);
    assert.equal((await other.get(`/listings/${id}`)).status, 404);
    const mine = await (await h.get(`/listings/${id}`)).text();
    assert.ok(mine.includes("Request pending") && !mine.includes("Approve this listing"));
    assert.ok((await (await h.get("/host")).text()).includes("Request pending"));
    assert.ok((await (await h.get("/listings")).text()).includes('href="/host"'), "a host sees the Host dashboard link");
    const q = await (await h.get(`/listings/${id}/quote?checkIn=${day(30)}&checkOut=${day(32)}&guests=1`, FETCH)).json().catch(() => ({}));
    assert.notEqual(q.ok, true, "can't be booked");
    assert.equal((await other.post(`/wishlist/${id}`, {}, FETCH)).status, 404);
  });

  it("admins get a notice, see the request with photos and rent, and only admins can decide", async () => {
    const page = await (await boss.get("/listings")).text();
    assert.ok(/1 new listing is waiting for your approval/.test(page));
    const dash = await (await boss.get("/admin")).text();
    assert.ok(dash.includes("New listings to approve") && dash.includes("Lake View Flat") && dash.includes("₹2,500"));
    const show = await (await boss.get(`/listings/${id}`)).text();
    assert.ok(show.includes("Approve this listing?") && show.includes(`/admin/listings/${id}/reject`));
    assert.equal((await h.post(`/admin/listings/${id}/approve`, {})).status, 403, "the host can't approve their own listing");
  });

  it("approve: goes live, host is emailed; a second decision is refused", async () => {
    assert.equal(loc(await boss.post(`/admin/listings/${id}/approve`, {})), "/admin#approvals");
    assert.equal((await Listing.findById(id)).approval, "approved");
    assert.equal(mailsTo("aphost@example.com", /^Approved: Lake View Flat/).length, 1);
    assert.equal((await nobody.get(`/listings/${id}`)).status, 200);
    assert.ok((await (await nobody.get("/listings?q=Lake+View")).text()).includes("Lake View Flat"));
    await boss.post(`/admin/listings/${id}/reject`, { reason: "late click" });
    assert.equal((await Listing.findById(id)).approval, "approved", "already decided");
  });

  it("reject with a reason: host sees why, editing sends it back for review", async () => {
    rejId = await make("Dark Basement Room");
    await boss.post(`/admin/listings/${rejId}/reject`, { reason: "Photos are too dark" });
    const l = await Listing.findById(rejId);
    assert.equal(l.approval, "rejected"); assert.equal(l.rejectReason, "Photos are too dark");
    assert.equal(mailsTo("aphost@example.com", /^Not approved: Dark Basement Room/).length, 1);
    assert.equal((await nobody.get(`/listings/${rejId}`)).status, 404);
    assert.ok((await (await h.get("/host")).text()).includes("Not approved: Photos are too dark"));
    const f = new FormData();
    Object.entries({ title: "Bright Basement Room", description: "Now with new bright photos", price: "1500", location: "Bhopal", country: "India" })
      .forEach(([k, v]) => f.append("listing[" + k + "]", v));
    assert.equal((await h.post(`/listings/${rejId}?_method=PUT`, f)).status, 302);
    const again = await Listing.findById(rejId);
    assert.equal(again.approval, "pending"); assert.equal(again.rejectReason, undefined);
    // An approved listing stays live when edited
    await h.post(`/listings/${id}?_method=PUT`, (() => { const g = new FormData(); Object.entries({ title: "Lake View Flat", description: "A calm flat close to the lake", price: "2400", location: "Bhopal", country: "India" }).forEach(([k, v]) => g.append("listing[" + k + "]", v)); return g; })());
    assert.equal((await Listing.findById(id)).approval, "approved");
  });

  it("an admin's own listing goes live straight away; old listings without a status stay visible", async () => {
    const f = new FormData();
    Object.entries({ title: "Team Guest House", description: "Run by the Stayora team", price: "3000", location: "Delhi", country: "India" })
      .forEach(([k, v]) => f.append("listing[" + k + "]", v));
    await boss.post("/listings", f);
    assert.equal((await Listing.findOne({ title: "Team Guest House" })).approval, "approved");
    const old = await Listing.create({ title: "Old Seed Cabin", description: "Listed before approvals", price: 900, location: "Ooty", country: "India" });
    assert.equal(old.approval, undefined);
    assert.equal((await nobody.get(`/listings/${old._id}`)).status, 200);
  });
});

describe("customer care: refunds, notifications, support workflow", () => {
  const SupportTicket = require("../Models/supportTicket.js");
  const Notification = require("../Models/notification.js");
  const payments = require("../services/payments.js");
  const refunds = require("../services/refunds.js");
  const sla = require("../services/supportSla.js");
  const { notify } = require("../services/notify.js");
  const crypto = require("crypto");
  const real = { refund: payments.refund, fetchRefund: payments.fetchRefund };
  after(() => { Object.assign(payments, real); delete process.env.RAZORPAY_WEBHOOK_SECRET; delete process.env.SUPPORT_HOURS; });
  let n = 150;
  // A paid booking far in the future (full refund if cancelled)
  const paidBooking = async () => {
    n += 7;
    const r = await guest.post(`/listings/${lid}/book`, { checkIn: day(n), checkOut: day(n + 2), guests: "1" });
    assert.match(loc(r), /\/checkout$/, "booked");
    const id = loc(r).split("/")[2];
    assert.equal(loc(await payBooking(guest, id)), `/bookings/${id}?paid=1`);
    return id;
  };
  const cancel = (id) => guest.post(`/bookings/${id}/cancel`, { reason: "Plans changed" });
  const notes = (u, re) => Notification.countDocuments({ user: u._id, title: re });
  const webhook = (event, entity) => {
    const raw = JSON.stringify({ event, payload: { refund: { entity } } });
    const sig = crypto.createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET).update(raw).digest("hex");
    return fetch(base + "/webhooks/razorpay", { method: "POST", headers: { "content-type": "application/json", "x-razorpay-signature": sig }, body: raw });
  };

  it("1. cancelling a refundable booking in test mode: simulated refund, clearly labelled, guest told once", async () => {
    const id = await paidBooking();
    const r = await cancel(id);
    assert.equal(loc(r), `/bookings/${id}`);
    const b = await Booking.findById(id);
    assert.equal(b.cancel.refundStatus, "processed"); assert.equal(b.cancel.refundTest, true); assert.match(b.cancel.refundId, /^rfnd_sbx_/);
    assert.equal(b.cancel.refundAmount, b.total);
    const page = await (await guest.get("/refunds")).text();
    assert.ok(page.includes(b.code) && page.includes("Test mode") && page.includes("No real money"), "refund page says it is simulated");
    assert.ok(!page.includes("5 to 7 working days"), "no provider timeline for a test refund");
    assert.equal(await notes(guestU, /^Test refund done$/), 1);
    assert.equal(await notes(guestU, /^Booking cancelled$/), 1);
    const mail = mailsTo("fguest@example.com", /Booking cancelled/).at(-1);
    assert.ok(mail && /Test mode/.test(mail.text) && !/5 to 7/.test(mail.text), "cancel email doesn't promise a timeline");
  });

  it("2 + 14. gateway accepts the refund (initiated); the processed webhook arriving twice changes it once", async () => {
    process.env.RAZORPAY_WEBHOOK_SECRET = "whsec_test";
    payments.refund = async () => ({ id: "rfnd_LIVE1", status: "pending", test: false });
    const id = await paidBooking();
    await cancel(id);
    let b = await Booking.findById(id);
    assert.equal(b.cancel.refundStatus, "initiated"); assert.equal(b.cancel.refundId, "rfnd_LIVE1"); assert.ok(b.cancel.refundInitiatedAt);
    assert.equal(mailsTo("fguest@example.com", /refund has been initiated/i).length, 1);
    const page = await (await guest.get("/refunds")).text();
    assert.ok(page.includes("rfnd_LIVE1") && page.includes("Refund initiated") && page.includes("Razorpay says"));
    // A bad signature is refused and changes nothing
    const bad = await fetch(base + "/webhooks/razorpay", { method: "POST", headers: { "content-type": "application/json", "x-razorpay-signature": "nope" }, body: JSON.stringify({ event: "refund.processed", payload: { refund: { entity: { id: "rfnd_LIVE1", status: "processed" } } } }) });
    assert.equal(bad.status, 400);
    assert.equal((await Booking.findById(id)).cancel.refundStatus, "initiated");
    const ent = { id: "rfnd_LIVE1", status: "processed", amount: b.total * 100, acquirer_data: { arn: "ARN123456" } };
    assert.equal((await webhook("refund.processed", ent)).status, 200);
    assert.equal((await webhook("refund.processed", ent)).status, 200);
    b = await Booking.findById(id);
    assert.equal(b.cancel.refundStatus, "processed"); assert.equal(b.cancel.refundArn, "ARN123456");
    assert.equal(mailsTo("fguest@example.com", /^Your Stayora Refund Has Been Processed/).length, 1, "one email for two webhooks");
    assert.equal(await notes(guestU, /^Refund processed$/), 1);
    // A late "created" webhook can't move it backwards
    await webhook("refund.created", { id: "rfnd_LIVE1", status: "pending" });
    assert.equal((await Booking.findById(id)).cancel.refundStatus, "processed");
  });

  it("3 + 5. a refund stuck with the bank is flagged; 'My refund hasn't arrived' asks the provider and shows the answer", async () => {
    payments.refund = async () => ({ id: "rfnd_SLOW", status: "pending", test: false });
    const id = await paidBooking();
    await cancel(id);
    await Booking.updateOne({ _id: id }, { $set: { "cancel.refundInitiatedAt": new Date(Date.now() - 12 * 86400000) } });
    payments.fetchRefund = async () => ({ id: "rfnd_SLOW", status: "pending", test: false });
    assert.equal(await refunds.sweepLate(), 1);
    assert.equal((await Booking.findById(id)).cancel.refundStatus, "attention");
    assert.equal(await notes(guestU, /checking your refund/), 1);
    assert.ok((await (await guest.get("/refunds")).text()).includes("Raise a support request"), "delay: one click to support");
    // Now the provider has processed it
    payments.fetchRefund = async () => ({ id: "rfnd_SLOW", status: "processed", arn: "ARN999", test: false });
    const r = await guest.post(`/refunds/${id}/check`, {});
    assert.equal(loc(r), `/refunds?checked=${id}#b-${id}`);
    const b = await Booking.findById(id);
    assert.equal(b.cancel.refundStatus, "processed"); assert.equal(b.cancel.refundArn, "ARN999"); assert.ok(b.cancel.refundCheckedAt);
    // Provider can't be reached: an honest message, status unchanged
    await Booking.updateOne({ _id: id }, { $set: { "cancel.refundStatus": "initiated" } });
    payments.fetchRefund = async () => { throw new Error("timeout"); };
    await guest.post(`/refunds/${id}/check`, {});
    assert.match(await (await guest.get("/refunds")).text(), /couldn(&#39;|')t reach the payment provider/);
    assert.equal((await Booking.findById(id)).cancel.refundStatus, "initiated");
  });

  it("4 + 6. a failed refund is never shown as done; the guest raises a request with everything filled in; admin retries", async () => {
    payments.refund = async () => { throw new Error("Razorpay 502"); };
    const id = await paidBooking();
    const r = await cancel(id);
    let b = await Booking.findById(id);
    assert.equal(b.cancel.refundStatus, "failed"); assert.match(b.cancel.refundError, /502/);
    assert.equal(mailsTo("fguest@example.com", /refund needs our help/).length >= 1, true);
    const flash = await (await guest.get(loc(r))).text();
    assert.ok(/could not be sent yet/.test(flash) && !/has been processed/.test(flash));
    const c = await guest.post(`/refunds/${id}/complain`, {});
    const t = await SupportTicket.findOne({ booking: id, category: "refund" });
    assert.equal(loc(c), `/support/${t._id}`);
    assert.equal(t.priority, "urgent", "failed refund = urgent");
    assert.match(t.messages[0].body, new RegExp(`${b.code}[\\s\\S]*Refund failed`));
    assert.ok(mailsTo("fguest@example.com", /Update regarding your Stayora refund/).length >= 1, "refund delay email");
    // Admin retries; the gateway accepts it this time
    payments.refund = async () => ({ id: "rfnd_RETRY", status: "pending", test: false });
    await admin.post(`/admin/support/${t._id}/refund`, { action: "retry" });
    b = await Booking.findById(id);
    assert.equal(b.cancel.refundStatus, "initiated"); assert.equal(b.cancel.refundId, "rfnd_RETRY");
    assert.equal((await guest.post(`/admin/support/${t._id}/refund`, { action: "retry" })).status, 403);
  });

  it("6-10. ticket: admin reply reaches the user, status/notes/assign, resolve needs a resolution, user reopens", async () => {
    const r = await guest2.post("/support", { category: "technical", subject: "Map page is blank", body: "The map does not load on my phone." });
    const t = await SupportTicket.findOne({ user: guest2U._id, category: "technical" });
    assert.equal(loc(r), `/support/${t._id}`);
    assert.equal(t.priority, "low");
    assert.equal(mailsTo("fguest2@example.com", /We received your support request/).length, 1);
    assert.equal(await Notification.countDocuments({ user: guest2U._id, key: `support:${t._id}:created` }), 1);
    // Admin replies -> bell + email, live view has it, first response time saved
    await admin.post(`/admin/support/${t._id}/reply`, { body: "Thanks, please send a screenshot.", status: "waiting_user" });
    let x = await SupportTicket.findById(t._id);
    assert.equal(x.status, "waiting_user"); assert.ok(x.firstResponseAt);
    assert.equal(await notes(guest2U, /^Stayora support replied$/), 1);
    const live = await (await guest2.get(`/support/${t._id}/live`)).json();
    assert.equal(live.ok, true); assert.equal(live.label, "Waiting for your reply"); assert.equal(live.messages.at(-1).body, "Thanks, please send a screenshot.");
    // Status, priority, assign, internal note: the user never sees the note
    await admin.post(`/admin/support/${t._id}/update`, { status: "waiting_provider", priority: "high", assign: "me" });
    await admin.post(`/admin/support/${t._id}/note`, { body: "SECRET-NOTE checked server logs" });
    x = await SupportTicket.findById(t._id).select("+notes");
    assert.equal(x.status, "waiting_provider"); assert.equal(x.priority, "high"); assert.equal(String(x.assignedTo), String(adminU._id));
    assert.ok(x.notes.some(nn => /SECRET-NOTE/.test(nn.body)));
    const userPage = await (await guest2.get(`/support/${t._id}`)).text();
    const liveText = JSON.stringify(await (await guest2.get(`/support/${t._id}/live`)).json());
    assert.ok(!userPage.includes("SECRET-NOTE") && !liveText.includes("SECRET-NOTE"), "internal note hidden from the user");
    assert.ok((await (await admin.get(`/admin/support/${t._id}`)).text()).includes("SECRET-NOTE"));
    // A user can't use admin routes to change their own ticket
    assert.equal((await guest2.post(`/admin/support/${t._id}/update`, { priority: "urgent" })).status, 403);
    // Resolve: a bare click is refused; a written resolution works and the user is told
    await admin.post(`/admin/support/${t._id}/resolve`, { resolution: "ok" });
    assert.equal((await SupportTicket.findById(t._id)).status, "waiting_provider");
    await admin.post(`/admin/support/${t._id}/resolve`, { resolution: "Fixed the map script for older phones; please refresh." });
    x = await SupportTicket.findById(t._id);
    assert.equal(x.status, "resolved"); assert.match(x.resolution, /map script/);
    assert.equal(mailsTo("fguest2@example.com", /support request is solved/).length, 1);
    assert.ok((await (await guest2.get(`/support/${t._id}`)).text()).includes("Not solved, reopen"));
    // Reopen
    await guest2.post(`/support/${t._id}/reopen`, { body: "Still blank on my phone." });
    x = await SupportTicket.findById(t._id);
    assert.equal(x.status, "open"); assert.equal(x.reopenCount, 1); assert.equal(x.messages.at(-1).body, "Still blank on my phone.");
    assert.equal(mailsTo("fguest2@example.com", /open again/).length, 1);
    assert.match(loc(await guest2.post(`/support/${t._id}/reopen`, {})), new RegExp(`/support/${t._id}`), "already open: nothing happens");
    assert.equal((await SupportTicket.findById(t._id)).reopenCount, 1);
  });

  it("11. money deducted but booking not confirmed is urgent; overdue requests are escalated once", async () => {
    const pend = await guest2.post(`/listings/${lid}/book`, { checkIn: day(330), checkOut: day(332), guests: "1" });
    const bid = loc(pend).split("/")[2];
    await guest2.post("/support", { category: "payment_deducted", booking: bid, subject: "Money taken, no booking", body: "₹4,000 was taken from my bank but the booking says not paid." });
    const t = await SupportTicket.findOne({ user: guest2U._id, category: "payment_deducted" });
    assert.equal(t.priority, "urgent"); assert.equal(t.urgent, true); assert.ok(t.bookingCode);
    const ctx = await (await guest2.get(`/support/new?booking=${bid}`)).text();
    assert.ok(ctx.includes("About this booking") && ctx.includes("Not paid") && ctx.includes("Money deducted, booking not confirmed"), "booking details shown, not asked");
    // Waiting longer than the urgent target (2 h by default)
    await SupportTicket.updateOne({ _id: t._id }, { $set: { lastMessageAt: new Date(Date.now() - 3 * 3600000) } });
    assert.ok((await (await admin.get("/admin/support?status=overdue")).text()).includes("Money taken, no booking"));
    let e = await SupportTicket.findById(t._id);
    assert.equal(e.status, "escalated", "the admin page runs the sweep");
    assert.equal(await sla.sweep(), 0, "not escalated twice");
    assert.equal(await notes(guest2U, /^Support request escalated$/), 1);
    // Admin changes the targets
    await admin.post("/admin/support/targets", { urgent: "1", high: "4", normal: "12", low: "24" });
    assert.equal((await sla.targets()).urgent, 1);
    const page = await (await admin.get("/admin/support")).text();
    assert.ok(page.includes("Refund complaints") && page.includes("First response") && page.includes("Overdue"));
  });

  it("12. nobody can open another user's ticket, refund or notification", async () => {
    const t = await SupportTicket.findOne({ user: guest2U._id, category: "technical" });
    const b = await Booking.findOne({ guest: guestU._id, "cancel.refundId": "rfnd_RETRY" });
    assert.equal((await guest.get(`/support/${t._id}`)).status, 404);
    assert.equal((await guest.get(`/support/${t._id}/live`)).status, 404);
    assert.equal((await guest.post(`/support/${t._id}/reopen`, {})).status, 404);
    assert.equal((await guest2.post(`/refunds/${b._id}/check`, {})).status, 404);
    assert.equal((await guest2.post(`/refunds/${b._id}/complain`, {})).status, 404);
    const theirs = await Notification.findOne({ user: guestU._id });
    assert.equal((await guest2.post(`/notifications/${theirs._id}/open`, {})).status, 404);
    assert.ok(!(await (await guest2.get("/refunds")).text()).includes(b.code));
    assert.match(loc(await anon.get("/refunds")), /^\/login/);
  });

  it("13. the same event never makes two notifications or two emails", async () => {
    assert.equal(await notify(guestU._id, "test:same-event", { title: "Hello" }), true);
    assert.equal(await notify(guestU._id, "test:same-event", { title: "Hello" }), false);
    assert.equal(await Notification.countDocuments({ user: guestU._id, key: "test:same-event" }), 1);
    const id = await (async () => { const r = await guest.post(`/listings/${lid}/book`, { checkIn: day(340), checkOut: day(342), guests: "1" }); return loc(r).split("/")[2]; })();
    const b = await Booking.findById(id);
    const before = mailsTo("fguest@example.com", /Payment Unsuccessful/).length;
    await svc.notifyPaymentFailed(b, "Card declined"); await svc.notifyPaymentFailed(b, "Card declined");
    assert.equal(mailsTo("fguest@example.com", /Payment Unsuccessful/).length - before, 1);
    // Bell page + mark all read
    assert.ok((await (await guest.get("/notifications")).text()).includes("Payment not completed"));
    await guest.post("/notifications/read-all", {});
    assert.equal(await Notification.countDocuments({ user: guestU._id, readAt: null }), 0);
    // Failed card payment message is specific and honest
    const pay = await guest.post(`/bookings/${id}/pay/sandbox`, { method: "card", number: "4000 0000 0000 0002", expiry: "12/34", cvv: "123", name: "Test" });
    const txt = await pay.text();
    assert.equal(pay.status, 402);
    assert.ok(/no booking has been confirmed/.test(txt) && /no real money was charged/.test(txt));
  });

  it("15. when support is offline the chat says so, and messages still go through", async () => {
    const h = Number(new Date(Date.now() + 5.5 * 3600000).getUTCHours());
    process.env.SUPPORT_HOURS = h < 23 ? `${h + 1}-24` : "0-23";
    const t = await SupportTicket.findOne({ user: guest2U._id, category: "technical" });
    const page = await (await guest2.get(`/support/${t._id}`)).text();
    assert.ok(page.includes("Our support team is currently unavailable. Leave us a message and we will get back to you."));
    assert.equal((await (await guest2.get(`/support/${t._id}/live`)).json()).online, false);
    await guest2.post(`/support/${t._id}/reply`, { body: "Leaving a message while you are away." });
    assert.equal((await SupportTicket.findById(t._id)).messages.at(-1).body, "Leaving a message while you are away.");
    delete process.env.SUPPORT_HOURS;
    for (const p of ["/refunds", "/notifications", "/support", "/help"]) assert.equal((await guest.get(p)).status, 200, p);
  });
});

describe("razorpay test mode: orders, verification, webhooks, duplicates, payment pages", () => {
  const payments = require("../services/payments.js");
  const Payment = require("../Models/payment.js");
  const WebhookEvent = require("../Models/paymentWebhookEvent.js");
  const Notification = require("../Models/notification.js");
  const crypto = require("crypto");
  const { execFileSync } = require("child_process");
  const keys = ["MODE", "TEST", "createOrder", "fetchPayment", "verifyCheckoutSignature", "refund", "describeRefund"];
  const real = Object.fromEntries(keys.map(k => [k, payments[k]]));
  const gateway = {};          // paymentId -> what "Razorpay" says about it
  const refundCalls = [];
  let orders = 0, n = 250, bid, orderId, code;
  before(async () => {
    process.env.RAZORPAY_WEBHOOK_SECRET = "whsec_test";
    Object.assign(payments, {
      MODE: "razorpay", TEST: true,
      createOrder: async ({ amountRupees }) => ({ id: "order_T" + (++orders), amountPaise: Math.round(amountRupees * 100), provider: "razorpay" }),
      fetchPayment: async (id) => gateway[id] || {},
      verifyCheckoutSignature: ({ signature }) => signature === "good",
      refund: async ({ paymentId, amountRupees }) => { refundCalls.push(paymentId); return { id: "rfnd_T" + refundCalls.length, status: "processed", test: true, amountPaise: amountRupees * 100 }; }
    });
  });
  after(() => { Object.assign(payments, real); delete process.env.RAZORPAY_WEBHOOK_SECRET; });

  // Straight through the booking service: the whole suite shares one IP, and the reserve form allows 12 per 10 minutes
  const book = async () => {
    n += 4;
    const stay = pricing.validateStay(day(n), day(n + 2));
    const b = await svc.createBooking({ listing: await Listing.findById(lid), user: await User.findById(guestU._id), stay, guests: 1 });
    return String(b._id);
  };
  const postJson = (c, path, obj) => fetch(base + path, { method: "POST", redirect: "manual", body: JSON.stringify(obj),
    headers: { "content-type": "application/json", accept: "application/json", cookie: Object.entries(c.jar).map(([k, v]) => k + "=" + v).join("; ") } });
  const hook = (event, payload, eventId, secret = "whsec_test") => {
    const raw = JSON.stringify({ event, payload });
    const h = { "content-type": "application/json", "x-razorpay-signature": crypto.createHmac("sha256", secret).update(raw).digest("hex") };
    if (eventId) h["x-razorpay-event-id"] = eventId;
    return fetch(base + "/webhooks/razorpay", { method: "POST", headers: h, body: raw });
  };
  const captured = (id, order, total, extra = {}) => ({ id, order_id: order, amount: total * 100, status: "captured", method: "upi", ...extra });

  it("1. checkout makes one Razorpay test order (amount from the server) and says it is test mode", async () => {
    bid = await book();
    const b = await Booking.findById(bid); code = b.code;
    const res1 = await guest.get(`/bookings/${bid}/checkout`);
    assert.equal(res1.headers.get("cross-origin-opener-policy"), "same-origin-allow-popups", "bank popups can open");
    const page = await res1.text();
    await guest.get(`/bookings/${bid}/checkout`);   // a reload reuses the order
    const rows = await Payment.find({ booking: bid });
    assert.equal(rows.length, 1); assert.equal(rows[0].amount, b.total); assert.equal(rows[0].test, true); assert.equal(rows[0].status, "created");
    orderId = rows[0].providerOrderId;
    assert.ok(page.includes(orderId) && page.includes("Razorpay test mode") && page.includes("test bank page") && !page.includes("success@razorpay"));
    assert.ok(page.includes("Netbanking") && page.includes("UPI"), "payment methods listed");
  });

  it("2. a wrong checkout signature is refused and confirms nothing", async () => {
    const r = await postJson(guest, `/bookings/${bid}/pay/razorpay`, { razorpay_order_id: orderId, razorpay_payment_id: "pay_FAKE", razorpay_signature: "bad" });
    assert.equal(r.status, 400);
    // Someone else's order id is refused too, even with a good signature
    const r2 = await postJson(guest, `/bookings/${bid}/pay/razorpay`, { razorpay_order_id: "order_OTHER", razorpay_payment_id: "pay_FAKE", razorpay_signature: "good" });
    assert.equal(r2.status, 400);
    assert.equal((await Booking.findById(bid)).status, "pending_payment");
  });

  it("3. authorized but not captured: the booking waits; the captured webhook confirms it once, a repeated event does nothing", async () => {
    const total = (await Booking.findById(bid)).total;
    gateway.pay_A = { status: "authorized", orderId, amountPaise: total * 100, method: "upi", brand: "upi" };
    const j = await (await postJson(guest, `/bookings/${bid}/pay/razorpay`, { razorpay_order_id: orderId, razorpay_payment_id: "pay_A", razorpay_signature: "good" })).json();
    assert.equal(j.ok, true); assert.equal(j.pending, true);
    assert.equal((await Booking.findById(bid)).status, "pending_payment", "not confirmed before capture");
    assert.equal((await Payment.findOne({ providerOrderId: orderId })).status, "authorized");
    assert.equal(loc(await guest.get(`/bookings/${bid}/checkout`)), `/bookings/${bid}`, "no second payment while one is approved");
    const ent = captured("pay_A", orderId, total);
    assert.equal((await hook("payment.captured", { payment: { entity: ent } }, "evt_cap_A")).status, 200);
    const again = await hook("payment.captured", { payment: { entity: ent } }, "evt_cap_A");
    assert.equal((await again.json()).duplicate, true);
    const b = await Booking.findById(bid);
    assert.equal(b.status, "confirmed"); assert.equal(b.paymentStatus, "paid");
    const pay = await Payment.findById(b.payment);
    assert.equal(pay.providerPaymentId, "pay_A"); assert.equal(pay.status, "paid"); assert.ok(pay.capturedAt);
    // (the test outbox keeps the last 20 emails, so look for this payment's email)
    const confirmMails = () => mailsTo("fguest@example.com", /^Your Stayora Booking is Confirmed!$/).filter(m => m.text.includes("pay_A"));
    for (let i = 0; i < 40 && !confirmMails().length; i++) await new Promise(r => setTimeout(r, 50));   // sent in the background (PDF first)
    const mails = confirmMails();
    assert.equal(mails.length, 1, "one confirmation email");
    assert.ok(mails[0].text.includes("pay_A") && mails[0].text.includes(code) && /Test mode/.test(mails[0].text));
    const ev = await WebhookEvent.findOne({ eventId: "evt_cap_A" });
    assert.equal(ev.status, "processed"); assert.equal(ev.attempts, 2);
    // The browser arriving late changes nothing
    gateway.pay_A = { ...gateway.pay_A, status: "captured" };
    const late = await (await postJson(guest, `/bookings/${bid}/pay/razorpay`, { razorpay_order_id: orderId, razorpay_payment_id: "pay_A", razorpay_signature: "good" })).json();
    assert.equal(late.ok, true);
    assert.equal(await Payment.countDocuments({ booking: bid, status: "paid" }), 1);
  });

  it("4. a second payment captured for the same order is refunded automatically, only once", async () => {
    const total = (await Booking.findById(bid)).total;
    const ent = captured("pay_B", orderId, total, { method: "card", card: { network: "Visa", last4: "1111" } });
    assert.equal((await hook("payment.captured", { payment: { entity: ent } }, "evt_cap_B")).status, 200);
    assert.equal((await hook("order.paid", { payment: { entity: ent } }, "evt_order_B")).status, 200);
    assert.deepEqual(refundCalls.filter(x => x === "pay_B"), ["pay_B"], "refunded once");
    const dup = await Payment.findOne({ providerPaymentId: "pay_B" });
    assert.equal(dup.status, "refunded"); assert.ok(dup.duplicateOf); assert.equal(dup.refunds.length, 1); assert.equal(dup.brand, "visa"); assert.equal(dup.last4, "1111");
    const b = await Booking.findById(bid);
    assert.equal(b.status, "confirmed"); assert.equal(String(b.payment), String((await Payment.findOne({ providerPaymentId: "pay_A" }))._id));
    assert.equal(await Notification.countDocuments({ user: guestU._id, title: "Extra payment refunded" }), 1);
  });

  it("5. a failed payment: marked failed with the bank's reason, one apology email with a retry link, retry reuses the order", async () => {
    const id = await book();
    await guest.get(`/bookings/${id}/checkout`);
    const ord = (await Payment.findOne({ booking: id })).providerOrderId;
    const ent = { id: "pay_F", order_id: ord, status: "failed", method: "card", error_code: "BAD_REQUEST_ERROR", error_description: "Payment was declined by the bank" };
    assert.equal((await hook("payment.failed", { payment: { entity: ent } }, "evt_fail_1")).status, 200);
    assert.equal((await hook("payment.failed", { payment: { entity: { ...ent, id: "pay_F2" } } }, "evt_fail_2")).status, 200);
    const pay = await Payment.findOne({ booking: id });
    assert.equal(pay.status, "failed"); assert.equal(pay.errorCode, "BAD_REQUEST_ERROR"); assert.equal(pay.failureReason, "Payment was declined by the bank");
    const mails = mailsTo("fguest@example.com", /^Payment Unsuccessful – Stayora$/).filter(m => m.text.includes(`/bookings/${id}/checkout`));
    assert.equal(mails.length, 1, "one email (with a retry link) for two failed attempts");
    assert.ok(/sorry/i.test(mails[0].text) && mails[0].text.includes("declined by the bank"));
    assert.equal((await Booking.findById(id)).status, "pending_payment");
    const page = await (await guest.get("/payments")).text();
    assert.ok(page.includes("Retry payment") && page.includes("declined by the bank"));
    await guest.get(`/bookings/${id}/checkout`);
    assert.equal(await Payment.countDocuments({ booking: id }), 1, "the same order is used for the retry");
    // Cancelling the booking closes the unpaid order
    await guest.post(`/bookings/${id}/cancel`, { reason: "Changed plans" });
    assert.equal((await Payment.findOne({ booking: id })).status, "cancelled");
  });

  it("6. webhooks: a wrong signature is refused and not stored; one that failed is processed when Razorpay sends it again", async () => {
    const bad = await hook("payment.captured", { payment: { entity: captured("pay_X", orderId, 1) } }, "evt_bad", "wrong-secret");
    assert.equal(bad.status, 400);
    assert.equal(await WebhookEvent.countDocuments({ eventId: "evt_bad" }), 0);
    payments.describeRefund = () => { throw new Error("database busy"); };
    const r1 = await hook("refund.processed", { refund: { entity: { id: "rfnd_T1", status: "processed" } } }, "evt_rf");
    assert.equal(r1.status, 500);
    assert.equal((await WebhookEvent.findOne({ eventId: "evt_rf" })).status, "failed");
    payments.describeRefund = real.describeRefund;
    assert.equal((await hook("refund.processed", { refund: { entity: { id: "rfnd_T1", status: "processed" } } }, "evt_rf")).status, 200);
    assert.equal((await WebhookEvent.findOne({ eventId: "evt_rf" })).status, "processed");
  });

  it("7. payment history shows only your own payments, with receipt and test label", async () => {
    const mine = await (await guest.get("/payments")).text();
    assert.ok(mine.includes(code) && mine.includes("pay_A") && mine.includes("Download receipt") && mine.includes("Test mode") && mine.includes("Captured"));
    assert.ok(mine.includes("pay_B") && mine.includes("extra payment"), "the refunded duplicate is explained");
    const other = await (await guest2.get("/payments")).text();
    assert.ok(!other.includes("pay_A") && !other.includes(code));
    assert.equal((await guest2.get(`/bookings/${bid}/checkout`)).status, 404);
    assert.equal((await postJson(guest2, `/bookings/${bid}/pay/razorpay`, { razorpay_order_id: orderId, razorpay_payment_id: "pay_A", razorpay_signature: "good" })).status, 404);
    assert.notEqual((await anon.get("/payments")).status, 200);
  });

  it("8. admin payments: search, filters, and refunding by cancelling the booking (reason required, only once)", async () => {
    assert.notEqual((await guest.get("/admin/payments")).status, 200, "guests can't open it");
    for (const q of [code, "pay_A", orderId, "fguest"]) {
      const page = await (await admin.get("/admin/payments?q=" + encodeURIComponent(q))).text();
      assert.ok(page.includes("pay_A"), "search " + q);
    }
    assert.ok((await (await admin.get("/admin/payments?status=duplicate")).text()).includes("pay_B"));
    const failedPage = await (await admin.get("/admin/payments?status=failed")).text();
    assert.ok(!failedPage.includes("pay_A"));
    const pay = await Payment.findOne({ providerPaymentId: "pay_A" });
    await admin.post(`/admin/payments/${pay._id}/refund`, { reason: "" });
    assert.equal((await Booking.findById(bid)).status, "confirmed", "no reason, no refund");
    const r = await admin.post(`/admin/payments/${pay._id}/refund`, { reason: "Guest asked our team to cancel" });
    assert.match(loc(r), /^\/admin\/payments/);
    const b = await Booking.findById(bid);
    assert.equal(b.status, "cancelled"); assert.equal(b.cancel.byRole, "admin"); assert.equal(b.cancel.refundAmount, b.total);
    assert.equal(b.cancel.refundStatus, "processed"); assert.match(b.cancel.refundId, /^rfnd_T/);
    const calls = refundCalls.filter(x => x === "pay_A").length;
    await admin.post(`/admin/payments/${pay._id}/refund`, { reason: "Trying to refund it twice" });
    assert.equal(refundCalls.filter(x => x === "pay_A").length, calls, "a second refund is refused");
    assert.equal(calls, 1);
  });

  it("9. live Razorpay keys are refused (test mode only); test keys are used and marked as test", () => {
    const run = (id) => JSON.parse(execFileSync(process.execPath, ["-e", "const p=require('./services/payments.js');console.log(JSON.stringify({m:p.MODE,t:p.TEST,l:p.LIVE_KEY_REFUSED}))"],
      { env: { ...process.env, RAZORPAY_KEY_ID: id, RAZORPAY_KEY_SECRET: "x" }, stdio: ["ignore", "pipe", "ignore"] }).toString());
    assert.deepEqual(run("rzp_live_abc"), { m: "sandbox", t: true, l: true });
    assert.deepEqual(run("rzp_test_abc"), { m: "razorpay", t: true, l: false });
  });
});

describe("real (live) payments switch and demo listings", () => {
  const payments = require("../services/payments.js");
  const { markDemoListings } = require("../init/galleries.js");
  const { execFileSync } = require("child_process");
  const realLive = payments.LIVE;
  after(() => { payments.LIVE = realLive; });
  let demoL, realL;

  it("1. live keys work only together with RAZORPAY_LIVE=on; test keys never take real money", () => {
    const run = (id, live) => JSON.parse(execFileSync(process.execPath, ["-e", "const p=require('./services/payments.js');console.log(JSON.stringify({m:p.MODE,live:p.LIVE,t:p.TEST,r:p.LIVE_KEY_REFUSED}))"],
      { env: { ...process.env, RAZORPAY_KEY_ID: id, RAZORPAY_KEY_SECRET: "x", RAZORPAY_LIVE: live }, stdio: ["ignore", "pipe", "ignore"] }).toString().trim().split("\n").at(-1));
    assert.deepEqual(run("rzp_live_abc", ""), { m: "sandbox", live: false, t: true, r: true });
    assert.deepEqual(run("rzp_live_abc", "on"), { m: "razorpay", live: true, t: false, r: false });
    assert.deepEqual(run("rzp_test_abc", "on"), { m: "razorpay", live: false, t: true, r: false });
  });

  it("2. sample listings (Unsplash photos) are marked demo on start-up; uploaded ones and an admin's choice are kept", async () => {
    const base = { description: "A place for this test", price: 2000, location: "Pune", country: "India", owner: hostU._id, approval: "approved", guests: 4 };
    demoL = await Listing.create({ ...base, title: "Sample Hill Cabin", image: { url: "https://images.unsplash.com/photo-123?w=800" } });
    realL = await Listing.create({ ...base, title: "Real Garden Room", image: { url: "https://res.cloudinary.com/demo/image/upload/v1/room.jpg" } });
    const chosen = await Listing.create({ ...base, title: "Admin Said Real", image: { url: "https://images.unsplash.com/photo-456" }, demo: false });
    await markDemoListings(Listing);
    assert.equal((await Listing.findById(demoL._id)).demo, true);
    assert.notEqual((await Listing.findById(realL._id)).demo, true);
    assert.equal((await Listing.findById(chosen._id)).demo, false, "admin's choice kept");
  });

  it("3. with real payments on, a demo listing books with the test checkout only; real listings need Razorpay; an admin can change it", async () => {
    const Payment = require("../Models/payment.js");
    const realMode = payments.MODE;
    const stay = (n) => pricing.validateStay(day(n), day(n + 2));
    const g = await User.findById(guestU._id);
    try {
      payments.LIVE = true;
      payments.MODE = "razorpay";
      // Demo listing: still bookable, no note on the listing page, and the checkout is the test one (no Razorpay order, no real money)
      const page = await (await guest.get(`/listings/${demoL._id}`)).text();
      assert.ok(!page.includes("Demo listing."), "no demo note on the listing page");
      assert.ok(page.includes('id="bwForm"'), "the Reserve form is there");
      const d = await svc.createBooking({ listing: await Listing.findById(demoL._id), user: g, stay: stay(345), guests: 1 });
      assert.equal(d.demo, true);
      const ck = await guest.get(`/bookings/${d._id}/checkout`);
      assert.equal(ck.status, 200);
      const html = await ck.text();
      assert.ok(html.includes("/pay/sandbox") && html.includes("4111 1111 1111 1111"), "test checkout with the test card hint");
      assert.ok(!html.includes("checkout.razorpay.com"), "Razorpay is never opened for a demo booking");
      assert.equal(await Payment.countDocuments({ booking: d._id, provider: "razorpay" }), 0, "no Razorpay order made");
      const paid = await payBooking(guest, d._id);
      assert.equal(paid.status, 302);
      assert.equal((await Booking.findById(d._id)).status, "confirmed");
      const pay = await Payment.findOne({ booking: d._id });
      assert.equal(pay.provider, "sandbox");
      assert.equal(pay.test, true, "marked as a test payment");
      // Real listing: the test checkout is refused, so it can only be paid with real money through Razorpay
      const r = await svc.createBooking({ listing: await Listing.findById(realL._id), user: g, stay: stay(350), guests: 1 });
      assert.notEqual(r.demo, true);
      assert.equal((await payBooking(guest, r._id)).status, 404);
      assert.equal((await Booking.findById(r._id)).status, "pending_payment", "not confirmed without a real payment");
      // A real listing later marked as a demo: its open booking is moved to the test checkout too
      await Listing.updateOne({ _id: realL._id }, { demo: true });
      assert.equal((await payBooking(guest, r._id)).status, 302);
      assert.equal((await Payment.findOne({ booking: r._id })).test, true);
      await Listing.updateOne({ _id: realL._id }, { $unset: { demo: 1 } });
    } finally {
      payments.MODE = realMode;
      payments.LIVE = false;
    }
    // Admin marks a demo real; guests can't change it
    assert.notEqual((await guest.post(`/admin/listings/${demoL._id}/demo`, { demo: "no" })).status, 302);
    assert.equal((await Listing.findById(demoL._id)).demo, true);
    assert.equal(loc(await admin.post(`/admin/listings/${demoL._id}/demo`, { demo: "no" })), `/listings/${demoL._id}#demo`);
    assert.equal((await Listing.findById(demoL._id)).demo, false);
    assert.ok((await (await admin.get(`/listings/${demoL._id}`)).text()).includes("Mark as a demo listing"));
    assert.ok((await (await admin.get(`/listings/${realL._id}`)).text()).includes("Real property"));
    const now = await svc.createBooking({ listing: await Listing.findById(demoL._id), user: g, stay: stay(355), guests: 1 });
    assert.notEqual(now.demo, true, "a real property's booking is a real one");
    payments.LIVE = true;
    try { assert.ok((await (await admin.get("/admin/payments")).text()).includes("LIVE: real money"), "admin sees that real money is on"); }
    finally { payments.LIVE = false; }
  });

  it("4. a host's new listing puts a bell notification in front of every admin", async () => {
    const Notification = require("../Models/notification.js");
    const before = await Notification.countDocuments({ user: adminU._id, kind: "listing" });
    const r = await host.post("/listings", { "listing[title]": "Bell Test Cottage", "listing[description]": "Waiting for review", "listing[price]": "1500",
      "listing[location]": "Shimla", "listing[country]": "India" });
    assert.equal(r.status, 302);
    const l = await Listing.findOne({ title: "Bell Test Cottage" });
    assert.ok(l, "listing saved");
    assert.equal(l.approval, "pending");
    const n = await Notification.find({ user: adminU._id, kind: "listing" }).sort({ createdAt: -1 }).lean();
    assert.equal(n.length, before + 1);
    assert.equal(n[0].title, "New listing to review");
    assert.equal(n[0].link, "/admin#approvals");
    assert.ok(n[0].body.includes("Bell Test Cottage"));
    assert.equal(await Notification.countDocuments({ user: hostU._id, kind: "listing", title: "New listing to review" }), 0, "the host doesn't get it");
    await Listing.deleteOne({ _id: l._id });
  });
});

describe("security hardening before real payments", () => {
  const payments = require("../services/payments.js");
  const security = require("../services/security.js");
  const Payment = require("../Models/payment.js");
  const crypto = require("crypto");
  const { execFileSync } = require("child_process");
  const { MongoRateLimitStore, COLLECTION } = require("../utils/rateLimitStore.js");
  const realUnavailable = payments.UNAVAILABLE;
  before(() => { process.env.RAZORPAY_WEBHOOK_SECRET = "whsec_sec"; });
  after(() => { payments.UNAVAILABLE = realUnavailable; delete process.env.RAZORPAY_WEBHOOK_SECRET; });
  const node = (code, env) => JSON.parse(execFileSync(process.execPath, ["-e", code],
    { env: { ...process.env, RAZORPAY_KEY_SECRET: "x", ...env }, stdio: ["ignore", "pipe", "ignore"] }).toString().trim().split("\n").at(-1));
  const stay = (n) => pricing.validateStay(day(n), day(n + 2));

  it("1. RAZORPAY_LIVE=on without live keys switches bookings and payments off (no silent test checkout)", () => {
    const probe = "const p=require('./services/payments.js');console.log(JSON.stringify({m:p.MODE,live:p.LIVE,u:p.UNAVAILABLE}))";
    assert.deepEqual(node(probe, { RAZORPAY_KEY_ID: "rzp_test_abc", RAZORPAY_LIVE: "on" }), { m: "razorpay", live: false, u: true });
    assert.deepEqual(node(probe, { RAZORPAY_KEY_ID: "", RAZORPAY_LIVE: "on" }), { m: "sandbox", live: false, u: true });
    assert.deepEqual(node(probe, { RAZORPAY_KEY_ID: "rzp_live_abc", RAZORPAY_LIVE: "on" }), { m: "razorpay", live: true, u: false });
    assert.deepEqual(node(probe, { RAZORPAY_KEY_ID: "rzp_test_abc", RAZORPAY_LIVE: "" }), { m: "razorpay", live: false, u: false });
  });

  it("2. while payments are off: no new bookings, no checkout, no sandbox payment, and a captured webhook confirms nothing", async () => {
    const g = await User.findById(guestU._id);
    payments.UNAVAILABLE = false;
    const b = await svc.createBooking({ listing: await Listing.findById(lid), user: g, stay: stay(300), guests: 1 });
    await Payment.create({ booking: b._id, user: g._id, provider: "razorpay", providerOrderId: "order_SEC1", amount: b.total, status: "created", test: true });
    payments.UNAVAILABLE = true;
    try {
      await assert.rejects(svc.createBooking({ listing: await Listing.findById(lid), user: g, stay: stay(305), guests: 1 }), /paused/);
      assert.equal(loc(await guest.get(`/bookings/${b._id}/checkout`)), `/bookings/${b._id}`);
      assert.equal((await guest.post(`/bookings/${b._id}/pay/sandbox`, { method: "card", number: "4111111111111111", expiry: "12/40", cvv: "123", name: "Test" })).status, 404);
      const raw = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: "pay_SEC1", order_id: "order_SEC1", amount: b.total * 100, currency: "INR", status: "captured", method: "upi" } } } });
      const r = await fetch(base + "/webhooks/razorpay", { method: "POST", body: raw, headers: { "content-type": "application/json", "x-razorpay-event-id": "evt_sec1",
        "x-razorpay-signature": crypto.createHmac("sha256", "whsec_sec").update(raw).digest("hex") } });
      assert.equal(r.status, 200);
      assert.equal((await Booking.findById(b._id)).status, "pending_payment", "not confirmed");
      assert.ok((await (await admin.get("/admin/payments")).text()).includes("bookings and payments are switched off"), "admin is told why");
    } finally { payments.UNAVAILABLE = false; }
  });

  it("3. after going live, an old test-mode payment is refunded as a test (no call to the live API)", () => {
    const out = node("require('./services/payments.js').refund({provider:'razorpay',paymentId:'pay_old',amountRupees:500,testPayment:true}).then(r=>console.log(JSON.stringify(r)))",
      { RAZORPAY_KEY_ID: "rzp_live_abc", RAZORPAY_LIVE: "on" });
    assert.equal(out.test, true); assert.match(out.id, /^rfnd_sbx_/); assert.equal(out.amountPaise, 50000);
  });

  it("4. a payment in another currency or for another amount or order never confirms a booking", () => {
    const d = { status: "captured", orderId: "order_X", amountPaise: 100000 };
    assert.equal(payments.isCapturedFor({ ...d, currency: "INR" }, { orderId: "order_X", amountRupees: 1000 }), true);
    assert.equal(payments.isCapturedFor({ ...d, currency: "USD" }, { orderId: "order_X", amountRupees: 1000 }), false);
    assert.equal(payments.isCapturedFor({ ...d, amountPaise: 100 }, { orderId: "order_X", amountRupees: 1000 }), false);
    assert.equal(payments.isCapturedFor({ ...d, orderId: "order_Y" }, { orderId: "order_X", amountRupees: 1000 }), false);
    assert.equal(payments.isCapturedFor({ ...d, status: "authorized" }, { orderId: "order_X", amountRupees: 1000 }), false);
    assert.equal(payments.describePayment({ amount: 100, currency: "inr", status: "captured", order_id: "o" }).currency, "INR");
  });

  it("5. form fields that are MongoDB operators ($ne, $gt) are dropped: no login with them", async () => {
    const c = client();
    const r = await c.post("/login", { "username[$ne]": "x", "password[$ne]": "x" });
    assert.notEqual(r.status, 500);
    assert.ok(!loc(r) || !/listings/.test(loc(r)), "not logged in");
    assert.equal((await c.get("/trips")).status, 302, "still logged out");
  });

  it("6. an admin refund needs a login from the last 30 minutes", async () => {
    const g = await User.findById(guestU._id);
    const b = await svc.createBooking({ listing: await Listing.findById(lid), user: g, stay: stay(310), guests: 1 });
    const pay = await svc.recordPayment({ booking: b, user: g, provider: "sandbox", orderId: "order_sbx_SEC6", paymentId: "pay_sbx_SEC6", method: "card", status: "paid" });
    await svc.confirmPaid(b._id, pay);
    const realRecent = security.recentAuth;
    security.recentAuth = () => false;   // as if the admin logged in hours ago
    try {
      const stale = client(); Object.assign(stale.jar, admin.jar);
      const r = await stale.post(`/admin/payments/${pay._id}/refund`, { reason: "Old session trying to refund" });
      assert.equal(loc(r), "/login");
      assert.equal((await Booking.findById(b._id)).status, "confirmed", "no refund");
    } finally { security.recentAuth = realRecent; }
  });

  it("7. rate-limit counts kept in MongoDB are shared by every server and start again after the window", async () => {
    const a = new MongoRateLimitStore("sec-test"), b2 = new MongoRateLimitStore("sec-test");   // two "servers"
    a.init({ windowMs: 400 }); b2.init({ windowMs: 400 });
    await a.resetKey("1.2.3.4");
    assert.equal((await a.increment("1.2.3.4")).totalHits, 1);
    assert.equal((await b2.increment("1.2.3.4")).totalHits, 2, "the other server sees the same count");
    const many = await Promise.all(Array.from({ length: 10 }, () => a.increment("1.2.3.4")));
    assert.equal(Math.max(...many.map(x => x.totalHits)), 12, "requests at the same moment are all counted");
    await a.decrement("1.2.3.4");
    assert.equal((await a.increment("1.2.3.4")).totalHits, 12);
    await new Promise(r => setTimeout(r, 450));
    const fresh = await a.increment("1.2.3.4");
    assert.equal(fresh.totalHits, 1, "new window"); assert.ok(fresh.resetTime > new Date());
    const ttl = (await mongoose.connection.collection(COLLECTION).indexes()).find(i => i.key && i.key.resetAt);
    assert.equal(ttl.expireAfterSeconds, 0, "old counts are deleted by MongoDB");
  });
});

describe("Link previews, sitemap and robots.txt", () => {
  const seo = require("../routes/seo.js"), { shareImage } = require("../utils/photos.js");
  const page = async (p) => (await client().get(p)).text();
  const tag = (html, re) => (html.match(re) || [])[1];

  it("a listing shows its own title, words and photo, safely escaped; private pages never show their address", async () => {
    const l = await Listing.create({ title: 'Lake "House" <b>', description: "Quiet wooden house right by the water.", price: 900, location: "Bhimtal", country: "India", category: "lake", guests: 4, bedrooms: 2, images: [{ url: "https://images.unsplash.com/photo-1", category: "exterior" }] });
    try {
      const html = await page("/listings/" + l._id);
      assert.match(tag(html, /<link rel="canonical" href="([^"]+)"/), new RegExp("/listings/" + l._id + "$"));
      assert.match(html, /og:title" content="Lake &#34;House&#34; &lt;b&gt; · Bhimtal, India"/);
      assert.match(tag(html, /og:description" content="([^"]+)"/), /sleeps 4, 2 bedrooms\)\. Quiet wooden house/);
      assert.match(tag(html, /og:image" content="([^"]+)"/), /images\.unsplash\.com\/photo-1\?.*h=630/);
      assert.doesNotMatch(html, /name="robots"/);
      await Listing.updateOne({ _id: l._id }, { hidden: true });
      assert.match(await page("/listings/" + l._id), /name="robots" content="noindex"/, "a hidden listing is not for search engines");
    } finally { await Listing.deleteOne({ _id: l._id }); }
    const reset = await page("/reset/secret-token-123"), head = reset.slice(0, reset.indexOf("</head>"));
    assert.match(head, /name="robots" content="noindex"/);
    assert.doesNotMatch(tag(head, /og:url" content="([^"]+)"/), /secret-token/);
    assert.doesNotMatch(head, /rel="canonical"/);
    assert.match(await page("/listings?q=goa"), /name="robots" content="noindex"/, "search results are not listed");
  });

  it("the sitemap has public listings and pages only, and robots.txt points to it", async () => {
    const base = { description: "A place for the sitemap test.", price: 900, location: "Bhimtal", country: "India", category: "lake" };
    const [ok, waiting, hidden] = await Listing.create([{ ...base, title: "Open one" }, { ...base, title: "Waiting one", approval: "pending" }, { ...base, title: "Hidden one", hidden: true }]);
    require("../utils/cache.js").clearCache();
    try {
      const r = await client().get("/sitemap.xml"), text = await r.text();
      assert.equal(r.status, 200);
      assert.match(text, /^<\?xml/);
      assert.ok(text.includes("/listings/" + ok._id + "</loc><lastmod>"));
      assert.ok(!text.includes(String(waiting._id)) && !text.includes(String(hidden._id)));
      for (const p of ["/listings</loc>", "/listings?category=lake</loc>", "/about</loc>", "/refund-policy</loc>"]) assert.ok(text.includes(p), p);
      assert.ok(!/admin|login|bookings/.test(text));
    } finally { await Listing.deleteMany({ _id: { $in: [ok._id, waiting._id, hidden._id] } }); require("../utils/cache.js").clearCache(); }
    const robots = await page("/robots.txt");
    assert.match(robots, /Sitemap: http.+\/sitemap\.xml/);
    assert.match(robots, /Disallow: \/admin/);
    process.env.VERCEL_ENV = "preview";
    try { assert.equal(await page("/robots.txt"), "User-agent: *\nDisallow: /\n"); } finally { delete process.env.VERCEL_ENV; }
  });

  it("photo sizes for previews, and addresses without filters", () => {
    assert.equal(shareImage("https://res.cloudinary.com/x/image/upload/v1/a.png"), "https://res.cloudinary.com/x/image/upload/c_fill,w_1200,h_630,f_jpg,q_auto/v1/a.png");
    assert.equal(shareImage("/uploads/a.jpg"), "/uploads/a.jpg");
    assert.equal(shareImage("javascript:alert(1)"), "");
    assert.equal(seo.searchShare({ category: "beach", label: "Beach", page: 2, filtered: false }).path, "/listings?category=beach&page=2");
    assert.ok(seo.short("word ".repeat(100)).length <= 190);
  });
});

describe("Delete my account", () => {
  const Payment = require("../Models/payment.js"), Passkey = require("../Models/passkey.js"), LoginSession = require("../Models/loginSession.js");
  const Ticket = require("../Models/supportTicket.js"), Notification = require("../Models/notification.js");
  const PW = "Blue-Train-7pm!";
  const place = (owner, title) => Listing.create({ title, description: "A place for the account tests.", price: 1500, location: "Goa", country: "India", category: "beach", guests: 2, owner, approval: "approved" });
  const past = (g, h, l, x = {}) => Booking.create({ code: "STY-" + Math.random().toString(36).slice(2, 8).toUpperCase().padEnd(6, "X"), listing: l._id, guest: g._id, host: h._id, checkIn: pricing.addDays(pricing.todayIST(), -9), checkOut: pricing.addDays(pricing.todayIST(), -7), nights: 2, guests: 1,
    pricePerNight: 1500, subtotal: 3000, serviceFee: 240, taxRate: 0.05, tax: 150, total: 3390, status: "confirmed", paymentStatus: "paid", guestName: g.name || g.username, guestEmail: g.email, note: "Late arrival", snapshot: { title: l.title }, ...x });
  const go = (c, form) => c.post("/account/delete", form);

  it("needs the username, the password and a recent login", async () => {
    const c = client(), u = await signup(c, "delwrong");
    assert.equal(loc(await anon.get("/account/delete")), "/login");
    assert.equal((await c.get("/account/delete")).status, 200);
    assert.equal(loc(await go(c, { username: "someoneelse", password: PW })), "/account/delete");
    assert.equal(loc(await go(c, { username: "delwrong", password: "nope" })), "/account/delete");
    assert.equal(loc(await go(c, { username: "delwrong" })), "/account/delete");
    assert.equal((await c.post("/account/delete", { username: "delwrong", password: PW }, { origin: "https://evil.example" })).status, 403, "another site can't do it");
    assert.ok(await User.exists({ _id: u._id, disabled: { $ne: true } }), "still there and not paused");
  });

  it("an upcoming trip, a booked guest, an open refund, a running payment or an admin role stops it, and nothing changes", async () => {
    const gc = client(), hc = client(), g = await signup(gc, "delguest1"), h = await signup(hc, "delhost1"), l = await place(h._id, "Busy Beach Hut");
    const from = nextFriday(40);
    const r = await gc.post(`/listings/${l._id}/book`, { checkIn: day(from), checkOut: day(from + 2), guests: "1" });
    const id = loc(r).match(/bookings\/([a-f0-9]{24})/)[1];
    assert.match(await (await gc.get("/account/delete")).text(), /waiting for your payment/);
    assert.match(await (await hc.get("/account/delete")).text(), /paying for your place right now/);
    await payBooking(gc, id);
    assert.equal((await Booking.findById(id)).status, "confirmed");
    for (const [c, name, words] of [[gc, "delguest1", /upcoming trip/], [hc, "delhost1", /Guests have booked your place/]]) {
      assert.match(await (await c.get("/account/delete")).text(), words);
      assert.equal(loc(await go(c, { username: name, password: PW })), "/account/delete");
    }
    assert.ok(await Listing.exists({ _id: l._id, ownerSuspended: false }), "the listing is still open");
    assert.equal(await User.countDocuments({ _id: { $in: [g._id, h._id] }, disabled: false }), 2);
    await gc.post(`/bookings/${id}/cancel`, {});
    assert.doesNotMatch(await (await gc.get("/account/delete")).text(), /Finish this first/, "cancelled with the test refund done: free to go");
    await Booking.updateOne({ _id: id }, { "cancel.refundStatus": "initiated" });
    assert.match(await (await gc.get("/account/delete")).text(), /refund to you is not finished/);
    await Booking.updateOne({ _id: id }, { "cancel.refundStatus": "processed" });
    const p = await Payment.create({ booking: id, user: g._id, provider: "razorpay", providerOrderId: "order_del1", amount: 10, status: "created" });
    assert.match(await (await gc.get("/account/delete")).text(), /still checking a recent online payment/);
    await Payment.deleteOne({ _id: p._id });
    await User.updateOne({ _id: g._id }, { role: "admin" });
    assert.match(await (await gc.get("/account/delete")).text(), /admin account/);
    assert.equal(loc(await go(gc, { username: "delguest1", password: PW })), "/account/delete");
    assert.ok(await User.exists({ _id: g._id }));
  });

  it("removes the person and keeps the records: listings, messages and logins go, bookings and reviews lose the name", async () => {
    const c = client(), c2 = client(), other = client(), u = await signup(c, "delme"), o = await signup(other, "delother");
    await c2.post("/login", { username: "delme", password: PW });
    const mineL = await place(u._id, "Goodbye Cottage"), theirs = await place(o._id, "Staying Cottage");
    const rv = await Review.create({ rating: 5, comment: "Lovely quiet place to stay.", name: "delme", author: u._id, listing: theirs._id });
    await Listing.updateOne({ _id: theirs._id }, { $push: { reviews: rv._id } });
    await User.updateOne({ _id: o._id }, { $push: { wishlist: mineL._id } });
    const test = await past(u, o, theirs), real = await past(u, o, theirs), hosted = await past(o, u, mineL);
    await Payment.create({ booking: real._id, user: u._id, provider: "razorpay", test: false, amount: 3390, status: "paid", createdAt: new Date(Date.now() - 9 * 864e5) });
    await Message.create({ booking: test._id, from: u._id, to: o._id, body: "My number is 98" });
    await SavedSearch.create({ user: u._id, name: "Goa", params: {} }).catch(() => { });
    await Ticket.create({ user: u._id, userName: "delme", userEmail: u.email, category: "other", subject: "A question", messages: [{ from: "user", author: u._id, body: "Hello there" }] });

    const page = await (await c.get("/account/delete")).text();
    assert.match(page, /1 listing/); assert.match(page, /3 bookings/); assert.match(page, /1 review/);
    const twice = await Promise.all([go(c, { username: "delme", password: PW }), go(c2, { username: "@DelMe", password: PW })]);
    assert.equal(twice.filter(r => loc(r) === "/").length, 1, "two devices at once: deleted once");

    assert.equal(await User.exists({ _id: u._id }), null);
    for (const [M, q] of [[Listing, { owner: u._id }], [Message, { from: u._id }], [Ticket, { user: u._id }], [Notification, { user: u._id }], [SavedSearch, { user: u._id }], [Passkey, { user: u._id }], [LoginSession, { user: u._id }]]) assert.equal(await M.countDocuments(q), 0, M.modelName);
    assert.equal((await User.findById(o._id)).wishlist.length, 0);
    const [t2, r2, h2, rv2] = [await Booking.findById(test._id), await Booking.findById(real._id), await Booking.findById(hosted._id), await Review.findById(rv._id)];
    assert.equal(t2.guestName, "Deleted user"); assert.equal(t2.guestEmail, undefined); assert.equal(t2.note, undefined); assert.equal(t2.total, 3390);
    assert.equal(r2.guestName, "delme", "real money: the invoice keeps the name"); assert.equal(r2.guestEmail, undefined);
    assert.equal(h2.guestName, "delother", "the other person's booking is untouched"); assert.equal(h2.guestEmail, o.email);
    assert.equal(rv2.name, "Deleted user"); assert.equal(rv2.author, undefined);

    for (const x of [c, c2]) assert.equal(loc(await x.get("/profile")), "/login", "logged out everywhere");
    assert.notEqual(loc(await client().post("/login", { username: "delme", password: PW })), "/");
    assert.equal(mailsTo("delme@example.com", /deleted/).length, 1);
    // pages of the people who stay still work
    for (const p of [`/bookings/${test._id}`, `/bookings/${hosted._id}`, `/bookings/${real._id}/invoice.pdf`, `/bookings/${hosted._id}/slip.pdf`, "/host", "/trips", "/inbox", `/listings/${theirs._id}`]) assert.equal((await other.get(p)).status, 200, p);
    assert.match(await (await other.get("/listings/" + theirs._id)).text(), /Deleted user/);
    const boss = client(), bossU = await signup(boss, "delboss");
    await User.updateOne({ _id: bossU._id }, { role: "admin" });
    for (const p of ["/admin", "/admin/payments", "/admin/security", "/admin/support"]) assert.equal((await boss.get(p)).status, 200, p);
    const again = await signup(client(), "delme");
    assert.ok(again && String(again._id) !== String(u._id), "the same name and email can sign up again, as a new account");
    assert.equal(await Booking.countDocuments({ guest: again._id }), 0);
  });

  it("an old login has to log in again first", async () => {
    const c = client(), u = await signup(c, "delold");
    const realNow = Date.now;
    const later = async (f) => { try { Date.now = () => realNow() + 40 * 60 * 1000; return await f(); } finally { Date.now = realNow; } };
    // looking is fine: the page opens, nobody is logged out, and it offers a new login instead of the delete form
    const r = await later(() => c.get("/account/delete")), page = await r.text();
    assert.equal(r.status, 200);
    assert.match(page, /action="\/account\/delete\/login"/);
    assert.doesNotMatch(page, /action="\/account\/delete"/);
    assert.equal((await c.get("/profile")).status, 200, "still logged in");
    assert.equal(loc(await later(() => go(c, { username: "delold", password: PW }))), "/login", "deleting is not");
    assert.ok(await User.exists({ _id: u._id, disabled: { $ne: true } }));
    assert.equal(loc(await c.post("/login", { username: "delold", password: PW })), "/account/delete", "the new login leads back");
    assert.match(await (await c.get("/account/delete")).text(), /action="\/account\/delete"/);
    assert.equal(loc(await later(() => c.post("/account/delete/login", {}))), "/login", "the button logs in again");
    assert.equal(loc(await c.post("/login", { username: "delold", password: PW })), "/account/delete");
    assert.equal(loc(await c.post("/account/delete/login", {})), "/account/delete", "nothing to do with a new login");
    assert.match(await (await c.get("/profile")).text(), /class="pf-del" href="\/account\/delete"/, "the profile links to it");
  });
});

describe("Profile photo", () => {
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  const form = (bytes = PNG, type = "image/png", name = "me.png") => { const f = new FormData(); if (bytes) f.append("photo", new Blob([bytes], { type }), name); return f; };
  const disk = (url) => require("path").join(__dirname, "..", "public", url), there = (url) => require("fs").existsSync(disk(url));
  const avatarOf = async (id) => (await User.findById(id).lean()).avatar;

  it("add, show on review and listing, change, remove; old files go", async () => {
    const c = client(), u = await signup(c, "picme"), other = client();
    assert.match(await (await c.get("/profile")).text(), /Add photo/);
    assert.equal(loc(await c.post("/profile/photo", form())), "/profile");
    const first = await avatarOf(u._id);
    assert.match(first, /^\/uploads\/[a-f0-9]{32}\.png$/); assert.ok(there(first));
    const l = await Listing.create({ title: "Photo Host Cabin", description: "A calm cabin with a kind host", price: 1500, location: "Ooty", country: "India", owner: u._id });
    const rv = await Review.create({ rating: 5, comment: "Lovely quiet place", name: "picme", author: u._id, listing: l._id });
    await Listing.updateOne({ _id: l._id }, { reviews: [rv._id] });
    const pics = async (x, p) => (await (await x.get(p)).text()).split(`class="av-img" src="${first}"`).length - 1;
    assert.equal(await pics(c, "/help"), 2, "header button and menu");
    assert.equal(await pics(c, "/profile"), 3);
    assert.equal(await pics(other, "/listings/" + l._id), 2, "host and review, for everyone");
    await User.updateOne({ _id: u._id }, { disabled: true });
    assert.equal(await pics(other, "/listings/" + l._id), 0, "a paused account's photo is hidden");
    await User.updateOne({ _id: u._id }, { disabled: false });

    await c.post("/profile/photo", form());
    const second = await avatarOf(u._id);
    assert.notEqual(second, first); assert.ok(there(second)); assert.ok(!there(first), "the old file is deleted");
    assert.equal(loc(await c.post("/profile/photo/remove", {})), "/profile");
    assert.equal(await avatarOf(u._id), undefined); assert.ok(!there(second));
    assert.equal(loc(await c.post("/profile/photo/remove", {})), "/profile", "nothing to remove is fine");
  });

  it("refuses anything that is not a photo, and visitors", async () => {
    const c = client(), u = await signup(c, "picbad");
    for (const [f, msg] of [[form(Buffer.from("<script>1</script>")), /not a valid image/], [form(Buffer.from("<svg/>"), "image/svg+xml", "a.svg"), /Only JPG, PNG or WEBP photos/], [form(Buffer.alloc(3.2 * 1024 * 1024), "image/png"), /3 MB or smaller/], [form(null), /Choose a photo first/]]) {
      assert.equal(loc(await c.post("/profile/photo", f)), "/profile");
      assert.match(await (await c.get("/profile")).text(), msg);
    }
    assert.equal(await avatarOf(u._id), undefined);
    assert.equal(loc(await client().post("/profile/photo", form())), "/login");
  });

  it("goes away with the account", async () => {
    const c = client(), u = await signup(c, "picdel");
    await c.post("/profile/photo", form());
    const url = await avatarOf(u._id); assert.ok(there(url));
    await c.post("/account/delete", { username: "picdel", password: "Blue-Train-7pm!" });
    assert.equal(await User.exists({ _id: u._id }), null); assert.ok(!there(url));
  });
});

describe("Host replies to reviews", () => {
  let host, hostU, guest, guestU, l, rv;
  const url = (x = "") => `/listings/${l._id}/reviews/${rv._id}/reply${x}`;
  const fresh = () => Review.findById(rv._id).lean();
  before(async () => {
    host = client(); hostU = await signup(host, "rrhost"); guest = client(); guestU = await signup(guest, "rrguest");
    l = await Listing.create({ title: "Reply Garden House", description: "A green house with a kind host", price: 1800, location: "Ooty", country: "India", owner: hostU._id });
    rv = await Review.create({ rating: 4, comment: "Lovely garden, cold water in the morning", name: "rrguest", author: guestU._id, listing: l._id });
    await Listing.updateOne({ _id: l._id }, { reviews: [rv._id] });
  });

  it("the host replies from the dashboard; the guest is told once; everyone can read it", async () => {
    const dash = await (await host.get("/host")).text();
    assert.match(dash, /1 without a reply/); assert.ok(dash.includes(`action="${url()}"`));
    assert.equal(loc(await host.post(url(), { reply: "  Thank you! <b>The heater</b> is fixed now.  ", next: "/host#reviews" })), "/host#reviews");
    const r = await fresh();
    assert.equal(r.reply.text, "Thank you! <b>The heater</b> is fixed now."); assert.equal(r.reply.editedAt, undefined); assert.equal(r.comment, "Lovely garden, cold water in the morning");
    const page = await (await client().get("/listings/" + l._id)).text();
    assert.match(page, /Reply from rrhost/); assert.match(page, /&lt;b&gt;The heater/); assert.doesNotMatch(page, /rr-box|rr-x/, "visitors get no buttons");
    assert.match(await (await host.get("/host")).text(), /You have replied to every review/);

    const first = r.reply.at;
    assert.equal(loc(await host.post(url(), { reply: "The heater is fixed." })), `/listings/${l._id}#rev-${rv._id}`);
    const e = await fresh();
    assert.equal(e.reply.text, "The heater is fixed."); assert.ok(e.reply.editedAt); assert.equal(+e.reply.at, +first);
    await host.post(url("/remove"), {}); assert.equal((await fresh()).reply, undefined);
    await host.post(url(), { reply: "Written again" });
    assert.equal(await require("../Models/notification.js").countDocuments({ user: guestU._id, key: "review-reply:" + rv._id }), 1);
    assert.equal(mailsTo("rrguest@example.com", /replied to your review/).length, 1, "one email, not one for every change");
  });

  it("nobody else can write, change or remove it", async () => {
    const other = client(); await signup(other, "rrother");
    for (const c of [guest, other]) for (const u of [url(), url("/remove")]) assert.equal((await c.post(u, { reply: "Not my place" })).status, 403);
    assert.equal(loc(await client().post(url(), { reply: "No login" })), "/login");
    const mine = await Listing.create({ title: "Other Small House", description: "Somebody else's small house", price: 900, location: "Ooty", country: "India", owner: (await User.findOne({ username: "rrother" }))._id });
    assert.equal((await other.post(`/listings/${mine._id}/reviews/${rv._id}/reply`, { reply: "Through my own listing" })).status, 404, "a review of another place");
    assert.equal((await host.post(`/listings/${l._id}/reviews/nope/reply`, { reply: "Hello there" })).status, 404);
    for (const bad of ["", "   ", "x".repeat(501)]) await host.post(url(), { reply: bad });
    await host.post(url(), { "reply[$ne]": "x" });
    assert.equal(loc(await host.post(url(), { reply: "Written again", next: "https://evil.example/" })), "/listings");
    assert.equal((await fresh()).reply.text, "Written again");
    const boss = client(), b = await signup(boss, "rrboss"); await User.updateOne({ _id: b._id }, { role: "admin" });
    assert.equal((await boss.post(url(), { reply: "Admin can't write it" })).status, 403);
    assert.match(await (await boss.get("/listings/" + l._id)).text(), /Remove reply/);
    await boss.post(url("/remove"), {}); assert.equal((await fresh()).reply, undefined);
  });

  it("a new review tells the host", async () => {
    const c = client(), u = await signup(c, "rrnew"), day = 864e5;
    await Booking.create({ code: "STY-RRNEW1", listing: l._id, host: hostU._id, guest: u._id, guestName: "rrnew", guestEmail: u.email, checkIn: new Date(Date.now() - 6 * day), checkOut: new Date(Date.now() - 4 * day), nights: 2, guests: 1, status: "confirmed", paymentStatus: "paid", pricePerNight: 1800, subtotal: 3600, serviceFee: 180, taxRate: 5, tax: 120, total: 3900, snapshot: { title: l.title } }).catch(e => assert.fail(e.message));
    await c.post(`/listings/${l._id}/reviews`, { "review[rating]": "5", "review[comment]": "Warm water and a warm welcome" });
    const n = await require("../Models/notification.js").findOne({ user: hostU._id, kind: "listing", title: /New review/ }).lean();
    assert.ok(n); assert.equal(n.title, "New review: 5 out of 5"); assert.equal(n.link, "/host#reviews");
  });
});

describe("Photos in reviews", () => {
  const fs = require("fs"), path = require("path"), crypto = require("crypto"), UP = path.join(__dirname, "..", "public", "uploads");
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
  const there = (url) => fs.existsSync(path.join(UP, path.basename(url))), onDisk = () => fs.readdirSync(UP).sort().join();
  const putFile = () => { const f = crypto.randomBytes(16).toString("hex") + ".png"; fs.writeFileSync(path.join(UP, f), PNG); return "/uploads/" + f; };
  const place = (owner, title) => Listing.create({ title, description: "A place with something to photograph", price: 1700, location: "Kochi", country: "India", owner });
  const form = (n, bytes = PNG) => {
    const f = new FormData();
    f.append("review[rating]", "5"); f.append("review[comment]", "Boats at the window every morning");
    for (let i = 0; i < n; i++) f.append("photos", new Blob([bytes], { type: "image/png" }), `p${i}.png`);
    return f;
  };
  // 5 reviews per 10 minutes are allowed, for this whole file: a refusal by that limit must not look like a pass
  const post = async (c, body, headers) => { const r = await c.post(`/listings/${l._id}/reviews`, body, headers); assert.notEqual(r.status, 429, "the review limit was hit"); return r; };
  // A finished stay, so this guest may write a review
  const guestOf = async (name) => {
    const c = client(), u = await signup(c, name), ago = (n) => new Date(Date.now() - n * 864e5);
    await Booking.create({ code: "STY-" + name.toUpperCase(), listing: l._id, host: hostU._id, guest: u._id, guestName: name, guestEmail: u.email, checkIn: ago(6), checkOut: ago(4), nights: 2, guests: 1, status: "confirmed", paymentStatus: "paid", pricePerNight: 1700, subtotal: 3400, serviceFee: 170, taxRate: 5, tax: 120, total: 3690, snapshot: { title: l.title } });
    return { c, u };
  };
  const written = async (u, on, photos) => { const r = await Review.create({ rating: 4, comment: "Boats at the window", name: u.username, author: u._id, listing: on._id, photos }); await Listing.updateOne({ _id: on._id }, { $push: { reviews: r._id } }); return r; };
  let host, hostU, l;
  before(async () => { host = client(); hostU = await signup(host, "rphost"); l = await place(hostU._id, "Harbour Photo House"); });

  it("a guest who stayed adds photos; visitors and the host see them; they go away with the review", async () => {
    const { c, u } = await guestOf("rpguest");
    assert.match(await (await c.get("/listings/" + l._id)).text(), /enctype="multipart\/form-data" id="syReviewForm"/);
    assert.equal(loc(await post(c, form(2))), `/listings/${l._id}?reviewed=1&photos=2#reviews`);
    const rv = await Review.findOne({ listing: l._id, author: u._id }).lean();
    assert.equal(rv.photos.length, 2); assert.equal(rv.comment, "Boats at the window every morning");
    for (const p of rv.photos) { assert.match(p, /^\/uploads\/[a-f0-9]{32}\.png$/); assert.ok(there(p)); }
    const page = await (await client().get("/listings/" + l._id)).text();
    assert.match(page, /class="rv-phs n2" data-cap="Photo by rpguest · /);
    for (const p of rv.photos) assert.ok(page.includes(`<a href="${p}"`));
    assert.match(await (await host.get("/host")).text(), /class="rv-phs sm"/);
    assert.ok(await require("../Models/notification.js").exists({ user: hostU._id, title: "New review with photos: 5 out of 5" }));
    assert.equal((await c.post(`/listings/${l._id}/reviews/${rv._id}?_method=DELETE`, {})).status, 302);
    assert.ok(!rv.photos.some(there), "the files are deleted");
  });

  it("nobody else can store files here, and a bad file or too many save nothing", async () => {
    const before = onDisk(), stranger = client(); await signup(stranger, "rpnostay");
    assert.equal(loc(await client().post(`/listings/${l._id}/reviews`, form(1))), "/login");
    assert.equal((await post(stranger, form(1))).status, 403, "never stayed here");
    const { c, u } = await guestOf("rpbad");
    const r = await post(c, form(1, Buffer.from("<script>1</script>")), FETCH);
    assert.equal(r.status, 400); assert.match((await r.json()).message, /not a valid image/, "the form can show the reason and keep the text");
    assert.equal(await Review.countDocuments({ author: u._id }), 0);
    // straight at the upload step, without using up the review limit
    const mini = require("express")(); mini.post("/", require("../utils/upload.js").uploadReviewPhotos, (req, res) => res.send("in")); mini.use((e, req, res, next) => res.status(e.statusCode).send(e.message));
    const s = await new Promise((ok) => { const x = mini.listen(0, () => ok(x)); });
    try {
      const many = await fetch("http://127.0.0.1:" + s.address().port, { method: "POST", body: form(5) });
      assert.equal(many.status, 400); assert.match(await many.text(), /at most 4 photos/);
    } finally { await new Promise((ok) => s.close(ok)); }
    assert.equal(onDisk(), before, "no file is left behind");
    const five = { rating: 5, comment: "Boats at the window", photos: Array(5).fill("/uploads/a.png") };
    await assert.rejects(new Review(five).validate(), /at most 4 photos/);
    await assert.rejects(new Review({ ...five, photos: ["javascript:alert(1)"] }).validate(), /photos/);
  });

  it("photos can be added to a posted review: only by its author, four at most, and never quietly fewer than were sent", async () => {
    const c = client(), u = await signup(c, "rplater"), other = client(); await signup(other, "rpnosy");
    const rv = await written(u, l), at = (id) => `/listings/${id}/reviews/${rv._id}/photos`, to = (n) => `/listings/${l._id}?photos=${n}#rev-${rv._id}`, now = async () => (await Review.findById(rv._id).lean()).photos || [];
    const pics = (n, said = "") => { const f = new FormData(); f.append("photoCount", String(said)); for (let i = 0; i < n; i++) f.append("photos", new Blob([PNG], { type: "image/png" }), `p${i}.png`); return f; };
    const button = async (who) => (await (await who.get("/listings/" + l._id)).text()).includes(`action="${at(l._id)}"`);
    assert.deepEqual([await button(c), await button(other), await button(host), await button(client())], [true, false, false, false], "only the author sees the button");

    const before = onDisk(), elsewhere = await place(hostU._id, "Third Photo House");
    assert.equal(loc(await client().post(at(l._id), pics(1))), "/login");
    assert.equal((await other.post(at(l._id), pics(1))).status, 403);
    assert.equal((await c.post(at(elsewhere._id), pics(1))).status, 404, "the review is not on that listing");
    assert.equal((await c.post(at(l._id), pics(0))).status, 400, "nothing chosen");
    const lost = await c.post(at(l._id), pics(1, 2), FETCH);
    assert.equal(lost.status, 422, "two were sent and one arrived"); assert.match((await lost.json()).message, /did not reach us/);
    assert.deepEqual(await now(), []); assert.equal(onDisk(), before, "no file is left behind");

    // Two uploads of three at the same moment: one of them wins, the other leaves nothing
    const both = await Promise.all([c.post(at(l._id), pics(3, 3)), c.post(at(l._id), pics(3, 3))]);
    assert.deepEqual(both.map(r => r.status).sort(), [302, 409]); assert.equal(loc(both.find(r => r.status === 302)), to(3));
    const three = await now(); assert.equal(three.length, 3); assert.ok(three.every(there)); assert.equal(onDisk().split(",").length, before.split(",").filter(Boolean).length + 3);
    assert.equal((await c.post(at(l._id), pics(2))).status, 409); assert.deepEqual(await now(), three, "two more would be five");
    assert.deepEqual(await (await c.post(at(l._id), pics(1, 1), FETCH)).json(), { ok: true, to: to(1) });
    const kept = await Review.findById(rv._id).lean(); assert.equal(kept.photos.length, 4); assert.equal(kept.rating, 4); assert.equal(kept.comment, "Boats at the window");
    assert.equal(await button(c), false, "four photos: the button is gone"); assert.equal((await c.post(at(l._id), pics(1))).status, 409);
    await c.post(`/listings/${l._id}/reviews/${rv._id}?_method=DELETE`, {}); assert.equal(onDisk(), before);
  });

  it("one photo fails at the photo host: no review, and the photo that did go up is deleted again", async () => {
    const { c, u } = await guestOf("rpcloud"), before = onDisk(), real = global.fetch, gone = []; let up = 0;
    global.fetch = async (url, o) => {
      if (!String(url).startsWith("https://api.cloudinary.com/")) return real(url, o);
      if (String(url).endsWith("/destroy")) { gone.push(String(o.body.get("public_id"))); return new Response("{}"); }
      return ++up === 1 ? Response.json({ secure_url: "https://res.cloudinary.com/demo/image/upload/v1/stayora/first1.jpg" }) : new Response("", { status: 500 });
    };
    Object.assign(process.env, { VERCEL: "1", CLOUDINARY_URL: "cloudinary://key:secret@demo" });
    try {
      const r = await post(c, form(2), FETCH);
      assert.equal(r.status, 503); assert.equal(up, 2);
      assert.match((await r.json()).message, /Photo upload isn't available right now/, "the guest sees the reason");
    } finally { global.fetch = real; delete process.env.VERCEL; process.env.CLOUDINARY_URL = ""; }
    assert.deepEqual(gone, ["stayora/first1"]);
    assert.equal(await Review.countDocuments({ author: u._id }), 0); assert.equal(onDisk(), before);
  });

  it("the files also go when an admin removes the review, the listing is deleted, or the guest deletes the account", async () => {
    const boss = client(), b = await signup(boss, "rpboss"); await User.updateOne({ _id: b._id }, { role: "admin" });
    const c = client(), u = await signup(c, "rpleaver"), o = await signup(client(), "rpother"), second = await place(hostU._id, "Second Photo House");
    const [bad, inListing, mine, theirs] = [putFile(), putFile(), putFile(), putFile()];
    const reported = await written(o, l, [bad]), kept = await written(u, l, [mine]);
    await written(u, second, [inListing]);
    await host.post("/report", { kind: "review", target: String(reported._id), reason: "offensive" }, FETCH);
    const rep = await Report.findOne({ target: reported._id });
    assert.ok((await (await boss.get("/admin")).text()).includes(`<a href="${bad}"`), "the admin sees what was reported");
    await boss.post("/admin/reports/" + rep._id, { action: "remove" });
    assert.equal(await Review.exists({ _id: reported._id }), null); assert.ok(!there(bad));

    assert.equal((await host.post(`/listings/${second._id}?_method=DELETE`, {})).status, 302);
    assert.ok(!there(inListing));

    await written(o, l, [theirs]);
    await c.post("/account/delete", { username: "rpleaver", password: "Blue-Train-7pm!" });
    const left = await Review.findById(kept._id).lean();
    assert.equal(left.name, "Deleted user"); assert.equal(left.comment, "Boats at the window"); assert.equal(left.photos, undefined); assert.ok(!there(mine));
    assert.ok(there(theirs), "somebody else's photo stays"); fs.unlinkSync(path.join(UP, path.basename(theirs)));
  });
});

describe("Change booking dates", () => {
  const Night = require("../Models/bookingNight.js"), Payment = require("../Models/payment.js"), Notification = require("../Models/notification.js");
  const dc = require("../services/dateChange.js");
  let host, hostU, g, gU, o, l;
  const nights = async (id) => (await Night.find({ booking: id }).sort({ night: 1 }).lean()).map(n => pricing.toISO(n.night));
  const range = (a, b) => Array.from({ length: b - a }, (_, i) => day(a + i));
  // Booked and paid straight through the service: the pages allow 12 bookings per 10 minutes, and the tests above use them up
  const hold = async (c, from, to, extra = {}, id = l._id) => svc.createBooking({ listing: await Listing.findById(id), user: await User.findOne({ username: c === g ? "dcguest" : "dcother" }), stay: pricing.validateStay(day(from), day(to)), guests: 1, ...extra });
  const book = async (...a) => {
    const b = await hold(...a);
    const r = await svc.confirmPaid(b._id, await svc.recordPayment({ booking: b, user: b.guest, provider: "sandbox", orderId: "o_" + b.code, paymentId: "p_" + b.code, method: "card", status: "paid" }));
    assert.equal(r.booking.status, "confirmed"); return String(b._id);
  };
  // Through the page (20 tries per 10 minutes, so a refusal by that limit must not look like a pass) ...
  const move = async (c, id, from, to) => { const r = await c.post(`/bookings/${id}/change-dates`, { checkIn: day(from), checkOut: day(to) }); assert.notEqual(r.status, 429, "the try limit was hit"); return r; };
  // ... and straight through the service: the reason it was refused, or null
  const tryMove = (id, from, to) => dc.change({ bookingId: id, checkIn: day(from), checkOut: day(to) }).then(() => null, (e) => { assert.ok(e.statusCode < 500, e.message); return e.message; });
  const quote = async (c, id, from, to) => (await c.get(`/bookings/${id}/change-dates/quote?checkIn=${day(from)}&checkOut=${day(to)}`)).json();
  const at = async (id) => { const b = await Booking.findById(id).lean(); return [pricing.toISO(b.checkIn), pricing.toISO(b.checkOut)]; };
  before(async () => {
    host = client(); hostU = await signup(host, "dchost"); g = client(); gU = await signup(g, "dcguest"); o = client(); await signup(o, "dcother");
    l = await Listing.create({ title: "Moving Dates House", description: "A house for guests who change plans", price: 2000, location: "Pune", country: "India", guests: 4, owner: hostU._id });
  });

  it("moves the booking: same money, new nights locked, old ones free, both sides told once", async () => {
    const id = await book(g, 40, 43), old = await Booking.findById(id).lean(), pays = await Payment.countDocuments({ booking: id });
    assert.match(await (await g.get("/bookings/" + id)).text(), new RegExp(`href="/bookings/${id}/change-dates"`));
    const page = await (await g.get(`/bookings/${id}/change-dates`)).text();
    assert.equal((page.match(/class="cd-fit"/g) || []).length, 6);
    assert.equal((await quote(g, id, 42, 45)).ok, true, "overlapping its own nights is fine");
    const r = await move(g, id, 42, 45);
    assert.equal(loc(r), "/bookings/" + id);
    const b = await Booking.findById(id).lean();
    assert.deepEqual(await at(id), [day(42), day(45)]);
    assert.deepEqual(await nights(id), range(42, 45));
    assert.equal(await Night.countDocuments({ booking: id, expireAt: { $exists: true } }), 0, "locked for good");
    for (const k of ["total", "subtotal", "tax", "serviceFee", "code", "paymentStatus", "status"]) assert.equal(b[k], old[k], k);
    assert.equal(String(b.payment), String(old.payment)); assert.equal(await Payment.countDocuments({ booking: id }), pays, "no payment or refund was made");
    assert.equal(b.dateChanges.length, 1);
    assert.equal(await Notification.countDocuments({ user: gU._id, title: "Booking dates changed" }), 1);
    assert.equal(await Notification.countDocuments({ user: hostU._id, title: "A guest changed their dates" }), 1);
    const m = mailsTo("dcguest@example.com", /Your dates are changed/); assert.equal(m.length, 1); assert.match(m[0].text, /New check-in[\s\S]*Old dates/);
    assert.equal(mailsTo("dchost@example.com", /Dates changed/).length, 1);
    assert.match(await (await g.get("/bookings/" + id)).text(), /Dates changed on/);
    const other = await book(o, 40, 42); assert.deepEqual(await nights(other), range(40, 42), "somebody else can have the old nights");
    assert.match((await quote(g, id, 41, 44)).message, /already booked/);
    const again = await move(g, id, 41, 44); assert.match(loc(again), /change-dates$/);
    assert.deepEqual(await at(id), [day(42), day(45)]); assert.deepEqual(await nights(id), range(42, 45)); assert.deepEqual(await nights(other), range(40, 42));
  });

  // Dates that cost more or less, and the money for them: tests/tools.test.js
  it("never moves at a price the guest has not seen, and refuses the same dates, blocked nights, bad dates and a place that is off", async () => {
    const id = await book(g, 60, 62), stay = async (why) => { assert.deepEqual(await at(id), [day(60), day(62)], why); assert.deepEqual(await nights(id), range(60, 62), why); };
    assert.match((await quote(g, id, 60, 63)).message, /more than your booking/);
    assert.match((await quote(g, id, 60, 61)).message, /less than your booking/);
    assert.match((await quote(g, id, 60, 62)).message, /already have/);
    await Night.create({ listing: l._id, night: new Date(day(65)), blocked: true });
    for (const [a, b, why] of [[60, 63, /more than your booking/], [60, 61, /less than your booking/], [60, 62, /already have/], [64, 66, /already booked/], [-2, 0, /in the past/], [70, 70, /at least one day/], [500, 502, /one year/]]) {
      assert.match(await tryMove(id, a, b), why); await stay(`${a}-${b}`);
    }
    assert.match(loc(await move(g, id, 64, 66)), /change-dates$/); await stay("through the page");
    await g.post(`/bookings/${id}/change-dates`, { "checkIn[$gt]": "", checkOut: day(70) }); await stay("not a text");
    await Listing.updateOne({ _id: l._id }, { price: 2100 }); assert.match(await tryMove(id, 70, 72), /₹226 more/); await stay("the price went up");
    assert.match(await (await g.get(`/bookings/${id}/change-dates`)).text(), /<small class="">\+₹226<\/small>/, "the suggestions say what is different");
    await Listing.updateOne({ _id: l._id }, { price: 2000, hidden: true }); assert.match(await tryMove(id, 70, 72), /isn't taking bookings/); await stay("hidden");
    await Listing.updateOne({ _id: l._id }, { hidden: false, guests: 1 }); await Booking.updateOne({ _id: id }, { guests: 3 });
    assert.match((await quote(g, id, 70, 72)).message, /hosts up to 1 guests/); await tryMove(id, 70, 72); await stay("too many guests now");
    await Listing.updateOne({ _id: l._id }, { guests: 4 });
    await move(g, id, 70, 72); assert.deepEqual(await at(id), [day(70), day(72)], "and then it works");
  });

  it("weekend nights: the suggestions show the closest dates, and some at the same price", async () => {
    const w = await Listing.create({ title: "Weekend Mix House", description: "Weekends cost more here than weekdays", price: 2000, weekendPrice: 3000, location: "Pune", country: "India", owner: hostU._id });
    const f = nextFriday(30), id = await book(g, f, f + 2, {}, w._id);
    assert.match((await quote(g, id, f + 3, f + 5)).message, /₹[\d,]+ less than your booking/);
    const page = await (await g.get(`/bookings/${id}/change-dates`)).text();
    const fits = [...page.matchAll(/class="cd-fit"[^>]*data-in="([\d-]+)"[^>]*>[^<]*<small class="(good|)">([^<]+)</g)].map(x => ({ fri: new Date(x[1]).getUTCDay() === 5, good: !!x[2], says: x[3] }));
    assert.equal(fits.length, 6); assert.equal(fits.filter(x => x.says === "Same price").length, 3);
    for (const x of fits) { assert.equal(x.fri, x.says === "Same price", "only Friday to Sunday costs the same"); assert.ok(x.fri || /^−₹[\d,]+$/.test(x.says) && x.good, x.says); }
    await move(g, id, f + 7, f + 9); assert.deepEqual(await at(id), [day(f + 7), day(f + 9)]);
  });

  it("a coupon stays on the booking and is not used twice", async () => {
    await Coupon.create({ code: "MOVE10", kind: "percent", value: 10, active: true });
    const id = await book(g, 90, 92, { couponCode: "MOVE10" }), was = await Booking.findById(id).lean(), used = (await Coupon.findOne({ code: "MOVE10" }).lean()).usedCount;
    assert.ok(was.couponDiscount > 0);
    await Coupon.updateOne({ code: "MOVE10" }, { active: false });
    await move(g, id, 94, 96);
    const b = await Booking.findById(id).lean();
    assert.deepEqual(await at(id), [day(94), day(96)]); assert.equal(b.total, was.total); assert.equal(b.couponDiscount, was.couponDiscount); assert.equal((await Coupon.findOne({ code: "MOVE10" }).lean()).usedCount, used);
  });

  it("only the guest, only in time, only three times, and never after a cancel", async () => {
    const id = await book(g, 100, 102);
    for (const c of [host, o]) { assert.equal((await c.get(`/bookings/${id}/change-dates`)).status, 404); assert.equal((await move(c, id, 104, 106)).status, 404); assert.equal((await c.get(`/bookings/${id}/change-dates/quote?checkIn=${day(104)}&checkOut=${day(106)}`)).status, 404); }
    assert.equal(loc(await move(client(), id, 104, 106)), "/login");
    assert.doesNotMatch(await (await host.get("/bookings/" + id)).text(), /change-dates/);
    for (const n of [104, 108, 112]) assert.equal(await tryMove(id, n, n + 2), null);
    assert.match(await tryMove(id, 116, 118), /changed 3 times/);
    assert.deepEqual(await at(id), [day(112), day(114)], "the fourth change is refused"); assert.deepEqual(await nights(id), range(112, 114));

    const soon = await book(g, 5, 7);   // cancelling now gives no full refund, so moving it far away must not bring that back
    assert.match(await (await g.get("/bookings/" + soon)).text(), /up to 7 days before check-in/);
    await move(g, soon, 120, 122); assert.deepEqual(await at(soon), [day(5), day(7)]);

    const near = await book(g, 130, 132);
    assert.match((await quote(g, near, 3, 5)).message, /But check-in is close: if you cancel after this change, you get back only/);
    await g.post(`/bookings/${near}/cancel`, {}); await move(g, near, 134, 136);
    assert.deepEqual(await at(near), [day(130), day(132)]); assert.equal((await nights(near)).length, 0);
    const unpaid = String((await hold(g, 140, 142))._id);
    await move(g, unpaid, 144, 146); assert.deepEqual(await at(unpaid), [day(140), day(142)], "not paid yet");
  });

  it("many requests at once: one night never goes to two bookings, and nothing is left locked", async () => {
    const a = await book(g, 200, 202), b = await book(o, 204, 206), run = async (id, x, y) => (await tryMove(id, x, y)) === null ? 1 : 0;
    const own = async (id) => { const d = await Booking.findById(id).lean(); assert.deepEqual(await nights(id), pricing.enumerateNights(d.checkIn, d.nights).map(pricing.toISO)); };
    const won = await Promise.all([run(a, 210, 212), run(b, 211, 213), run(a, 211, 213), run(b, 210, 212)]);
    assert.ok(won.reduce((x, y) => x + y, 0) <= 2);
    await own(a); await own(b);
    const c = await book(g, 220, 222), d = await book(o, 224, 226);
    assert.equal((await Promise.all([run(c, 230, 232), run(d, 230, 232)])).reduce((x, y) => x + y, 0), 1, "exactly one wins the same dates");
    await own(c); await own(d);
    for (let i = 0; i < 6; i++) {   // moving and cancelling at the same moment
      const id = await book(g, 240 + i * 8, 242 + i * 8), user = await User.findById(gU._id);
      await Promise.all([run(id, 244 + i * 8, 246 + i * 8), svc.cancelBooking({ bookingId: id, actor: user, role: "guest" }).catch(e => assert.ok(e.statusCode < 500, e.message))]);
      const x = await Booking.findById(id).lean();
      if (x.status === "cancelled") assert.equal((await nights(id)).length, 0, "a cancelled booking holds no nights"); else await own(id);
    }
    // A request that stopped half-way: its nights are freed later, but never while it may still be running
    const e = await book(g, 300, 302), late = mongoose.Types.ObjectId.createFromTime(Math.floor(Date.now() / 1000) - 900), Job = require("../services/jobs.js").Job;
    await Night.create([{ _id: late, listing: l._id, night: new Date(day(310)), booking: e }, { listing: l._id, night: new Date(day(311)), booking: e }]);
    assert.ok(await Job.countDocuments({ kind: "booking-nights", status: "queued", runAt: { $gt: new Date(Date.now() + 8 * 60000) } }) > 0, "a change queues the clean-up");
    await Job.updateMany({ kind: "booking-nights" }, { $set: { status: "done" } });
    await require("../services/jobs.js").enqueue("booking-nights", { id: e });
    await require("../services/jobs.js").runDue({ limit: 5 });
    assert.deepEqual(await nights(e), [...range(300, 302), day(311)]);
    await Night.deleteOne({ booking: e, night: new Date(day(311)) });

    const all = await Night.aggregate([{ $group: { _id: { l: "$listing", n: "$night" }, c: { $sum: 1 } } }, { $match: { c: { $gt: 1 } } }]);
    assert.equal(all.length, 0);
  });
});

describe("search with dates, words and amenities", () => {
  const Night = require("../Models/bookingNight.js"), ids = {};
  const found = async (qs) => { const h = await (await anon.get("/listings?" + qs)).text(); return Object.keys(ids).filter(k => h.includes('href="/listings/' + ids[k])).sort(); };
  const when = (a, b) => `checkIn=${day(a)}&checkOut=${day(b)}`;
  const make = async (k, x) => { ids[k] = String((await Listing.create({ description: "Made for the search test", price: 2000, location: "Zuriva, Goa", country: "India", guests: 4, owner: hostU._id, ...x }))._id); };

  it("finds a place when every word fits somewhere, in any order", async () => {
    await make("cottage", { title: "Zuriva Beach Cottage", category: "beach", amenities: ["wifi", "pool"] });
    await make("flat", { title: "Zuriva Garden Flat", category: "city", amenities: ["wifi"], minNights: 3 });
    await make("hut", { title: "Zuriva Palm Hut", category: "beach", weekendPrice: 3000 });
    await make("nohost", { title: "Zuriva Empty House", category: "beach", owner: undefined });
    assert.deepEqual(await found("q=zuriva+goa+cottage"), ["cottage"]);
    assert.deepEqual(await found("q=beaches+in+goa,+zuriva"), ["cottage", "hut", "nohost"], "kind of stay counts as a word");
    assert.deepEqual(await found("q=zuriva+pool"), ["cottage"], "so does an amenity");
    assert.deepEqual(await found("q=zuriva+castle"), []);
    const s = await (await anon.get("/api/suggest?q=zuriva+cottage")).json();
    assert.deepEqual(s.items.map(i => i.label), ["Zuriva Beach Cottage"]);
  });

  it("needs every ticked amenity", async () => {
    assert.deepEqual(await found("q=zuriva&amenities=wifi"), ["cottage", "flat"]);
    assert.deepEqual(await found("q=zuriva&amenities=wifi&amenities=pool"), ["cottage"]);
    assert.deepEqual(await found("q=zuriva&amenities[$ne]=x"), ["cottage", "flat", "hut", "nohost"]);
  });

  it("with dates: only stays that are free on every night, for that many nights", async () => {
    assert.deepEqual(await found("q=zuriva&" + when(40, 43)), ["cottage", "flat", "hut"], "a stay without a host can't be booked");
    assert.deepEqual(await found("q=zuriva&" + when(40, 42)), ["cottage", "hut"], "shorter than the minimum stay");
    await Night.create({ listing: ids.cottage, night: new Date(day(42)), blocked: true });
    assert.deepEqual(await found("q=zuriva&" + when(40, 43)), ["flat", "hut"], "one taken night is enough");
    assert.deepEqual(await found("q=zuriva&" + when(40, 42)), ["cottage", "hut"], "checkout on a taken day is fine");
    assert.deepEqual(await found("q=zuriva&" + when(43, 45)), ["cottage", "hut"]);
    await Night.create({ listing: ids.hut, night: new Date(day(43)), expireAt: new Date(Date.now() + 600000) });
    assert.deepEqual(await found("q=zuriva&" + when(43, 45)), ["cottage"], "held while someone pays");
    await Night.updateOne({ listing: ids.hut }, { expireAt: new Date(Date.now() - 1000) });
    assert.deepEqual(await found("q=zuriva&" + when(43, 45)), ["cottage", "hut"], "the hold ran out");
  });

  it("the card shows the same total as the booking box and keeps the dates", async () => {
    const fri = nextFriday(60), qs = when(fri, fri + 3);
    const html = await (await anon.get("/listings?q=zuriva+hut&guests=2&" + qs)).text();
    const q = await (await anon.get(`/listings/${ids.hut}/quote?${qs}&guests=2`)).json();
    assert.ok(q.weekendNights === 2 && html.includes(`<b>₹${q.total.toLocaleString("en-IN")}</b>`), "total " + q.total);
    assert.ok(html.includes(`/listings/${ids.hut}?${qs}&guests=2`) || html.includes(`/listings/${ids.hut}?${qs.replace("&", "&amp;")}&amp;guests=2`), "link keeps the dates");
    assert.match(html, /name="robots" content="noindex"/);
  });

  it("dates that can't be booked: says why and shows all stays", async () => {
    const html = await (await anon.get("/listings?q=zuriva&" + when(-3, 2))).text();
    assert.match(html, /cannot be in the past/); assert.match(html, /Zuriva Palm Hut/);
    for (const bad of ["checkIn[$gt]=", "checkIn=x&checkOut=y", "checkIn=" + day(5), "amenities=%00"]) assert.equal((await anon.get("/listings?" + bad)).status, 200, bad);
  });

  it("the map uses the same dates and amenities", async () => {
    await Listing.updateMany({ _id: { $in: Object.values(ids) } }, { lat: 15.01, lng: 74.02 });
    const pins = async (x) => { const j = await (await anon.get("/api/map?bbox=15,74,15.1,74.1&" + x)).json(); return Object.keys(ids).filter(k => j.items.some(i => i.id === ids[k])).sort(); };
    assert.deepEqual(await pins(when(40, 43)), ["flat", "hut"]);
    assert.deepEqual(await pins("amenities=pool"), ["cottage"]);
  });

  it("a saved search keeps the amenities, not the dates", async () => {
    const r = await guest2.post("/saved-searches", { q: "zuriva", amenities: "wifi,pool", checkIn: day(40), checkOut: day(43) });
    assert.match(loc(r), /amenities=wifi%2Cpool&checkIn=/);
    await guest2.post("/saved-searches", { q: "zuriva", amenities: "wifi,pool" });
    const rows = await SavedSearch.find({ user: guest2U._id, "params.q": "zuriva" }).lean();
    assert.equal(rows.length, 1); assert.deepEqual(rows[0].params.amenities, ["wifi", "pool"]);
    await guest2.post("/saved-searches", { q: "zuriva" });
    assert.equal(await SavedSearch.countDocuments({ user: guest2U._id, "params.q": "zuriva" }), 2, "without amenities it is another search");
    outbox.length = 0;
    await SavedSearch.updateMany({ user: guest2U._id }, { lastCheckedAt: new Date(Date.now() - 25 * 3600 * 1000) });
    await SavedSearch.deleteMany({ user: guest2U._id, "params.amenities": { $exists: false } });
    assert.equal(await alerts.savedSearchDigests(), 1);
    assert.ok(outbox[0].text.includes("Zuriva Beach Cottage") && !outbox[0].text.includes("Zuriva Garden Flat"));
  });

  it("sample stays without a map position get one, others are left alone", async () => {
    const { addMapPositions } = require("../init/places.js");
    const mk = (x) => Listing.create({ title: "Aspen test", description: "Made for the map test", price: 1000, location: "Aspen", country: "United States", owner: hostU._id, ...x });
    const [a, b, c] = [await mk(), await mk(), await mk({ lat: 1, lng: 2 })];
    assert.equal(await addMapPositions(Listing), 2); assert.equal(await addMapPositions(Listing), 0);
    const [x, y, z] = await Promise.all([a, b, c].map(l => Listing.findById(l._id).lean()));
    assert.ok(Math.abs(x.lat - 39.19) < 0.1 && x.lat !== y.lat); assert.equal(z.lat, 1);
  });
});

describe("map tools: weather on the pins and the trip", () => {
  const Night = require("../Models/bookingNight.js"), ids = {};
  const trip = async (from, stops, more = "") => (await anon.get(`/api/trip?from=${from}&stops=${stops}${more}`)).json();
  before(async () => {
    const make = async (k, x) => { ids[k] = String((await Listing.create({ description: "Made for the trip test", price: 2000, location: "Tripura Gate", country: "India", guests: 2, owner: hostU._id, ...x }))._id); };
    await make("hill", { title: "Trip Hill Hut", lat: 32.24, lng: 77.19, weekendPrice: 3000 }); await make("sea", { title: "Trip Sea Hut", lat: 15.01, lng: 74.02, minNights: 2 });
    await make("far", { title: "Trip Lonely Hut", lat: -40, lng: -120 }); await make("hidden", { title: "Trip Hidden Hut", approval: "pending" });
  });

  it("pins carry the weather of their place, or none when it is not known", async () => {
    const { items } = await (await anon.get("/api/map?bbox=-89,-179,89,179")).json(), of = (k) => items.find(i => i.id === ids[k]);
    assert.equal(of("hill").w.c.length, 12); assert.ok(of("sea").w.c[0] > of("hill").w.c[0]); assert.ok(!of("far").w); assert.equal(of("hidden"), undefined);
  });

  it("dates follow each other and the prices are those of the booking box", async () => {
    const from = nextFriday(80), j = await trip(day(from), `${ids.hill}*2,${ids.sea}*3`);
    assert.deepEqual(j.stops.map(s => [s.checkIn, s.checkOut, s.problem]), [[day(from), day(from + 2), ""], [day(from + 2), day(from + 5), ""]]);
    const quotes = [];
    for (const s of j.stops) quotes.push((await (await anon.get(`/listings/${s.id}/quote?checkIn=${s.checkIn}&checkOut=${s.checkOut}&guests=1`)).json()).total);
    assert.deepEqual(j.stops.map(s => s.total), quotes); assert.equal(j.total, quotes[0] + quotes[1]); assert.equal(j.nights, 5); assert.equal(j.allFree, true); assert.equal(j.end, day(from + 5));
  });

  it("says what is wrong with a stay and leaves it out of the total", async () => {
    const from = nextFriday(80), before = await Booking.countDocuments();
    await Night.create({ listing: ids.hill, night: new Date(day(from + 1)), booking: new mongoose.Types.ObjectId() });
    let j = await trip(day(from), `${ids.hill}*2,${ids.sea}*1`);
    assert.match(j.stops[0].problem, /Booked/); assert.match(j.stops[1].problem, /at least 2 nights/); assert.equal(j.total, 0); assert.equal(j.allFree, false);
    j = await trip(day(from), `${ids.sea}*2`, "&guests=5"); assert.match(j.stops[0].problem, /up to 2 guests/);
    j = await trip(day(from), `${ids.hidden}*2,${ids.sea}*2`); assert.deepEqual(j.stops.map(s => s.id), [ids.sea], "a stay that is not public is never shown");
    j = await trip(day(-5), `${ids.sea}*2`); assert.ok(j.stops[0].problem, "not in the past");
    for (const bad of ["from=x&stops=" + ids.sea + "*2", "from=" + day(9), "from=" + day(9) + "&stops[$ne]=1"]) assert.equal((await (await anon.get("/api/trip?" + bad)).json()).ok, false, bad);
    assert.equal(await Booking.countDocuments(), before, "nothing is booked");
  });

  it("the map page has the tools in both languages and loads the map from this site", async () => {
    const page = await (await anon.get("/listings?view=map")).text();
    for (const x of ["sky", "weather", "budget", "area", "home", "trip"]) assert.ok(page.includes(`data-tool="${x}"`) && page.includes(`id="mp-${x}"`), x);
    assert.ok(page.includes("/vendor/leaflet-1.9.4/leaflet.js") && !page.includes("cdn.jsdelivr.net/npm/leaflet"));
    assert.ok(!(await (await anon.get("/listings")).text()).includes("leaflet.js"), "only the map page loads it");
    const c = client(); await c.post("/lang", { lang: "hi", next: "/" });
    assert.match(await (await c.get("/listings?view=map")).text(), /मौसम/);
  });
});

describe("ask the host before booking", () => {
  const Question = require("../Models/question.js"), Notification = require("../Models/notification.js");
  let stay, qid, asker = client(), askerU;
  const ask = (c, body, more = {}) => c.post(`/listings/${stay}/ask`, { body, guests: "2", ...more });
  const write = (c, body) => c.post(`/questions/${qid}/messages`, { body }, FETCH);
  before(async () => {
    askerU = await signup(asker, "qasker");
    stay = String((await Listing.create({ title: "Question Hill House", description: "Made for the question test", price: 2000, location: "Coorg", country: "India", guests: 3, owner: hostU._id }))._id);
  });

  it("the stay page has the button, but not for its own host; the badge is earned", async () => {
    const link = `/listings/${stay}/ask`, page = await (await anon.get(`/listings/${stay}`)).text();
    assert.ok(page.includes(link)); assert.ok(!/Stayora pick|Guest favourite/.test(page));
    assert.ok(!(await (await host.get(`/listings/${stay}`)).text()).includes(link));
    const l = await Listing.findById(stay), rs = await Review.create([5, 5, 4].map((rating, i) => ({ rating, comment: "Lovely place " + i, name: "G" + i })));
    l.reviews = rs.map(r => r._id); await l.save();
    assert.match(await (await anon.get(`/listings/${stay}`)).text(), /Guest favourite/);
  });

  it("needs a login and a verified email", async () => {
    assert.equal(loc(await anon.get(`/listings/${stay}/ask`)), "/login");
    await User.updateOne({ _id: askerU._id }, { emailVerified: false });
    assert.equal(loc(await asker.get(`/listings/${stay}/ask`)), "/profile#verify"); assert.equal(loc(await ask(asker, "Hello?")), "/profile#verify");
    await User.updateOne({ _id: askerU._id }, { emailVerified: true });
    assert.equal((await asker.get(`/listings/${stay}/ask`)).status, 200);
    assert.equal(await Question.countDocuments(), 0);
  });

  it("refuses bad questions and keeps what was typed", async () => {
    for (const [body, more, why] of [["Call me on 98765 43210", {}, /after booking/], ["  ", {}, /Write a message/], ["Is it quiet?", { checkIn: day(5) }, /both dates/], ["Is it quiet?", { guests: "9" }, /up to 3 guests/], ["Is it quiet?", { checkIn: day(-9), checkOut: day(-7) }, /past/]]) {
      const r = await ask(asker, body, more), html = await r.text();
      assert.equal(r.status, 400, body); assert.match(html, why); if (body.trim()) assert.ok(html.includes(body));
    }
    assert.equal(await Question.countDocuments(), 0);
    assert.equal(loc(await ask(host, "Me?")), "/inbox", "not your own place");
  });

  it("sends once, even with two clicks; host gets badge, bell and one email", async () => {
    const mails = mailsTo("fhost@example.com", /has a question/).length, when = { checkIn: day(70), checkOut: day(72) };
    const rs = await Promise.all([ask(asker, "Is there <b>parking</b>?", when), ask(asker, "Is there <b>parking</b>?", when)]);
    const q = await Question.findOne({ guest: askerU._id }).lean(); qid = String(q._id);
    assert.ok(rs.some(r => loc(r) === `/questions/${qid}`)); assert.equal(await Question.countDocuments(), 1);
    assert.equal(await Message.countDocuments({ question: qid }), 1); assert.equal(mailsTo("fhost@example.com", /has a question/).length - mails, 1);
    assert.equal(await Notification.countDocuments({ user: hostU._id, link: `/questions/${qid}` }), 1);
    const inbox = await (await host.get("/inbox")).text(); assert.ok(inbox.includes(`/questions/${qid}`) && inbox.includes("Before booking") && inbox.includes("Question Hill House") && !inbox.includes("<b>parking"));
    const page = await (await host.get(`/questions/${qid}`)).text(); assert.match(page, /Free on these dates/);
    assert.equal(loc(await asker.get(`/listings/${stay}/ask`)), `/questions/${qid}`, "the same conversation goes on");
  });

  it("only the two of them can write, an admin can only read, others see nothing", async () => {
    for (const c of [guest2, guest]) { assert.equal((await c.get(`/questions/${qid}`)).status, 404); assert.equal((await c.get(`/questions/${qid}/messages`, FETCH)).status, 404); assert.equal((await write(c, "hi")).status, 404); assert.equal((await c.post(`/questions/${qid}/close`, {})).status, 404); }
    assert.equal((await anon.get(`/questions/${qid}/messages`, FETCH)).status, 401);
    const boss = client(), b = await signup(boss, "qadmin"); await User.updateOne({ _id: b._id }, { role: "admin" });
    assert.equal((await boss.get(`/questions/${qid}`)).status, 200); assert.equal((await write(boss, "hi")).status, 403);
    assert.equal((await asker.post(`/questions/${qid}/close`, {})).status, 403);
    assert.equal((await asker.get("/questions/xyz")).status, 404);
  });

  it("three messages in a row, then the host's turn; contact details stay out", async () => {
    assert.equal((await write(asker, "And a garden?")).status, 200); assert.equal((await write(asker, "And a kitchen?")).status, 200);
    assert.equal((await write(asker, "Hello??")).status, 429);
    assert.equal((await write(host, "Mail me: a@b.com")).status, 400);
    const mails = mailsTo("qasker@example.com", /answered your question/).length;
    assert.equal((await write(host, "Yes, parking is free.")).status, 200);
    assert.equal(mailsTo("qasker@example.com", /answered your question/).length - mails, 1);
    assert.equal(await Notification.countDocuments({ user: askerU._id, title: "The host answered you" }), 1);
    const j = await (await asker.get(`/questions/${qid}/messages`, FETCH)).json(); assert.equal(j.messages.at(-1).body, "Yes, parking is free."); assert.equal(j.open, true);
    assert.equal(await Message.countDocuments({ to: askerU._id, readAt: null }), 0);
    assert.equal((await write(asker, "Thank you!")).status, 200);
  });

  it("the host can close and open it; a hidden stay closes it too", async () => {
    await host.post(`/questions/${qid}/close`, {}); assert.equal((await write(asker, "Hey")).status, 409);
    assert.match(await (await asker.get(`/questions/${qid}`)).text(), /closed this conversation/);
    await host.post(`/questions/${qid}/close`, { open: "1" }); assert.equal((await write(asker, "Hey")).status, 200);
    await Listing.updateOne({ _id: stay }, { hidden: true });
    assert.equal((await write(asker, "Hey")).status, 409); assert.equal((await guest2.get(`/listings/${stay}/ask`)).status, 404); assert.equal((await asker.get(`/questions/${qid}`)).status, 200);
    await Listing.updateOne({ _id: stay }, { hidden: false });
  });

  it("a guest with a booking goes to the booking's chat; a day has a limit", async () => {
    const b = await Booking.create({ code: "STY-QASK0001", listing: stay, host: hostU._id, guest: guest2U._id, guestName: "g", guestEmail: "g@example.com", checkIn: day(90), checkOut: day(92), nights: 2, guests: 1, pricePerNight: 2000, subtotal: 4000, serviceFee: 0, taxRate: 0, tax: 0, total: 4000, status: "confirmed", paymentStatus: "paid" });
    assert.equal(loc(await guest2.get(`/listings/${stay}/ask`)), `/bookings/${b._id}#chat`); await Booking.deleteOne({ _id: b._id });
    const { NEW_PER_DAY } = require("../routes/questions.js");
    await Question.insertMany(Array.from({ length: NEW_PER_DAY }, () => ({ listing: new mongoose.Types.ObjectId(), guest: guest2U._id, host: hostU._id, title: "x" })));
    const r = await ask(guest2, "One more?"); assert.equal(r.status, 400); assert.match(await r.text(), /tomorrow/);
    await Question.deleteMany({ guest: guest2U._id });
  });

  it("deleting the account takes the conversation along", async () => {
    assert.equal((await require("../services/accountDelete.js").remove(await User.findById(askerU._id))).ok, true);
    assert.equal(await Question.countDocuments({ _id: qid }), 0); assert.equal(await Message.countDocuments({ question: qid }), 0);
  });
});
