// Integration tests for host payouts (services/payouts.js): what is ready, bank details, paying once, test and real money apart.
// Run: npm run test:int (MongoDB running; its own database, never real data). Stayora never moves money for a payout, so nothing here could.
process.env.NODE_ENV = "test";
process.env.SESSION_STORE = "memory";
process.env.ADMIN_MFA = "off";
process.env.AUTH_RATE_LIMIT = "1000";
process.env.SESSION_SECRET = "test-secret";
process.env.MONGO_URL = process.env.MONGO_URL_TEST_PAYOUTS || "mongodb://127.0.0.1:27017/stayora_test_payouts";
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
const Payment = require("../Models/payment.js");
const Payout = require("../Models/payout.js");
const Notification = require("../Models/notification.js");
const SecurityEvent = require("../Models/securityEvent.js");
const SupportTicket = require("../Models/supportTicket.js");
const pricing = require("../utils/pricing.js");
const payouts = require("../services/payouts.js");
const { hostShare } = require("../services/hostMoney.js");
const accounts = require("../services/accountDelete.js");
const { outbox } = require("../utils/mailer.js");

let server, base;
function client() {
  const jar = {};
  const req = async (method, path, form) => {
    const h = { cookie: Object.entries(jar).map(([k, v]) => k + "=" + v).join("; ") };
    let body;
    if (form) { h["content-type"] = "application/x-www-form-urlencoded"; body = new URLSearchParams(form); }
    const r = await fetch(base + path, { method, redirect: "manual", headers: h, body });
    r.headers.getSetCookie().forEach((c) => { const [kv] = c.split(";"), i = kv.indexOf("="); jar[kv.slice(0, i)] = kv.slice(i + 1); });
    return r;
  };
  return { get: (p) => req("GET", p), post: (p, f = {}) => req("POST", p, f) };
}
const PASSWORD = "Blue-Train-7pm!";
const loc = (r) => r.headers.get("location");
const text = async (p) => (await p).text();
const has = (html, re) => assert.ok(re.test(html), `the page has no ${re}`), hasNot = (html, re) => assert.ok(!re.test(html), `the page has ${re}`);
const no = (p) => p.then(() => null, (e) => { assert.ok(e.statusCode < 500, e.stack); return e.message; });
const signup = async (name, set = {}) => {
  const c = client();
  await c.post("/signup", { username: name, email: name + "@example.com", password: PASSWORD });
  await User.updateOne({ username: name }, { emailVerified: true, ...set });
  if (set.role) await c.post("/login", { username: name, password: PASSWORD });
  return { c, u: await User.findOne({ username: name }) };
};
const mails = (name, re) => outbox.filter(m => m.to === name + "@example.com" && re.test(m.subject));
const bell = (u, title) => Notification.countDocuments({ user: u._id, title });
const DAY = 86400000;

let boss, boss2, guest, n = 0;
/** A host with one place. details: the UPI ID is saved two days ago (so real money doesn't wait). */
async function newHost(name, { details = true } = {}) {
  const { c, u } = await signup(name);
  const place = await Listing.create({ title: `House of ${name}`, description: "A place with guests", price: 2000, location: "Pune", country: "India", guests: 4, owner: u._id, approval: "approved" });
  if (details) { await payouts.saveDetails(u, { method: "upi", name: "Test Host", upi: name + "@okaxis" }); await User.updateOne({ _id: u._id }, { "payout.at": new Date(Date.now() - 2 * DAY) }); }
  return { c, u, place, name };
}
/** A paid stay that ended `ago` days ago (below 0: still to come). more: booking fields; pay: payment fields. */
async function stay(h, ago, { nights = 2, more = {}, pay = {} } = {}) {
  const checkOut = pricing.addDays(pricing.todayIST(), -ago), checkIn = pricing.addDays(checkOut, -nights), subtotal = 2000 * nights, code = "STY-P" + String(++n).padStart(5, "0");
  const b = await Booking.create({ code, listing: h.place._id, guest: guest.u._id, host: h.u._id, guestName: "Guest", checkIn, checkOut, nights, guests: 1, pricePerNight: 2000, subtotal, serviceFee: 160 * nights, taxRate: .05, tax: 100 * nights, total: 2260 * nights,
    status: "confirmed", paymentStatus: "paid", snapshot: { title: h.place.title }, ...more });
  const p = await Payment.create({ booking: b._id, user: guest.u._id, provider: "sandbox", providerPaymentId: "pay_" + code, amount: b.total, status: "paid", test: true, ...pay });
  await Booking.updateOne({ _id: b._id }, { payment: p._id });
  return b;
}
const REAL = { pay: { test: false, provider: "razorpay" } };
const late = (percent) => ({ status: "cancelled", paymentStatus: percent ? "partially_refunded" : "paid", cancel: { at: new Date(), byRole: "guest", refundPercent: percent } });
const startFor = (h, test = true, admin = boss.u) => payouts.start({ hostId: h.u._id, test, admin });
/** Everything the host ever earned is in exactly one place: still to come, ready, being checked, on its way, or sent. */
async function adds(h) {
  const list = await Booking.find({ host: h.u._id }).lean(), m = await payouts.forHost(h.u._id), side = (x) => x.ready + x.check + x.soon + x.open + x.sent;
  assert.equal(side(m.real) + side(m.test), list.reduce((x, b) => x + hostShare(b), 0), "every rupee is somewhere, once");
  const live = await Payout.find({ host: h.u._id, status: { $in: ["open", "sent"] } }).lean(), ids = live.flatMap(p => p.stays.map(s => String(s.booking)));
  assert.equal(new Set(ids).size, ids.length, "no stay is paid twice");
  for (const p of live) assert.equal(p.amount, p.stays.reduce((x, s) => x + s.amount, 0));
  return m;
}

before(async () => {
  await main();
  await mongoose.connection.dropDatabase();
  await Promise.all([User, Listing, Booking, Payment, Payout, Notification, SecurityEvent].map(m => m.init()));
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = "http://127.0.0.1:" + server.address().port;
  boss = await signup("pboss", { role: "admin" }); boss2 = await signup("pboss2", { role: "admin", adminRole: "finance" }); guest = await signup("pguest");
});
after(async () => {
  if (server) await new Promise((r) => server.close(r));
  await mongoose.connection.dropDatabase();
  await mongoose.connection.close();
});

describe("what a host is owed", () => {
  it("a stay is ready the day after its checkout, and only the host's share of it", async () => {
    const h = await newHost("hready");
    await stay(h, 1); await stay(h, 0, { nights: 1 }); await stay(h, -5, { nights: 3 });                       // over; leaves today; still to come
    await stay(h, 4, { more: late(50) }); await stay(h, 9, { more: late(0) });                                 // cancelled late by the guest: half, all
    await stay(h, 3, { more: { status: "cancelled", paymentStatus: "refunded", cancel: { at: new Date(), byRole: "host", refundPercent: 100 } } });
    await stay(h, 3, { more: { status: "expired", paymentStatus: "unpaid" } }); await stay(h, 2, { more: late(100) });
    const m = await adds(h);
    assert.equal(m.hasReal, false); assert.equal(m.test.ready, 4000 + 2000 + 4000); assert.equal(m.test.stays.length, 3); assert.equal(m.test.soon, 2000 + 6000);
    const page = await text(h.c.get("/host/payouts"));
    has(page, /Ready for you<\/span><b>₹10,000<\/b><small>3 stays/); has(page, /Still to come<\/span><b>₹8,000/); has(page, /no real money is sent/); has(page, /UPI ID hr•••@okaxis/); hasNot(page, /hready@okaxis/);
    has(await text(h.c.get("/host")), /₹10,000 is ready for you[\s\S]*See payouts/);
    const row = (await payouts.waiting()).find(r => String(r.hostId) === String(h.u._id)); assert.deepEqual([row.amount, row.stays, row.test, row.check], [10000, 3, true, false]);
  });

  it("a host with no stays sees a calm page, and nobody sees somebody else's money", async () => {
    const h = await newHost("hnew", { details: false });
    const page = await text(h.c.get("/host/payouts")); has(page, /Nothing is waiting/); has(page, /No payouts yet/); hasNot(page, /House of/); hasNot(await text(h.c.get("/host")), /po-card/);
    assert.equal(loc(await client().get("/host/payouts")), "/login"); assert.equal(loc(await client().get("/admin/payouts")), "/login");
  });
});

describe("bank details", () => {
  const good = { method: "bank", name: "Asha Rao", account: "1234 5678 9012", account2: "123456789012", ifsc: "hdfc0001234" };
  it("checked, saved encrypted, and only the last digits are ever shown", async () => {
    const h = await newHost("hbank", { details: false }), save = (f) => h.c.post("/host/payouts/details", f), raw = () => User.collection.findOne({ _id: h.u._id });
    const wrong = [[{ ...good, account2: "123456789013" }, /two account numbers are not the same/], [{ ...good, ifsc: "HDFC1001234" }, /IFSC code doesn&#39;t look right/], [{ ...good, account: "12345", account2: "12345" }, /9 to 18 digits/], [{ ...good, name: "" }, /account holder&#39;s name/],
      [{ method: "upi", name: "Asha Rao", upi: "asha.okaxis" }, /UPI ID doesn&#39;t look right/], [{ method: "upi", name: "Asha Rao" }, /Enter your UPI ID/], [{ ...good, method: "cash" }, /Choose UPI or bank account/], [{}, /Choose UPI or bank account/], [{ ...good, name: "<script>" }, /as the bank knows it/]];
    for (const [f, re] of wrong) { assert.equal(loc(await save(f)), "/host/payouts#details"); has(await text(h.c.get("/host/payouts")), re); }
    assert.equal((await raw()).payout, undefined, "nothing was saved");

    outbox.length = 0; await save(good); const u = await raw();
    assert.deepEqual([u.payout.method, u.payout.name, u.payout.hint], ["bank", "Asha Rao", "••••9012"]);
    assert.ok(!JSON.stringify(u).includes("123456789012") && !/hdfc0001234/i.test(JSON.stringify(u)), "the number is not readable in the database");
    assert.deepEqual(payouts.open(u.payout.enc), { account: "123456789012", ifsc: "HDFC0001234" });
    const page = await text(h.c.get("/host/payouts")); has(page, /Saved\. We send your money to your bank account ••••9012/); hasNot(page, /123456789012|HDFC0001234(?!")/);
    assert.equal(mails("hbank", /bank details for your payouts were added/).length, 1); assert.ok(!JSON.stringify(outbox).includes("123456789012"), "nor in an email");

    await save({ method: "upi", name: "Asha Rao", upi: " Asha.Rao@OKAXIS " }); assert.deepEqual(payouts.open((await raw()).payout.enc), { upi: "asha.rao@okaxis" }); assert.equal((await raw()).payout.hint, "as•••@okaxis");
    assert.equal(mails("hbank", /were changed/).length, 1); assert.equal(await SecurityEvent.countDocuments({ user: h.u._id, type: "payout_details" }), 2);
    assert.ok(!("enc" in ((await User.findById(h.u._id)).toObject().payout)), "the encrypted part is not loaded with the user");
    await h.c.post("/host/payouts/details/remove"); assert.equal((await raw()).payout, undefined); assert.equal(mails("hbank", /were removed/).length, 1);
  });

  it("an old session has to log in again first", async () => {
    const h = await newHost("hold"), now = Date.now; let r;
    try { Date.now = () => now() + 40 * 60000; has(await text(h.c.get("/host/payouts")), /You logged in a while ago/); r = await h.c.post("/host/payouts/details", good); } finally { Date.now = now; }
    assert.equal(loc(r), "/login"); assert.equal((await User.findById(h.u._id)).payout.hint, "ho•••@okaxis", "not changed");
  });
});

describe("paying", () => {
  it("through the pages: start, send, and the host is told once", async () => {
    const h = await newHost("hpay"), a = await stay(h, 3), b = await stay(h, 2, { nights: 1 }); await stay(h, -3);
    const list = await text(boss.c.get("/admin/payouts")); has(list, /₹6,000<\/b> <span class="chip warn">Test<\/span> <span><b>hpay/); has(list, /bank or UPI app/); has(await text(boss.c.get("/admin")), /href="\/admin\/payouts"/);
    const r = await boss.c.post("/admin/payouts/start", { host: String(h.u._id), kind: "test" }), p = await Payout.findOne({ host: h.u._id }).lean();
    assert.equal(loc(r), "/admin/payouts#" + p.code); assert.deepEqual([p.status, p.amount, p.test, p.stays.length, p.startedName], ["open", 6000, true, 2, "pboss"]);
    const page = await text(boss.c.get("/admin/payouts")); has(page, /test payout, so don&#39;t send any real money/); has(page, /hpay@okaxis/); has(page, /Mark test payout as sent/); has(page, new RegExp(a.code));
    has(await text(h.c.get("/host/payouts")), /On its way<\/span><b>₹6,000/); has(await text(h.c.get(`/bookings/${a._id}`)), /on its way to you/); await adds(h);

    outbox.length = 0; await boss.c.post(`/admin/payouts/${p._id}/sent`); const s = await Payout.findById(p._id).select("+to.enc").lean();
    assert.deepEqual([s.status, s.reference, s.sentName, s.to.enc, s.to.hint], ["sent", "TEST-" + p.code, "pboss", undefined, "hp•••@okaxis"]);
    await boss.c.post(`/admin/payouts/${p._id}/sent`); has(await text(boss.c.get("/admin/payouts")), /Someone has already done this/); hasNot(await text(boss.c.get("/admin/payouts")), /hpay@okaxis/);
    assert.equal(await bell(h.u, "Test payout recorded"), 1); const mail = mails("hpay", /Test payout recorded/); assert.equal(mail.length, 1); assert.match(mail[0].text, /no real money was sent[\s\S]*₹6,000/);
    const m = await adds(h); assert.deepEqual([m.test.ready, m.test.open, m.test.sent, m.test.soon], [0, 0, 6000, 4000]);
    const mine = await text(h.c.get("/host/payouts")); has(mine, new RegExp("TEST-" + p.code)); has(mine, /Sent so far<\/span><b>₹6,000/); has(await text(h.c.get(`/bookings/${b._id}`)), new RegExp("test payout " + p.code)); hasNot(await text(guest.c.get(`/bookings/${b._id}`)), /payout/i);
    const csv = (await text(h.c.get("/host/bookings.csv"))).split(/\r?\n/); assert.match(csv[0], /"Payout","Sent on"$/); assert.match(csv.find(l => l.includes(a.code)), new RegExp(`"${p.code} \\(test\\)","${pricing.toISO(pricing.todayIST())}"$`));
    const all = await text(boss2.c.get("/admin/payouts.csv")); assert.match(all, new RegExp(`"${p.code}","no \\(test\\)","hpay","6000"`));
  });

  it("only finance and super admins", async () => {
    const h = await newHost("hwho"); await stay(h, 3); const p = await startFor(h);
    const [ops, sup] = await Promise.all([signup("pops", { role: "admin", adminRole: "operations" }), signup("psup", { role: "admin", adminRole: "support" })]);
    for (const c of [ops.c, sup.c, h.c]) {
      assert.equal((await c.get("/admin/payouts")).status, 403); assert.equal((await c.get("/admin/payouts.csv")).status, 403);
      for (const x of ["start", "ask", `${p._id}/sent`, `${p._id}/cancel`, `${p._id}/returned`]) assert.equal((await c.post("/admin/payouts/" + x, { host: String(h.u._id), kind: "test", note: "hello there" })).status, 403);
    }
    hasNot(await text(ops.c.get("/admin")), /admin\/payouts/); assert.equal((await Payout.findById(p._id)).status, "open"); assert.equal((await boss2.c.get("/admin/payouts")).status, 200);
    for (const x of ["nonsense/sent", "64b000000000000000000000/sent", "start"]) { assert.equal(loc(await boss.c.post("/admin/payouts/" + x, { kind: "test" })), "/admin/payouts"); has(await text(boss.c.get("/admin/payouts")), /not found/); }
  });

  it("an admin with an old login can't pay, and doesn't see full bank details", async () => {
    const h = await newHost("hstale"); await stay(h, 3); const p = await startFor(h), { c } = await signup("pstale", { role: "admin" }), now = Date.now; let r;
    try { Date.now = () => now() + 40 * 60000; const page = await text(c.get("/admin/payouts")); has(page, /Log in again to see the full bank details/); hasNot(page, /hstale@okaxis/); has(page, /hs•••@okaxis/); r = await c.post(`/admin/payouts/${p._id}/sent`); } finally { Date.now = now; }
    assert.equal(loc(r), "/login"); assert.equal((await Payout.findById(p._id)).status, "open");
  });

  it("two admins at once pay a stay once", async () => {
    for (let i = 0; i < 6; i++) {
      const h = await newHost("hrace" + i); await stay(h, 3); await stay(h, 4);
      const got = await Promise.allSettled([startFor(h), startFor(h, true, boss2.u), startFor(h)]), won = got.filter(x => x.status === "fulfilled");
      assert.equal(won.length, 1); for (const x of got) if (x.status === "rejected") assert.match(x.reason.message, /already been started|Nothing is ready/);
      const id = won[0].value._id, ends = await Promise.allSettled([payouts.sent({ id, admin: boss.u }), payouts.cancel({ id, admin: boss2.u }), payouts.sent({ id, admin: boss2.u })]);
      assert.equal(ends.filter(x => x.status === "fulfilled").length, 1, "one of them"); const m = await adds(h), p = await Payout.findById(id).lean();
      assert.deepEqual([m.test.ready, m.test.sent], p.status === "sent" ? [0, 8000] : [8000, 0]); assert.equal(await bell(h.u, "Test payout recorded"), p.status === "sent" ? 1 : 0);
    }
  });

  it("the database itself refuses a second payout for the same stay", async () => {
    const h = await newHost("hindex"), b = await stay(h, 3), p = await startFor(h), copy = { ...p.toObject(), _id: undefined, code: "PO-COPY" };
    await assert.rejects(Payout.create(copy), /E11000/); await payouts.sent({ id: p._id, admin: boss.u }); await assert.rejects(Payout.create({ ...copy, status: "sent" }), /E11000/); await assert.rejects(Payout.create({ ...copy, status: "open" }), /E11000/);
    assert.match(await no(startFor(h)), /Nothing is ready/); await stay(h, 2); const q = await startFor(h); assert.equal(q.stays.length, 1); assert.notEqual(String(q.stays[0].booking), String(b._id)); await adds(h);
  });

  it("cancelled: the stays are ready again, and the host hears nothing", async () => {
    const h = await newHost("hundo"); await stay(h, 3); const p = await startFor(h); outbox.length = 0;
    await boss2.c.post(`/admin/payouts/${p._id}/cancel`); const x = await Payout.findById(p._id).select("+to.enc").lean(); assert.deepEqual([x.status, x.closedName, x.to.enc], ["cancelled", "pboss2", undefined]);
    assert.equal((await adds(h)).test.ready, 4000); assert.equal(outbox.length, 0); hasNot(await text(h.c.get("/host/payouts")), new RegExp(p.code)); assert.equal((await startFor(h)).amount, 4000);
  });

  it("the bank sent it back: the host checks the details, then it is paid again, once", async () => {
    const h = await newHost("hback"); await stay(h, 3); const p = await startFor(h); await payouts.sent({ id: p._id, admin: boss.u }); outbox.length = 0;
    await boss.c.post(`/admin/payouts/${p._id}/returned`, { note: "no" }); has(await text(boss.c.get("/admin/payouts")), /at least 5 characters/); assert.equal((await Payout.findById(p._id)).status, "sent");
    await boss.c.post(`/admin/payouts/${p._id}/returned`, { note: "Account not found" }); assert.equal((await adds(h)).test.ready, 4000);
    assert.equal(await bell(h.u, "Your payout came back"), 1); assert.match(mails("hback", /came back/)[0].text, /₹4,000 back[\s\S]*UPI ID hb•••@okaxis/); has(await text(h.c.get("/host/payouts")), /The bank sent this back/);
    assert.match(await no(startFor(h)), /has to check the bank details first/); has(await text(boss.c.get("/admin/payouts")), /The bank sent the last payout back/);
    await h.c.post("/host/payouts/details", { method: "upi", name: "Test Host", upi: "hback2@okaxis" }); const q = await startFor(h); await payouts.sent({ id: q._id, admin: boss.u });
    assert.equal(await Payout.countDocuments({ host: h.u._id, status: "sent" }), 1); assert.equal((await adds(h)).test.sent, 4000);
  });

  it("no bank details: no payout, and the host is asked at most once a month", async () => {
    const h = await newHost("hask", { details: false }); await stay(h, 3); outbox.length = 0;
    assert.match(await no(startFor(h)), /hasn't said where to send the money/); has(await text(boss.c.get("/admin/payouts")), /hasn&#39;t said where to send the money yet[\s\S]*Ask the host/); has(await text(h.c.get("/host")), /₹4,000 is ready for you[\s\S]*Add bank details/);
    for (let i = 0; i < 3; i++) await boss.c.post("/admin/payouts/ask", { host: String(h.u._id) });
    has(await text(boss.c.get("/admin/payouts")), /already asked this month/); assert.equal(await bell(h.u, "Where should we send your money?"), 1); assert.equal(mails("hask", /Where should we send/).length, 1);
    await payouts.saveDetails(h.u, { method: "upi", name: "A B", upi: "ab@okaxis" }); await User.updateOne({ _id: h.u._id }, { "payout.enc": "v1:broken" }); assert.match(await no(startFor(h)), /can't be read any more/);
  });

  it("the admin is warned: new bank details, or an open support request about a stay", async () => {
    const h = await newHost("hwarn"), b = await stay(h, 3); await startFor(h); hasNot(await text(boss.c.get("/admin/payouts")), /changed the bank details after/);
    await payouts.saveDetails(h.u, { method: "upi", name: "Someone Else", upi: "thief@okaxis" }); const t = await SupportTicket.create({ user: guest.u._id, category: "safety", subject: "The stay was not safe", booking: b._id });
    const page = await text(boss.c.get("/admin/payouts")); has(page, /changed the bank details after this was started/); has(page, /hwarn@okaxis/); hasNot(page, /thief@okaxis/); has(page, new RegExp(t.ref)); await SupportTicket.updateOne({ _id: t._id }, { status: "resolved" }); hasNot(await text(boss.c.get("/admin/payouts")), new RegExp(t.ref));
  });
});

describe("real money", () => {
  it("never in one payout with test money, and never without the reference of the transfer", async () => {
    const h = await newHost("hreal"); await stay(h, 3, REAL); await stay(h, 4, { nights: 1, ...REAL }); await stay(h, 5, { nights: 3 }); await stay(h, 6, { more: { demo: true }, pay: { test: false } });      // a sample stay is never real
    await stay(h, 7, { more: late(50), pay: { ...REAL.pay, status: "partial_refund" } });
    let m = await adds(h); assert.deepEqual([m.real.ready, m.test.ready], [4000 + 2000 + 2000, 6000 + 4000]);
    const page = await text(h.c.get("/host/payouts")); has(page, /Ready for you<\/span><b>₹8,000/); has(page, /test payments \(no real money\): ₹10,000 ready/); hasNot(page, /Guests pay with test payments here/);
    const t = await startFor(h, true); assert.equal(t.amount, 10000); const p = await startFor(h, false); assert.deepEqual([p.amount, p.test, p.stays.length], [8000, false, 3]);
    const admin = await text(boss.c.get("/admin/payouts")); has(admin, /Real money/); has(admin, /I sent the money/); has(admin, /Reference of the transfer/);
    for (const [ref, re] of [["", /Write the reference of the transfer/], ["12", /6 to 40 letters and numbers/], ["<b>abcdef</b>", /6 to 40 letters and numbers/]]) { await boss.c.post(`/admin/payouts/${p._id}/sent`, { reference: ref }); has(await text(boss.c.get("/admin/payouts")), re); }
    assert.equal((await Payout.findById(p._id)).status, "open"); outbox.length = 0;
    await boss.c.post(`/admin/payouts/${p._id}/sent`, { reference: "utr 4455667788" }); assert.equal((await Payout.findById(p._id)).reference, "UTR 4455667788");
    assert.match(mails("hreal", /We sent you ₹8,000/)[0].text, /UPI ID hr•••@okaxis\nReference: UTR 4455667788/); assert.equal(await bell(h.u, "Payout sent"), 1); m = await adds(h); assert.deepEqual([m.real.sent, m.test.open], [8000, 10000]);

    const g = await newHost("hreal2"); await stay(g, 3, REAL); const q = await startFor(g, false);
    assert.match(await no(payouts.sent({ id: q._id, admin: boss.u, reference: "UTR 4455667788" })), /already on another payout/); assert.equal((await Payout.findById(q._id)).status, "open"); await payouts.sent({ id: q._id, admin: boss.u, reference: "UTR 999888777" });
  });

  it("waits a day after the bank details changed, and nobody pays themselves", async () => {
    const h = await newHost("hwait"); await stay(h, 3, REAL); await stay(h, 3);
    await payouts.saveDetails(h.u, { method: "upi", name: "New Name", upi: "new@okaxis" }); assert.match(await no(startFor(h, false)), /less than 24 hours ago/); assert.ok(await startFor(h, true), "a test payout doesn't wait");
    await User.updateOne({ _id: h.u._id }, { "payout.at": new Date(Date.now() - DAY - 1000) }); const p = await startFor(h, false);
    await User.updateOne({ _id: h.u._id }, { role: "admin" }); const me = await User.findById(h.u._id);
    assert.match(await no(payouts.sent({ id: p._id, admin: me, reference: "UTR111222333" })), /can't pay yourself/); await payouts.cancel({ id: p._id, admin: boss.u }); assert.match(await no(startFor(h, false, me)), /can't pay yourself/); assert.equal((await startFor(h, false)).amount, 4000);
  });

  it("a payment that needs a check is not paid out before it is solved", async () => {
    const h = await newHost("hcheck"), a = await stay(h, 3, REAL), b = await stay(h, 4, REAL); await stay(h, 5, REAL);
    await Payment.updateOne({ booking: a._id }, { "recon.state": "discrepancy" }); await Payment.updateOne({ booking: b._id }, { status: "refunded" });       // e.g. sent back in Razorpay's own dashboard
    let m = await adds(h); assert.deepEqual([m.real.ready, m.real.check], [4000, 8000]); has(await text(h.c.get("/host/payouts")), /₹8,000 waits while we check a payment/); has(await text(boss.c.get("/admin/payouts")), /These payments need a check first/);
    const p = await startFor(h, false); assert.equal(p.amount, 4000); await Payment.updateOne({ booking: a._id }, { "recon.state": "resolved" }); m = await adds(h); assert.deepEqual([m.real.ready, m.real.check, m.real.open], [4000, 4000, 4000]);
  });
});

describe("deleting a host's account", () => {
  it("not while real money or a started payout is open; afterwards the payouts stay without bank details", async () => {
    const h = await newHost("hleave"); await stay(h, 3); await stay(h, 4, REAL);
    const why = async () => (await accounts.blockers(await User.findById(h.u._id))).map(x => x.text).join();
    assert.match(await why(), /We still owe you ₹4,000/); const p = await startFor(h, false); assert.match(await why(), /A payout to you has been started/); await payouts.sent({ id: p._id, admin: boss.u, reference: "UTR55566677" });
    assert.equal(await why(), "", "test money does not hold anybody back"); const t = await startFor(h); assert.match(await why(), /A payout to you has been started/); await payouts.sent({ id: t._id, admin: boss.u });
    const r = await accounts.remove(await User.findById(h.u._id)); assert.equal(r.ok, true); const [a, b] = [await Payout.findById(p._id).lean(), await Payout.findById(t._id).lean()];
    assert.deepEqual([a.amount, a.reference, a.hostName, a.to && a.to.hint], [4000, "UTR55566677", "hleave", undefined]); assert.deepEqual([b.hostName, b.to && b.to.hint], [accounts.GONE, undefined]);
    assert.equal((await boss.c.get("/admin/payouts")).status, 200); assert.ok(!JSON.stringify([a, b]).includes("okaxis"));
  });
  it("a host who left after a test stay: the admin sees the row, and can't pay nobody", async () => {
    const h = await newHost("hgone"); await stay(h, 3); await User.deleteOne({ _id: h.u._id }); has(await text(boss.c.get("/admin/payouts")), /Deleted user[\s\S]*account no longer exists/); assert.match(await no(startFor(h)), /no longer exists/);
  });
});
