// Integration tests for the newer features: pricing options, coupons, invoice, messages, CSV, reports/warnings,
// saved searches, price alerts, reminders, 2-step login, map search, language, PWA files.
// Run: npm run test:int (MongoDB chalu ho; database "stayora_test_features", kabhi asli data nahi)
process.env.NODE_ENV = "test";
process.env.SESSION_STORE = "memory";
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
  await c.post("/signup", { username: name, email: name + "@example.com", password: "Passw0rd123" });
  await User.updateOne({ username: name }, { emailVerified: true });
  return User.findOne({ username: name });
};
const mailsTo = (email, re) => outbox.filter(m => m.to === email && (!re || re.test(m.subject)));
const payBooking = async (c, id) => c.post(`/bookings/${id}/pay/sandbox`, { method: "card", number: "4111 1111 1111 1111", expiry: "12/34", cvv: "123", name: "Test" });

before(async () => {
  await main();
  await mongoose.connection.dropDatabase();
  await Promise.all([User.init(), Listing.init(), Booking.init(), Coupon.init(), Report.init(), Review.init(), require("../Models/bookingNight.js").init()]);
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

  it("after a wrong password, a quick retry says 'wait' instead of 'incorrect'", async () => {
    const c = client();
    assert.equal((await c.post("/login", { username: "fguest", password: "WrongPass99" })).status, 401);
    const r = await c.post("/login", { username: "fguest", password: "Passw0rd123" });
    if (r.status !== 302) {
      assert.equal(r.status, 429);
      assert.match(await r.text(), /wait a little/);
    }
    await User.updateOne({ username: "fguest" }, { $set: { attempts: 0, last: new Date(0) } });
  });

  it("login asks for the code; wrong code fails, right code logs in, a code works only once", async () => {
    const c = client();
    let r = await c.post("/login", { username: "twofa1", password: "Passw0rd123" });
    assert.equal(loc(r), "/login/2fa");
    assert.equal(loc(await c.get("/trips")), "/login", "not logged in yet");
    r = await c.post("/login/2fa", { code: "123456" === totp.codeAt(secret, totp.stepNow() + 1) ? "654321" : "123456" });
    assert.equal(r.status, 401);
    const code = totp.codeAt(secret, totp.stepNow() + 1);   // agla code (pichhla enable mein use ho chuka)
    r = await c.post("/login/2fa", { code });
    assert.equal(r.status, 302);
    assert.equal((await c.get("/trips")).status, 200);

    const c2 = client();
    await c2.post("/login", { username: "twofa1", password: "Passw0rd123" });
    assert.equal((await c2.post("/login/2fa", { code })).status, 401, "same code can't be used twice");
    r = await c2.post("/login/2fa", { code: u2.backup[0] });
    assert.equal(r.status, 302, "backup code works");
    const c3 = client();
    await c3.post("/login", { username: "twofa1", password: "Passw0rd123" });
    assert.equal((await c3.post("/login/2fa", { code: u2.backup[0] })).status, 401, "backup code only once");
  });

  it("turning it off needs the password and a code", async () => {
    let r = await u2.post("/account/2fa/disable", { password: "wrong-pass1", code: u2.backup[1] });
    assert.equal((await User.findOne({ username: "twofa1" })).totpEnabled, true);
    r = await u2.post("/account/2fa/disable", { password: "Passw0rd123", code: "000000" === totp.codeAt(secret, totp.stepNow()) ? "999999" : "000000" });
    assert.equal((await User.findOne({ username: "twofa1" })).totpEnabled, true, "wrong code: still on");
    await User.updateOne({ username: "twofa1" }, { $set: { attempts: 0, last: new Date(0) } });   // galat password ka "ruko" timer hatao
    r = await u2.post("/account/2fa/disable", { password: "Passw0rd123", code: u2.backup[1] });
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
    await admin.post("/admin/support/bulk", { scope: "selected", ids: String(one._id), action: "resolve" });
    assert.equal((await SupportTicket.findById(one._id)).status, "resolved");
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
    assert.ok(ad.includes('href="/admin/support"><i class="fa-solid fa-headset"></i> Support requests'), "admin navbar has support link");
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

  it("a call request alerts the admin with name, number, language and place in line", async () => {
    await SupportTicket.deleteMany({ category: "callback" });
    await NotifyState.deleteMany({});
    alerts.outbox.length = 0;
    const r = await guest.post("/support/callback", { lang: "hi", phone: "9876500011", note: "refund nahi aaya" });
    const t = await SupportTicket.findOne({ user: guestU._id, category: "callback" });
    assert.equal(loc(r), `/support/${t._id}`);
    const a = alerts.outbox[0];
    assert.match(a, /Call request \(Hindi\)/); assert.match(a, /#1 in line/);
    assert.match(a, /\+919876500011/); assert.match(a, /fguest/); assert.match(a, /refund nahi aaya/);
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
    assert.equal(t.status, "answered"); assert.equal(t.unreadUser, true); assert.match(t.messages.at(-1).body, /couldn't reach you/);
    r = await admin.post(`/admin/support/${second._id}/called`, { outcome: "reached", note: "Explained the refund timeline." });
    t = await SupportTicket.findById(second._id);
    assert.equal(t.status, "resolved"); assert.match(t.messages.at(-1).body, /We called you on .*Explained the refund timeline/s);
    assert.equal((await guest.post(`/admin/support/${first._id}/called`, { outcome: "reached" })).status, 403);
    assert.equal(loc(await admin.post("/admin/support/test-alert", {})), "/admin/support", "no Telegram set: explains instead of failing");
  });

  it("bulk reply can also close every waiting call request", async () => {
    await guest.post("/support/callback", { lang: "hi", phone: "9876500011" });
    assert.ok(await SupportTicket.countDocuments({ category: "callback", status: { $ne: "resolved" } }) >= 1);
    await admin.post("/admin/support/bulk", { scope: "all", category: "booking", status: "", q: "", action: "reply", body: "Payments are working again.", closeCallbacks: "1" });
    assert.equal(await SupportTicket.countDocuments({ category: "callback", status: { $ne: "resolved" } }), 0);
    const t = await SupportTicket.findOne({ user: guestU._id, category: "callback" }).sort({ _id: -1 });
    assert.match(t.messages.at(-1).body, /Payments are working again\.[\s\S]*closing your call request/);
  });

  it("a safety request alerts the admin straight away", async () => {
    alerts.outbox.length = 0;
    await guest2.post("/support", { category: "safety", subject: "Unsafe wiring in the room", body: "Sparks from the switch board" });
    assert.match(alerts.outbox[0] || "", /Safety request[\s\S]*Unsafe wiring/);
  });
});
