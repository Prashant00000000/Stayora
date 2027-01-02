// Integration tests for calendar sync with other booking sites (services/calendarSync.js): nights in, nights out, and that a guest's
// booking always wins. No test opens another website: net.getText is replaced.
// Run: npm run test:int (MongoDB running; its own database, never real data)
process.env.NODE_ENV = "test";
process.env.SESSION_STORE = "memory";
process.env.ADMIN_MFA = "off";
process.env.AUTH_RATE_LIMIT = "1000";
process.env.SESSION_SECRET = "test-secret";
process.env.MONGO_URL = process.env.MONGO_URL_TEST_CALENDAR || "mongodb://127.0.0.1:27017/stayora_test_calendar";
process.env.REQUIRE_VERIFIED_EMAIL = "true";
for (const k of ["SMTP_HOST", "CLOUDINARY_URL", "CLOUDINARY_CLOUD_NAME", "RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_LIVE", "GOOGLE_CLIENT_ID", "GITHUB_CLIENT_ID", "BASE_URL"]) process.env[k] = "";
process.env.SMS_PROVIDER = "console";
process.env.GEOCODE = "off";
delete process.env.TRUST_PROXY;
delete process.env.VERCEL;

const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { app, main } = require("../app.js");
const User = require("../Models/user.js");
const Listing = require("../Models/listing.js");
const Booking = require("../Models/booking.js");
const BookingNight = require("../Models/bookingNight.js");
const CalendarSync = require("../Models/calendarSync.js");
const Notification = require("../Models/notification.js");
const pricing = require("../utils/pricing.js");
const ical = require("../utils/ical.js");
const sync = require("../services/calendarSync.js");
const alerts = require("../services/alerts.js");
const { deleteListing } = require("../services/listingDelete.js");
const { outbox } = require("../utils/mailer.js");

let server, base;
function client() {
  const jar = {};
  const req = async (method, path, form) => {
    const h = { cookie: Object.entries(jar).map(([k, v]) => k + "=" + v).join("; ") };
    let body;
    if (form instanceof FormData) body = form;
    else if (form) { h["content-type"] = "application/x-www-form-urlencoded"; body = new URLSearchParams(form); }
    const r = await fetch(base + path, { method, redirect: "manual", headers: h, body });
    r.headers.getSetCookie().forEach((c) => { const [kv] = c.split(";"), i = kv.indexOf("="); jar[kv.slice(0, i)] = kv.slice(i + 1); });
    return r;
  };
  return { get: (p) => req("GET", p), post: (p, f = {}) => req("POST", p, f) };
}
const PASSWORD = "Blue-Train-7pm!", MIN = 60000;
const loc = (r) => r.headers.get("location");
const text = async (p) => (await p).text();
const has = (html, re, why = "") => assert.ok(re.test(html), `the page has no ${re} ${why}`), hasNot = (html, re, why = "") => assert.ok(!re.test(html), `the page has ${re} ${why}`);
const iso = (n) => pricing.toISO(pricing.addDays(pricing.todayIST(), n));
const signup = async (name, set = {}) => {
  const c = client();
  await c.post("/signup", { username: name, email: name + "@example.com", password: PASSWORD });
  await User.updateOne({ username: name }, { emailVerified: true, ...set });
  if (set.role) await c.post("/login", { username: name, password: PASSWORD });
  return { c, u: await User.findOne({ username: name }), name };
};

const ymd = (n) => iso(n).replace(/-/g, "");
/** A calendar of another site. Each entry: [first night, checkout, summary, uid], days from today */
const ics = (...list) => ["BEGIN:VCALENDAR", "VERSION:2.0", ...list.flatMap(([a, b, summary = "Reserved", uid = "x" + a + "@airbnb.com"]) => ["BEGIN:VEVENT", "DTSTART;VALUE=DATE:" + ymd(a), "DTEND;VALUE=DATE:" + ymd(b), "SUMMARY:" + summary, "UID:" + uid, "END:VEVENT"]), "END:VCALENDAR"].join("\r\n");
const web = {};                                                   // address -> what is there now
sync.net.getText = async (u) => { if (web[u] === undefined) throw new Error("status 404"); return web[u]; };
const A = "https://www.airbnb.co.in/calendar/ical/1.ics?s=secret-key", B = "https://ical.booking.com/v1/export?t=secret-key";
const nights = async (l, f = {}) => (await BookingNight.find({ listing: l._id, ...f }).sort({ night: 1 }).lean()).map(r => pricing.nightsBetween(pricing.todayIST(), r.night));
const taken = (l) => nights(l, { source: { $ne: null } });
let host, other, guest, n = 0;
const newPlace = async (who = host, more = {}) => Listing.create({ title: "Calendar House " + ++n, description: "A place on two sites", price: 2000, location: "Udaipur", country: "India", guests: 4, owner: who.u._id, approval: "approved", ...more });
const url = (l) => `/host/listings/${l._id}/calendar-sync`;
async function booked(l, from, count) {
  const b = await Booking.create({ code: "STY-C" + String(++n).padStart(5, "0"), listing: l._id, guest: guest.u._id, host: l.owner, guestName: "Secret Guest", checkIn: pricing.addDays(pricing.todayIST(), from), checkOut: pricing.addDays(pricing.todayIST(), from + count), nights: count, guests: 1, pricePerNight: 2000, subtotal: 4000, serviceFee: 1, taxRate: .05, tax: 1, total: 4002, status: "confirmed", paymentStatus: "paid", snapshot: { title: l.title } });
  await BookingNight.insertMany(pricing.enumerateNights(b.checkIn, count).map(night => ({ listing: l._id, night, booking: b._id }))); return b;
}
const feedOf = async (l) => (await sync.view(l._id, base)).out.slice(base.length);

before(async () => {
  await main();
  await mongoose.connection.dropDatabase();
  await Promise.all([User, Listing, Booking, BookingNight, CalendarSync, Notification].map(m => m.init()));
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = "http://127.0.0.1:" + server.address().port;
  host = await signup("chost"); other = await signup("cother"); guest = await signup("cguest");
});
after(async () => {
  if (server) await new Promise((r) => server.close(r));
  await mongoose.connection.dropDatabase();
  await mongoose.connection.close();
});

describe("bookings of other sites come in", () => {
  it("a connected calendar closes its nights for guests; nothing else of it is kept", async () => {
    const l = await newPlace(); web[A] = ics([-3, 2], [10, 12, "Ravi Kumar 9876543210"], [700, 702]);
    await host.c.post(url(l), { url: A }); const page = await text(host.c.get(url(l)));
    has(page, /Airbnb is connected\. 4 nights are taken there\./); has(page, /<b>Airbnb<\/b>[\s\S]*4 nights taken/); hasNot(page, /secret-key|Ravi/);
    assert.deepEqual(await taken(l), [0, 1, 10, 11]);
    const raw = JSON.stringify(await CalendarSync.collection.findOne({ _id: l._id })); hasNot(raw, /secret-key|Ravi|9876543210/);
    const r = await guest.c.post(`/listings/${l._id}/book`, { checkIn: iso(11), checkOut: iso(13), guests: "1" }); hasNot(String(loc(r)), /checkout/); assert.equal(await Booking.countDocuments({ listing: l._id }), 0);
    has(String(loc(await guest.c.post(`/listings/${l._id}/book`, { checkIn: iso(12), checkOut: iso(14), guests: "1" }))), /checkout/, "the day they leave is free");
    has(await text(host.c.get("/host/calendar?listing=" + l._id)), /synced"[^>]*Airbnb/);
  });

  it("nights follow the other site; a night the host closed by hand stays closed", async () => {
    const l = await newPlace(); web[A] = ics([10, 13]); await sync.add(l, A);
    await host.c.post(`/host/listings/${l._id}/block`, { from: iso(12), to: iso(14) }); assert.deepEqual([await taken(l), await nights(l)], [[10, 11], [10, 11, 12, 13, 14]]);
    await host.c.post(`/host/listings/${l._id}/unblock`, { night: iso(10) }); assert.deepEqual(await taken(l), [10, 11]); has(await text(host.c.get("/host")), /booked in a connected calendar, so it stays closed/);
    await host.c.post(`/host/listings/${l._id}/unblock`, { night: iso(12) }); assert.deepEqual(await taken(l), [10, 11, 12], "no longer by hand, but still taken there");
    web[A] = ics([20, 21]); assert.equal(await sync.syncNow(l._id), 0); assert.deepEqual([await taken(l), await nights(l)], [[20], [13, 14, 20]]);
    web[A] = ics(); await sync.syncNow(l._id); assert.deepEqual(await nights(l), [13, 14]);
  });

  it("two calendars with the same night: it opens only when both are free; removing one keeps the other", async () => {
    const l = await newPlace(); web[A] = ics([10, 12]); web[B] = ics([11, 14, "CLOSED - Not available"]); await sync.add(l, A); await sync.add(l, B);
    assert.deepEqual(await taken(l), [10, 11, 12, 13]); const [a] = (await sync.view(l._id, base)).links; assert.equal(a.name, "Airbnb");
    await host.c.post(url(l) + "/remove", { link: a.id }); assert.deepEqual(await taken(l), [11, 12, 13]); has(await text(host.c.get(url(l))), /The calendar is removed[\s\S]*Booking\.com/);
    await host.c.post(url(l) + "/remove", { link: { $gt: "" } }); assert.equal((await sync.view(l._id, base)).links.length, 1);
  });

  it("when a calendar can't be read, its nights stay closed, it is tried less often, and the host hears after a day", async () => {
    const l = await newPlace(); web[A] = ics([10, 12]); const t0 = new Date(); await sync.add(l, A, "", t0); await Notification.deleteMany({});
    for (const broken of [undefined, "<html>Please log in</html>", web[A].slice(0, 120)]) { web[A] = broken; assert.equal(await sync.syncNow(l._id, t0), 1); assert.deepEqual(await taken(l), [10, 11]); }
    const due = (await CalendarSync.findById(l._id)).links[0]; assert.equal(due.fails, 3); assert.equal(due.dueAt - t0, 100 * MIN);
    has(await text(host.c.get(url(l))), /can&#39;t read it right now/); assert.equal(await Notification.countDocuments({ user: host.u._id }), 0);
    for (const h of [25, 30]) await sync.syncNow(l._id, new Date(+t0 + h * 60 * MIN)); assert.equal(await Notification.countDocuments({ user: host.u._id, title: "A calendar can't be read" }), 1);
    web[A] = ics([10, 11]); await sync.syncNow(l._id); assert.deepEqual(await taken(l), [10]); assert.equal((await CalendarSync.findById(l._id)).links[0].fails, 0);
  });

  it("the scheduler reads what is due, once, also when two run at the same time", async () => {
    await CalendarSync.deleteMany({}); const l = await newPlace(); web[A] = ics([10, 11]); await sync.add(l, A); web[A] = ics([15, 16]);
    assert.equal(await sync.runDue(), 0, "not due yet"); const later = new Date(Date.now() + 30 * MIN), get = sync.net.getText; let reads = 0;
    sync.net.getText = async (u) => { reads++; return get(u); }; try { await Promise.all([sync.runDue(later), sync.runDue(later)]); } finally { sync.net.getText = get; }
    assert.equal(reads, 1); assert.deepEqual(await taken(l), [15]);
    await CalendarSync.updateOne({ _id: l._id }, { "links.0.dueAt": new Date(0) }); assert.equal((await alerts.runAll()).calendars, 1);
  });

  it("wrong links are refused and stay in the form", async () => {
    const l = await newPlace(); web["https://example.com/page"] = "<html></html>"; web[A] = ics([10, 11]); await sync.add(l, A);
    for (const [u, re] of [["", /look like a calendar link/], ["http://airbnb.com/x.ics", /look like a calendar link/], ["https://127.0.0.1/x.ics", /look like a calendar link/], ["https://example.com/page", /couldn&#39;t read a calendar/], ["https://example.com/none", /couldn&#39;t read a calendar/], [A, /already connected/]]) {
      const r = await host.c.post(url(l), { url: u }), html = await r.text(); assert.equal(r.status, 400); has(html, re, u); if (u) has(html, /name="url"[^>]*value="h/);
    }
    assert.match((await sync.add(l, "https://stayora.example/calendar/x.ics", "stayora.example")).error, /This is a Stayora link/);
    for (let i = 0; i < 4; i++) { web[`https://example.com/${i}.ics`] = ics(); assert.equal((await sync.add(l, `https://example.com/${i}.ics`)).nights, 0); }
    web["https://example.com/9.ics"] = ics(); assert.match((await sync.add(l, "https://example.com/9.ics")).error, /at most 5/); hasNot(await text(host.c.get(url(l))), /cs-add/);
  });
});

describe("a guest's booking always wins", () => {
  it("nights of a guest are never changed; the host is warned once about a real clash, not about our own echo", async () => {
    const l = await newPlace(), b = await booked(l, 10, 3), mine = () => BookingNight.countDocuments({ listing: l._id, booking: b._id, blocked: false, source: null });
    outbox.length = 0; web[A] = ics([10, 13, "Airbnb (Not available)"], [9, 14, "CLOSED - Not available"], [10, 13, "Stayora (Booked)", "abc@stayora"]); await sync.add(l, A);
    assert.equal(await mine(), 3); assert.deepEqual(await taken(l), [9, 13]); assert.equal(outbox.length, 0, "the other site only repeats what we told it");
    for (const x of [ics([12, 15, "Reserved"]), ics([12, 16, "Reserved"])]) { web[A] = x; await sync.syncNow(l._id); }
    assert.equal(await mine(), 3); assert.equal(outbox.length, 1); has(outbox[0].subject, /may be booked twice/); has(outbox[0].text, new RegExp(b.code)); assert.equal(await Notification.countDocuments({ user: host.u._id, link: "/bookings/" + b._id }), 1);
    await sync.removeLink(l._id, (await sync.view(l._id, base)).links[0].id); assert.equal(await mine(), 3); assert.deepEqual(await nights(l), [10, 11, 12]);
  });

  it("a guest books while the calendar is being read: one of them gets the night, never both", async () => {
    for (let i = 0; i < 4; i++) {
      const l = await newPlace(); web[A] = ics([10, 12]);
      const [, r] = await Promise.all([sync.add(l, A), guest.c.post(`/listings/${l._id}/book`, { checkIn: iso(10), checkOut: iso(12), guests: "1" })]), won = /checkout/.test(String(loc(r)));
      assert.deepEqual(await nights(l), [10, 11]); assert.equal(await BookingNight.countDocuments({ listing: l._id, booking: { $ne: null } }), won ? 2 : 0);
      await Booking.deleteMany({ listing: l._id });
    }
  });
});

describe("Stayora's bookings go out", () => {
  it("the link shows taken nights and nothing about the guest; nights from other sites and unpaid holds are left out", async () => {
    const l = await newPlace(), b = await booked(l, 10, 2); await booked(l, 12, 1); await host.c.post(`/host/listings/${l._id}/block`, { from: iso(20), to: iso(21) });
    web[A] = ics([30, 32]); await sync.add(l, A); await BookingNight.create({ listing: l._id, night: pricing.addDays(pricing.todayIST(), 40), booking: b._id, expireAt: new Date(Date.now() + 5 * MIN) });
    has(await text(host.c.get(url(l))), /No other site has read it yet/);
    const r = await client().get(await feedOf(l)), body = await r.text(); assert.equal(r.status, 200); has(r.headers.get("content-type"), /^text\/calendar/); assert.equal(r.headers.get("x-robots-tag"), "noindex");
    assert.deepEqual(ical.parse(body).events.map(e => [pricing.toISO(e.start), pricing.toISO(e.end), e.summary]), [[iso(10), iso(12), "Stayora (Booked)"], [iso(12), iso(13), "Stayora (Booked)"], [iso(20), iso(22), "Stayora (Not available)"]]);
    hasNot(body, new RegExp("Secret Guest|cguest|2000|" + b.code + "|" + b._id)); has(await text(host.c.get(url(l))), /Another site last read it/);
    const ids = (s) => s.match(/UID:.*/g).join(); assert.equal(ids(await text(client().get(await feedOf(l)))), ids(body), "an event keeps its name");
  });

  it("a guessed link gives nothing, and after a new link the old one is dead", async () => {
    const l = await newPlace(), old = await feedOf(l); assert.equal((await client().get(old)).status, 200);
    for (const p of [old.replace(/.{5}\.ics$/, "00000.ics"), old.replace(".ics", ""), `/calendar/${l._id}.ics`, "/calendar/x", (await feedOf(await newPlace())).replace(/[a-f0-9]{24}/, String(l._id))]) assert.equal((await client().get(p)).status, 404, p);
    await host.c.post(url(l) + "/renew"); const now = await feedOf(l); assert.notEqual(now, old); assert.equal((await client().get(old)).status, 404); assert.equal((await client().get(now)).status, 200);
    await deleteListing(l._id); assert.equal((await client().get(now)).status, 404); assert.equal(await CalendarSync.countDocuments({ _id: l._id }), 0);
  });

  it("two Stayora listings connected to each other don't keep a night closed after a cancellation", async () => {
    const a = await newPlace(), b = await booked(a, 10, 2), c = await newPlace(); web[A] = (await sync.feed((await feedOf(a)).split("/").pop())).replaceAll("@stayora", "@elsewhere"); await sync.add(c, A); assert.deepEqual(await taken(c), [10, 11]);
    hasNot(await sync.feed((await feedOf(c)).split("/").pop()), /VEVENT/, "not passed on"); await BookingNight.deleteMany({ booking: b._id });
  });
});

describe("the page", () => {
  it("only for the owner; the warning is there whenever a stay can be booked with a test payment; in Hindi too", async () => {
    const l = await newPlace();
    for (const p of ["", "/now", "/remove", "/renew"]) { assert.equal((await other.c.post(url(l) + p, { url: A })).status, 403); assert.equal(loc(await client().post(url(l) + p)), "/login"); }
    assert.equal((await other.c.get(url(l))).status, 403); assert.equal((await host.c.get(url({ _id: "x" }))).status, 404); assert.equal(await CalendarSync.countDocuments({ _id: l._id }), 0);
    const payments = require("../services/payments.js"), live = payments.LIVE, sample = await newPlace(host, { demo: true }), check = (x) => `/host/listings/${x._id}/check-in`;
    try { payments.LIVE = true; for (const at of [url, check]) { has(await text(host.c.get(at(sample))), /Test mode/, "a sample stay takes the test checkout even then"); hasNot(await text(host.c.get(at(l))), /Test mode/); } } finally { payments.LIVE = live; }
    for (const at of [url, check]) has(await text(host.c.get(at(l))), /Test mode/);
    web[A] = ics([10, 11]); await sync.add(l, A); await host.c.post("/lang", { lang: "hi", next: "/" }); const h = await text(host.c.get(url(l))); has(h, /कैलेंडर सिंक/); hasNot(h, /Calendar sync|Sync now|Last read|Connect</);
  });
});
