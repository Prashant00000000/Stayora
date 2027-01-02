// Integration tests for the exact address, door code and WiFi (services/stayGuide.js, routes/stayGuide.js) and for house rules:
// who sees them, from when, who is told, and who never sees them.
// Run: npm run test:int (MongoDB running; its own database, never real data)
process.env.NODE_ENV = "test";
process.env.SESSION_STORE = "memory";
process.env.ADMIN_MFA = "off";
process.env.AUTH_RATE_LIMIT = "1000";
process.env.SESSION_SECRET = "test-secret";
process.env.MONGO_URL = process.env.MONGO_URL_TEST_ARRIVAL || "mongodb://127.0.0.1:27017/stayora_test_arrival";
process.env.REQUIRE_VERIFIED_EMAIL = "true";
for (const k of ["SMTP_HOST", "CLOUDINARY_URL", "CLOUDINARY_CLOUD_NAME", "RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_LIVE", "GOOGLE_CLIENT_ID", "GITHUB_CLIENT_ID", "BASE_URL"]) process.env[k] = "";
process.env.SMS_PROVIDER = "console";
process.env.GEOCODE = "off";
delete process.env.TRUST_PROXY;
delete process.env.VERCEL;

const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const pdfText = require("./pdf-text.js");

// The outbox of utils/mailer.js only keeps the text of an email, so the HTML and the tickets are collected here (before app.js loads them)
const pdf = require("../utils/pdf.js"), { outbox, templates } = require("../utils/mailer.js"), sent = { html: [], tickets: [] }, { buildSlip } = pdf;
pdf.buildSlip = async (...a) => { const buf = await buildSlip(...a); sent.tickets.push(pdfText(buf)); return buf; };
for (const [k, make] of Object.entries(templates)) templates[k] = (...a) => { const m = make.apply(templates, a); sent.html.push(m.html); return m; };
const fresh = () => { outbox.length = sent.html.length = sent.tickets.length = 0; };

const { app, main } = require("../app.js");
const User = require("../Models/user.js");
const Listing = require("../Models/listing.js");
const Booking = require("../Models/booking.js");
const Payment = require("../Models/payment.js");
const StayGuide = require("../Models/stayGuide.js");
const Notification = require("../Models/notification.js");
const pricing = require("../utils/pricing.js");
const guides = require("../services/stayGuide.js");
const alerts = require("../services/alerts.js");
const accounts = require("../services/accountDelete.js");
const V = require("../utils/validators.js");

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
const PASSWORD = "Blue-Train-7pm!", MIN = 60000, DAY = 86400000;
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
const mails = (who, re) => outbox.filter(m => m.to === who.name + "@example.com" && re.test(m.subject));
const bells = (who, title) => Notification.find({ user: who.u._id, title }).sort({ createdAt: 1 }).lean();

// Words that are nowhere else, so finding one of them on a page or in an email is a leak
const ADDRESS = "House 77, Kingfisher Lane\nNear the Old Banyan\nUdaipur 313001", LINE = "House 77, Kingfisher Lane, Near the Old Banyan, Udaipur 313001";
const FULL = { address: ADDRESS, map: "https://maps.app.goo.gl/Banyan77", code: "ZX-4821", way: "Blue gate, second floor", phone: "98765 43210", wifiName: "KingfisherNet", wifiPassword: "swim-with-ducks" };
const PLACE = /Kingfisher Lane|Old Banyan|Banyan77/, CODES = /ZX-4821|Blue gate|9876543210|KingfisherNet|swim-with-ducks/;
/** Nothing of it, in no form: as written, in a link, or encoded */
const clean = (html, why) => { for (const s of [html, decodeURIComponent(html.replace(/%(?![0-9a-f]{2})/gi, "%25").replace(/%[89a-f][0-9a-f]/gi, "_"))]) { hasNot(s, PLACE, why); hasNot(s, CODES, why); } };

let boss, host, other, guest, guest2, n = 0;
/** A place of this host. more: listing fields; guide: what the host wrote for guests (default: everything). Not over HTTP: the form takes 30 in 10 minutes. */
async function newPlace(who, title, { more = {}, guide = FULL } = {}) {
  const l = await Listing.create({ title, description: "A place with guests", price: 2000, location: "Udaipur", country: "India", lat: 24.58, lng: 73.68, guests: 4, owner: who.u._id, approval: "approved", ...more });
  if (guide) await guides.save(l, V.stayGuide.validate(guide).value);
  return l;
}
/** A paid stay that starts in `inDays` days (made in the database: these tests are about what is shown). */
async function stay(l, inDays, { nights = 2, who = guest, more = {} } = {}) {
  const checkIn = pricing.addDays(pricing.todayIST(), inDays), code = "STY-A" + String(++n).padStart(5, "0");
  const b = await Booking.create({ code, listing: l._id, guest: who.u._id, host: l.owner, guestName: "Guest", checkIn, checkOut: pricing.addDays(checkIn, nights), nights, guests: 1, pricePerNight: 2000, subtotal: 2000 * nights, serviceFee: 160 * nights, taxRate: .05, tax: 100 * nights, total: 2260 * nights,
    status: "confirmed", paymentStatus: "paid", snapshot: { title: l.title, location: l.location, country: l.country }, ...more });
  await Payment.create({ booking: b._id, user: who.u._id, provider: "sandbox", providerPaymentId: "pay_" + code, amount: b.total, status: "paid", test: true });
  return b;
}
const see = (who, b) => text(who.c.get("/bookings/" + b._id));
const pay = (c, id) => c.post(`/bookings/${id}/pay/sandbox`, { method: "card", number: "4111 1111 1111 1111", expiry: "12/34", cvv: "123", name: "Test" });
/** Books and pays on the site, like a guest does. Gives the id of the booking. */
async function book(who, l, from, nights = 2) {
  const r = await who.c.post(`/listings/${l._id}/book`, { checkIn: iso(from), checkOut: iso(from + nights), guests: "1" }), id = String(loc(r)).match(/\/bookings\/([a-f0-9]{24})\/checkout/)[1];
  return { id, pay: async () => { assert.equal((await pay(who.c, id)).status, 302); assert.equal((await Booking.findById(id)).status, "confirmed"); return id; } };
}

before(async () => {
  await main();
  await mongoose.connection.dropDatabase();
  await Promise.all([User, Listing, Booking, Payment, StayGuide, Notification, require("../Models/bookingNight.js")].map(m => m.init()));
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = "http://127.0.0.1:" + server.address().port;
  boss = await signup("aboss", { role: "admin" }); host = await signup("ahost"); other = await signup("aother"); guest = await signup("aguest"); guest2 = await signup("aguest2");
});
after(async () => {
  if (server) await new Promise((r) => server.close(r));
  await mongoose.connection.dropDatabase();
  await mongoose.connection.close();
});

describe("the host writes it", () => {
  it("only the owner gets in: nobody else can read, change or remove it, an admin neither", async () => {
    const l = await newPlace(host, "Owner House"), url = `/host/listings/${l._id}/check-in`, before = (await StayGuide.findById(l._id).select("+enc").lean()).enc;
    for (const [who, c] of [["a visitor", client()], ["another host", other.c], ["a guest", guest.c], ["an admin", boss.c]]) {
      for (const r of [await c.get(url), await c.post(url, { ...FULL, code: "9999" }), await c.post(url + "/remove")]) {
        if (who === "a visitor") assert.equal(loc(r), "/login"); else assert.equal(r.status, 403, who);
        clean(await r.text(), who);
      }
    }
    assert.equal((await StayGuide.findById(l._id).select("+enc").lean()).enc, before, "nothing changed");
    for (const id of ["nonsense", String(new mongoose.Types.ObjectId())]) for (const r of [await host.c.get(`/host/listings/${id}/check-in`), await host.c.post(`/host/listings/${id}/check-in`, FULL)]) assert.equal(r.status, 404);
  });

  it("a mistake saves nothing, and what was typed is still there", async () => {
    const l = await newPlace(host, "Typo House", { guide: null }), url = `/host/listings/${l._id}/check-in`;
    for (const [f, re] of [[{ ...FULL, address: "Udaipur" }, /at least 10 characters/], [{ ...FULL, map: "https://evil.example/maps" }, /not a Google Maps link/], [{ ...FULL, phone: "12345" }, /mobile number doesn&#39;t look right/], [{ ...FULL, wifiName: "" }, /Write the WiFi name too/], [{}, /Write the full address/]]) {
      const r = await host.c.post(url, f), html = await r.text(); assert.equal(r.status, 400); has(html, re); has(html, /Nothing is saved yet/);
      if (f.code) { has(html, /value="ZX-4821"/); has(html, /Blue gate, second floor<\/textarea>/); }
    }
    has(await text(host.c.post(url, { ...FULL, address: "x", way: "<script>alert(1)</script>" })), /&lt;script&gt;alert\(1\)/);
    assert.equal(await StayGuide.countDocuments({ _id: l._id }), 0);
  });

  it("is saved encrypted and apart from the listing; the host sees it again, with a preview", async () => {
    const l = await newPlace(host, "Secret House", { guide: null }); assert.equal(loc(await host.c.post(`/host/listings/${l._id}/check-in`, FULL)), `/host/listings/${l._id}/check-in`);
    const raw = JSON.stringify([await StayGuide.collection.findOne({ _id: l._id }), await Listing.collection.findOne({ _id: l._id })]);
    hasNot(raw, PLACE); hasNot(raw, CODES);
    const r = await host.c.get(`/host/listings/${l._id}/check-in`), html = await r.text();
    assert.equal(r.headers.get("cache-control"), "no-store");
    has(html, /House 77, Kingfisher Lane\nNear the Old Banyan\nUdaipur 313001<\/textarea>/); has(html, /name="code"[^>]*value="ZX-4821"/); has(html, /name="phone"[^>]*value="\+919876543210"/);
    has(html, /What your guest sees[\s\S]*ar-code">ZX-4821/); has(html, /Test mode[\s\S]*Please don&#39;t enter a real home address/);
    await StayGuide.collection.updateOne({ _id: l._id }, { $set: { enc: "broken" } });
    assert.equal((await host.c.get(`/host/listings/${l._id}/check-in`)).status, 200, "an unreadable one is an empty form, not an error");
    assert.equal(await guides.read(l._id), null);
  });
});

describe("who sees it, and from when", () => {
  it("the address from the moment the booking is paid, the codes later; email and ticket carry the address and never a code", async () => {
    const l = await newPlace(host, "Booking House"), b = await book(guest, l, 20); fresh();
    clean(await text(guest.c.get(`/bookings/${b.id}/checkout`)), "before paying"); clean(await text(guest.c.get("/bookings/" + b.id)), "before paying");
    await b.pay();
    const r = await guest.c.get("/bookings/" + b.id), html = await r.text();
    assert.equal(r.headers.get("cache-control"), "no-store", "the browser keeps no copy after logging out");
    has(html, /id="arrive"/); has(html, /House 77, Kingfisher Lane\nNear the Old Banyan/); has(html, /href="https:\/\/maps\.app\.goo\.gl\/Banyan77"/); has(html, /Open in Google Maps/); hasNot(html, CODES);
    const opens = new Date(pricing.checkInMoment(pricing.addDays(pricing.todayIST(), 20)) - 2 * DAY).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
    has(html, new RegExp(`From [^<]*${opens}[^<]*</b>Door code · How to get in · WiFi · Phone number`));
    const [mail] = mails(guest, /confirmed/i), pages = sent.html.filter(h => h.includes(LINE));
    assert.equal(pages.length, 1); for (const body of [mail.text, ...pages]) { assert.ok(body.includes(LINE)); has(body, /appear on your booking page 2 days before check-in/); }
    for (const body of [...outbox.filter(m => m !== mail).map(m => m.text), ...sent.html.filter(h => h !== pages[0])]) clean(body, "the host's email");
    assert.equal(sent.tickets.length, 1, "in the email"); assert.equal((await guest.c.get(`/bookings/${b.id}/slip.pdf`)).status, 200); assert.equal(sent.tickets.length, 2, "and as a download");
    for (const t of sent.tickets) has(t, /ADDRESS[\s\S]*Kingfisher Lane/); for (const s of [mail.text, ...sent.html, ...sent.tickets]) hasNot(s, CODES);
    has(await text(guest.c.get("/trips")), /Address and check-in details inside/);
  });

  it("the codes from two days before check-in, when a cancelled booking gets no money back", async () => {
    const l = await newPlace(host, "Key House"), b = await stay(l, 30), opens = new Date(+pricing.checkInMoment(b.checkIn) - 2 * DAY);
    const at = (ms) => guides.forBooking(b, "guest", new Date(+opens + ms));
    const shut = await at(0), open = await at(1);
    assert.deepEqual([shut.open, shut.code, shut.wifi, shut.phone, shut.way, shut.address], [false, undefined, undefined, undefined, undefined, ADDRESS]); assert.equal(+shut.opensAt, +opens);
    assert.deepEqual([open.open, open.code, open.way, open.phone, open.wifi.name, open.wifi.password], [true, "ZX-4821", "Blue gate, second floor", "+919876543210", "KingfisherNet", "swim-with-ducks"]);
    for (const role of ["host", "admin"]) { const x = await guides.forBooking(b, role, new Date(+opens + 1)); assert.deepEqual(Object.keys(x).sort(), ["has", "kind", "more", "open", "opensAt"], role); assert.ok(Object.values(x.has).every(v => v === true)); clean(JSON.stringify(x), role); }
    has(open.wifi.qr, /^data:image\/png;base64,/);
    const last = new Date(+b.checkOut + 24 * 3600000 - 5.5 * 3600000);   // the end of the checkout day in India
    assert.equal((await guides.forBooking(b, "guest", new Date(+last - 1))).code, "ZX-4821"); assert.equal(await guides.forBooking(b, "guest", last), null);

    const now = await stay(l, 1), html = await see(guest, now);
    has(html, /ar-code">ZX-4821/); has(html, /Blue gate, second floor/); has(html, /href="tel:\+919876543210"/); has(html, /swim-with-ducks/); has(html, /<img src="data:image\/png;base64/); hasNot(html, /fa-lock/);
  });

  it("gone as soon as the booking is cancelled, and after the stay", async () => {
    const l = await newPlace(host, "Gone House"), b = await stay(l, 1);
    has(await see(guest, b), PLACE); await guest.c.post(`/bookings/${b._id}/cancel`, {}); clean(await see(guest, b), "cancelled by the guest"); assert.equal((await Booking.findById(b._id)).cancel.refundPercent, 0);
    const b2 = await stay(l, 1, { more: { code: "STY-AHOST1" } }); await host.c.post(`/bookings/${b2._id}/cancel`, {}); clean(await see(guest, b2), "cancelled by the host");
    for (const more of [{ status: "expired", paymentStatus: "unpaid" }, { status: "pending_payment", paymentStatus: "unpaid", holdExpiresAt: new Date(Date.now() + 9 * MIN) }]) clean(await see(guest, await stay(l, 1, { more })), more.status);
    clean(await see(guest, await stay(l, -5)), "over"); has(await see(guest, await stay(l, -2)), /ZX-4821/, "the day of checkout");
  });

  it("nobody else: not on the listing, not in a search, not for a stranger; host and admin see no codes on a booking", async () => {
    const l = await newPlace(host, "Quiet House"), b = await stay(l, 1); await newPlace(other, "Far House");
    for (const [who, c] of [["a visitor", client()], ["the guest", guest.c], ["the host", host.c], ["an admin", boss.c]])
      for (const p of [`/listings/${l._id}`, "/listings?q=Quiet", "/listings", "/", "/api/suggest?q=Kingfisher", `/listings/${l._id}/quote?checkIn=${iso(40)}&checkOut=${iso(42)}&guests=1`, `/listings/${l._id}/availability`, `/verify/${b.code}`, "/trips", "/host", "/inbox", "/notifications", `/listings/${l._id}/edit`, "/admin", "/admin/bookings.csv", `/bookings/${b._id}/invoice.pdf`]) {
        const r = await c.get(p), body = Buffer.from(await r.arrayBuffer()); clean(p.endsWith(".pdf") ? pdfText(body) : body.toString(), `${p} for ${who}`);
      }
    for (const c of [other.c, guest2.c]) { const r = await c.get("/bookings/" + b._id); assert.equal(r.status, 404); clean(await r.text()); assert.equal((await c.get(`/bookings/${b._id}/slip.pdf`)).status, 404); }
    assert.equal(loc(await client().get("/bookings/" + b._id)), "/login");

    const h = await see(host, b), a = await see(boss, b); clean(h, "the host's view"); clean(a, "the admin's view");
    has(h, /Your guest sees the address\.[\s\S]*Your guest also sees:[\s\S]*Door code/); has(h, new RegExp(`href="/host/listings/${l._id}/check-in"`)); has(await see(host, await stay(l, 9)), /From [^<]*: Door code/);
    has(a, /Only the guest can see it/); hasNot(a, /\/check-in"/);
    clean(pdfText(Buffer.from(await (await boss.c.get(`/bookings/${b._id}/slip.pdf`)).arrayBuffer())), "the admin's copy of the ticket");
    has(await text(boss.c.get(`/listings/${l._id}`)), /You get the exact address when your booking is confirmed/);
  });
});

describe("telling people", () => {
  it("no address yet: guest and host both know, and the guest hears when it comes", async () => {
    const l = await newPlace(host, "Empty House", { guide: null }), b = await book(guest, l, 30); fresh();
    has(await text(host.c.get(`/listings/${l._id}`)), /Next step: the exact address/); hasNot(await text(guest.c.get(`/listings/${l._id}`)), /Next step/); hasNot(await text(host.c.get("/host")), /hd-addr/);
    await b.pay();
    const [gm] = mails(guest, /confirmed/i), [hm] = mails(host, /booking/i), url = `/host/listings/${l._id}/check-in`;
    for (const body of [gm.text, sent.html.join()]) has(body, /added the exact address yet\. It appears on your booking page/); for (const body of [hm.text, sent.html.join()]) assert.ok(body.includes(url));
    assert.equal(sent.tickets.length, 1); hasNot(sent.tickets[0], /ADDRESS/);
    const [ask] = await bells(host, "Add the address for your guest"); assert.equal(ask.link, url);
    has(await text(guest.c.get("/bookings/" + b.id)), /Your host hasn&#39;t added the exact address yet[\s\S]*href="#chat">Write to your host/); has(await text(host.c.get("/bookings/" + b.id)), /Your guest can&#39;t see the exact address yet[\s\S]*Add the address/); has(await text(boss.c.get("/bookings/" + b.id)), /The host hasn&#39;t added the exact address yet/);
    const chips = (html) => (html.match(/No address yet/g) || []).length, dash = await text(host.c.get("/host")), open = chips(dash); has(dash, /1 guest can&#39;t see your exact address yet[\s\S]*Empty House/); assert.ok(open > 0);

    fresh(); await host.c.post(url, FULL);
    has(await text(host.c.get(url)), /Saved\. We told 1 guest with a booking\./);
    const [note] = await bells(guest, "The address of your stay is here"), [m] = mails(guest, /address of your stay is here: Empty House/);
    assert.equal(note.link, `/bookings/${b.id}#arrive`); assert.ok(m.text.includes(`/bookings/${b.id}#arrive`)); for (const s of [note.title, note.body, m.subject, m.text, ...sent.html]) clean(s, "the news"); has(sent.html.join(), /Open your booking/);
    assert.equal(outbox.length, 1, "only the guest"); has(await text(guest.c.get("/bookings/" + b.id)), PLACE);
    const after = await text(host.c.get("/host")); hasNot(after, /hd-addr/); assert.equal(chips(after), open - 1); hasNot(await text(host.c.get(`/listings/${l._id}`)), /Next step/);
  });

  it("a change: only the guests it matters to, once; the same text again tells nobody", async () => {
    const l = await newPlace(host, "Change House"), soon = await stay(l, 1), later = await stay(l, 25, { who: guest2 }), twice = await stay(l, 40, { who: guest2 });
    await stay(l, -9); await stay(l, 60, { more: { status: "cancelled" } });
    fresh(); await Notification.deleteMany({}); const start = Date.now(), save = async (more, min) => (await guides.save(l, { ...FULL, phone: "+919876543210", ...more }, new Date(start + min * MIN)));
    assert.deepEqual(await save({}, 0), { changed: false, told: 0 }); assert.equal(outbox.length, 0);

    assert.deepEqual(await save({ code: "ZX-5000" }, 1), { changed: true, told: 1 }, "the door code: only the guest who can see it");
    assert.deepEqual(outbox.map(m => m.to), ["aguest@example.com"]); has(outbox[0].subject, /^New check-in details: Change House/); assert.equal((await bells(guest, "New check-in details")).length, 1); hasNot(JSON.stringify([outbox, sent, await bells(guest, "New check-in details")]), /ZX-5000/);
    has(await see(guest, soon), /ZX-5000/); hasNot(await see(guest2, later), /ZX-5000/);

    outbox.length = 0; const moved = { address: "House 78, Kingfisher Lane, Udaipur", code: "ZX-5000" };
    assert.deepEqual(await save(moved, 2), { changed: true, told: 2 }, "the address: two guests, three bookings");
    assert.deepEqual(outbox.map(m => m.to + " " + m.subject.split(":")[0]).sort(), ["aguest2@example.com The address of your stay changed", "aguest2@example.com The address of your stay changed", "aguest@example.com The address of your stay changed"]);
    assert.deepEqual((await bells(guest2, "The address of your stay changed")).map(x => x.link).sort(), [later, twice].map(b => `/bookings/${b._id}#arrive`).sort());

    outbox.length = 0; await save({ ...moved, address: "House 79, Kingfisher Lane, Udaipur" }, 5); assert.equal(outbox.length, 0, "no second email within ten minutes"); assert.equal((await bells(guest2, "The address of your stay changed")).length, 4, "but the bell rings");
    await save({ ...moved, address: "House 80, Kingfisher Lane, Udaipur" }, 16); assert.equal(outbox.length, 3);
  });

  it("a double click is one message", async () => {
    const l = await newPlace(host, "Double House", { guide: null }); await stay(l, 12); outbox.length = 0;
    await Promise.all([1, 2, 3].map(() => host.c.post(`/host/listings/${l._id}/check-in`, FULL)));
    assert.equal(await StayGuide.countDocuments({ _id: l._id }), 1); assert.equal(outbox.length, 1);
    assert.equal(await Notification.countDocuments({ user: guest.u._id, body: /address/, createdAt: { $gt: new Date(Date.now() - MIN) }, link: { $in: (await Booking.find({ listing: l._id })).map(b => `/bookings/${b._id}#arrive`) } }), 1);
  });

  it("the day before: the address in the email, or a push to the host when it is missing", async () => {
    await Booking.deleteMany({}); const l = await newPlace(host, "Ready House"), no = await newPlace(other, "Forgotten House", { guide: null }); await stay(l, 1); const b = await stay(no, 1, { who: guest2 });
    fresh(); await Notification.deleteMany({}); assert.equal(await alerts.checkinReminders(), 2);
    const [g] = mails(guest, /tomorrow/i), [g2] = mails(guest2, /tomorrow/i), [h] = mails(host, /tomorrow/i), [h2] = mails(other, /tomorrow/i);
    const pages = sent.html.filter(s => s.includes(LINE)); assert.equal(pages.length, 1, "only in the guest's email");
    for (const s of [g.text, pages[0]]) { assert.ok(s.includes(LINE)); has(s, /door code and the WiFi are on your booking page/); } for (const s of [g2.text, sent.html.join()]) has(s, /Please ask them now/);
    hasNot(g.text + sent.html.join(), CODES); clean(h.text, "the host's reminder"); hasNot(h.text, /\/check-in/); for (const s of [h2.text, sent.html.join()]) assert.ok(s.includes(`/host/listings/${no._id}/check-in`));
    has((await bells(guest, "Your trip starts tomorrow"))[0].body, /on your booking page/); has((await bells(guest2, "Your trip starts tomorrow"))[0].body, /still missing/); has((await bells(other, "Add the address for your guest"))[0].body, /arrives tomorrow/); assert.equal((await bells(host, "Add the address for your guest")).length, 0);
    await Booking.updateOne({ _id: b._id }, { $unset: { remindedAt: 1 } }); await alerts.checkinReminders(); assert.equal((await bells(guest2, "Your trip starts tomorrow")).length, 1, "the bell rings once");
  });
});

describe("a sample stay", () => {
  it("shows made-up details, says so, and never puts them in an email or on a ticket", async () => {
    const l = await newPlace(host, "Sample House", { more: { demo: true }, guide: null }); fresh(); await Notification.deleteMany({});
    const id = await (await book(guest, l, 1)).pay(), html = await text(guest.c.get("/bookings/" + id));
    has(html, /chip warn">Sample/); has(html, /these details are made up/); has(html, /House 12, Example Road \(sample address\)/); has(html, /ar-code">1234/); hasNot(html, /google\.com\/maps/);
    assert.ok(outbox.length >= 2 && sent.tickets.length === 1); for (const s of [...outbox.map(m => m.text), ...sent.html]) hasNot(s, /Example Road|added the exact|see the exact/); hasNot(sent.tickets[0], /ADDRESS|Example Road/);
    assert.equal((await bells(host, "Add the address for your guest")).length, 0);
    has(await text(host.c.get("/bookings/" + id)), /This is a sample listing/); hasNot(await text(host.c.get("/host")), /Sample House[\s\S]{0,600}No address yet/); has(await text(guest.c.get(`/listings/${l._id}`)), /This is a sample stay, so there is no real address/);
    await host.c.post(`/host/listings/${l._id}/check-in`, FULL); const own = await text(guest.c.get("/bookings/" + id)); has(own, PLACE); hasNot(own, /Example Road|made up/);
  });
});

describe("house rules", () => {
  it("on the listing, when paying and on the booking, which keeps the rules the guest agreed to", async () => {
    const l = await newPlace(host, "Rules House"), edit = async (more) => {
      const f = new FormData(); Object.entries({ title: "Rules House", description: "A place with guests", price: "2000", location: "Udaipur", country: "India", guests: "4" }).forEach(([k, v]) => f.append(`listing[${k}]`, v)); more.forEach(([k, v]) => f.append(k, v));
      return host.c.post(`/listings/${l._id}?_method=PUT`, f);
    };
    hasNot(await text(guest.c.get(`/listings/${l._id}`)), /<h4>House rules/);
    await edit([["listing[houseRules][]", "no_smoking"], ["listing[houseRules][]", "no_pets"], ["listing[amenities][]", "pets"], ["listing[amenities][]", "wifi"], ["listing[rulesNote]", "Shoes off <b>please</b>"]]);
    const x = await Listing.findById(l._id).lean(); assert.deepEqual([[...x.houseRules], [...x.amenities], x.rulesNote], [["no_smoking", "no_pets"], ["wifi"], "Shoes off <b>please</b>"]);
    has(await text(client().get(`/listings/${l._id}`)), /<h4>House rules<\/h4>[\s\S]*No smoking[\s\S]*No pets[\s\S]*Shoes off &lt;b&gt;please&lt;\/b&gt;/); has(await text(host.c.get(`/listings/${l._id}/edit`)), /value="no_pets" checked/);
    const b = await book(guest, l, 50); has(await text(guest.c.get(`/bookings/${b.id}/checkout`)), /House rules[\s\S]*No smoking[\s\S]*Shoes off[\s\S]*By paying, you agree to follow them/); await b.pay();

    await edit([["listing[houseRules][]", "veg_only"]]); assert.deepEqual([...(await Listing.findById(l._id)).houseRules], ["veg_only"]);
    for (const who of [guest, host, boss]) { const html = await text(who.c.get("/bookings/" + b.id)); has(html, /id="arrive"[\s\S]*House rules[\s\S]*No smoking[\s\S]*No pets[\s\S]*Shoes off/); hasNot(html, /Vegetarian/); }
    await edit([["listing[houseRules][]", "no_fun"]]); assert.deepEqual([...(await Listing.findById(l._id)).houseRules], ["veg_only"], "an unknown rule is refused");
    await edit([]); assert.deepEqual([...(await Listing.findById(l._id)).houseRules], [], "all boxes off");
  });
});

describe("taking it away", () => {
  it("the host removes it; a deleted listing or account leaves nothing behind", async () => {
    const l = await newPlace(host, "Leaving House"), b = await stay(l, 1), left = (x) => StayGuide.countDocuments({ _id: x._id });
    assert.equal(loc(await host.c.post(`/host/listings/${l._id}/check-in/remove`)), `/host/listings/${l._id}/check-in`); assert.equal(await left(l), 0);
    const html = await see(guest, b); clean(html, "after removing"); has(html, /hasn&#39;t added the exact address yet/); has(await text(host.c.get(`/host/listings/${l._id}/check-in`)), /details are removed/);
    await host.c.post(`/host/listings/${l._id}/check-in/remove`); assert.equal(await left(l), 0, "twice is fine");

    const gone = await newPlace(host, "Deleted House"); assert.equal(await left(gone), 1); await host.c.post(`/listings/${gone._id}?_method=DELETE`); assert.equal(await Listing.countDocuments({ _id: gone._id }), 0); assert.equal(await left(gone), 0);
    const leaver = await signup("aleaver"), last = await newPlace(leaver, "Last House"); assert.equal((await accounts.remove(await User.findById(leaver.u._id))).ok, true); assert.equal(await left(last), 0);
  });
});

describe("in Hindi", () => {
  it("the booking page, the host's page and its messages", async () => {
    const l = await newPlace(host, "Hindi House"), b = await stay(l, 1), far = await stay(l, 30), empty = await newPlace(host, "Khali House", { guide: null }), b2 = await stay(empty, 2);
    for (const who of [guest, host]) await who.c.post("/lang", { lang: "hi", next: "/" });
    const g = await see(guest, b); has(g, /पता और चेक-इन/); has(g, /दरवाज़े का कोड/); hasNot(g, /Address and check-in|Door code|How to get in|Copy</); hasNot(await see(guest, far), /From [^<]*<|Door code/); hasNot(await see(guest, b2), /hasn&#39;t added/);
    const url = `/host/listings/${l._id}/check-in`, h = await text(host.c.get(url)); hasNot(h, /Exact address|Who sees this|What your guest sees|Google Maps link \(optional\)/); hasNot(await see(host, b), /Your guest sees the address/);
    const bad = await text(host.c.post(url, { ...FULL, phone: "12345" })); hasNot(bad, /doesn&#39;t look right|Nothing is saved/);
    await host.c.post(url, { ...FULL, address: "House 90, Kingfisher Lane, Udaipur" }); hasNot(await text(host.c.get(url)), /We told|Saved\./);
    hasNot(await text(guest.c.get("/notifications")), /The address of your stay changed|your host changed/);
    for (const who of [guest, host]) await who.c.post("/lang", { lang: "en", next: "/" });
  });
});
