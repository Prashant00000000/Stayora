// Integration tests for money that moves after a booking was paid: dates that cost more or less (and host payouts, below).
// Run: npm run test:int (MongoDB running; its own database, never real data). No real gateway is ever called.
process.env.NODE_ENV = "test";
process.env.SESSION_STORE = "memory";
process.env.ADMIN_MFA = "off";
process.env.AUTH_RATE_LIMIT = "1000";
process.env.SESSION_SECRET = "test-secret";
process.env.MONGO_URL = process.env.MONGO_URL_TEST_MONEY || "mongodb://127.0.0.1:27017/stayora_test_money";
process.env.REQUIRE_VERIFIED_EMAIL = "true";
for (const k of ["SMTP_HOST", "CLOUDINARY_URL", "CLOUDINARY_CLOUD_NAME", "RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_LIVE", "GOOGLE_CLIENT_ID", "GITHUB_CLIENT_ID", "BASE_URL"]) process.env[k] = "";
process.env.SMS_PROVIDER = "console";
process.env.GEOCODE = "off";
delete process.env.TRUST_PROXY;
delete process.env.VERCEL;

const { describe, it, before, after, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const mongoose = require("mongoose");
const { app, main } = require("../app.js");
const User = require("../Models/user.js");
const Listing = require("../Models/listing.js");
const Booking = require("../Models/booking.js");
const Night = require("../Models/bookingNight.js");
const Payment = require("../Models/payment.js");
const Coupon = require("../Models/coupon.js");
const DateMove = require("../Models/dateMove.js");
const RefundPart = require("../Models/refundPart.js");
const RefundApproval = require("../Models/refundApproval.js");
const Notification = require("../Models/notification.js");
const pricing = require("../utils/pricing.js");
const payments = require("../services/payments.js");
const svc = require("../services/bookingService.js");
const dc = require("../services/dateChange.js");
const refundParts = require("../services/refundParts.js");
const reconcile = require("../services/reconcile.js");
const jobs = require("../services/jobs.js");
const { outbox } = require("../utils/mailer.js");

let server, base;
function client() {
  const jar = {};
  const req = async (method, path, form, headers = {}) => {
    const h = { cookie: Object.entries(jar).map(([k, v]) => k + "=" + v).join("; "), ...headers };
    let body;
    if (typeof form === "string") { h["content-type"] = "application/json"; body = form; }
    else if (form) { h["content-type"] = "application/x-www-form-urlencoded"; body = new URLSearchParams(form); }
    const r = await fetch(base + path, { method, redirect: "manual", headers: h, body });
    r.headers.getSetCookie().forEach((c) => { const [kv] = c.split(";"), i = kv.indexOf("="); jar[kv.slice(0, i)] = kv.slice(i + 1); });
    return r;
  };
  return { get: (p, h) => req("GET", p, null, h), post: (p, f = {}, h) => req("POST", p, f, h), jar };
}
const PASSWORD = "Blue-Train-7pm!";
const loc = (r) => r.headers.get("location");
const text = async (p) => (await p).text();
const day = (n) => pricing.toISO(pricing.addDays(pricing.todayIST(), n));
const inr = (n) => "₹" + n.toLocaleString("en-IN");
const signup = async (c, name, set = {}) => {
  await c.post("/signup", { username: name, email: name + "@example.com", password: PASSWORD });
  await User.updateOne({ username: name }, { emailVerified: true, ...set });
  if (set.role) await c.post("/login", { username: name, password: PASSWORD });   // the new session carries the role
  return User.findOne({ username: name });
};
// A page has (or has not) this text. Short messages: a whole page in an error helps nobody
const has = (html, re, why = "") => assert.ok(re.test(html), `${why} the page has no ${re}`), hasNot = (html, re) => assert.ok(!re.test(html), `the page has ${re}`);
const mailsTo = (email, re) => outbox.filter(m => m.to === email && (!re || re.test(m.subject)));
const notes = (u, title, link) => Notification.countDocuments({ user: u._id, title, ...(link ? { link: new RegExp(link) } : {}) });
const MIN = 60000;

const host = client(), guest = client(), other = client(), boss = client(), boss2 = client();
let hostU, guestU, otherU, bossU, home;

before(async () => {
  await main();
  await mongoose.connection.dropDatabase();
  await Promise.all([User, Listing, Booking, Night, Payment, DateMove, RefundPart, RefundApproval, Notification, Coupon, jobs.Job, require("../Models/paymentWebhookEvent.js")].map(m => m.init()));
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = "http://127.0.0.1:" + server.address().port;
  hostU = await signup(host, "mhost"); guestU = await signup(guest, "mguest"); otherU = await signup(other, "mother");
  bossU = await signup(boss, "mboss", { role: "admin" }); await signup(boss2, "mboss2", { role: "admin" });
  home = await Listing.create({ title: "Two Prices House", description: "A house for guests who change plans", price: 2000, location: "Pune", country: "India", guests: 4, owner: hostU._id, approval: "approved" });
});
after(async () => {
  if (server) await new Promise((r) => server.close(r));
  await mongoose.connection.dropDatabase();
  await mongoose.connection.close();
});

// What the tests change on the gateway, put back after every test
const real = { ...payments };
afterEach(() => { Object.assign(payments, real); delete process.env.RAZORPAY_WEBHOOK_SECRET; delete process.env.REFUND_APPROVAL_THRESHOLD; });

// 2,000 a night: 2,260 with fee and GST
const NIGHT = 2260;
let n = 0;
/** Booked and paid through the service (the pages allow only a few bookings per 10 minutes). Returns its id. */
async function book(from, to, { l = home, u = guestU, ...more } = {}) {
  const b = await svc.createBooking({ listing: await Listing.findById(l._id), user: await User.findById(u._id), stay: pricing.validateStay(day(from), day(to)), guests: 1, ...more });
  const r = await svc.confirmPaid(b._id, await svc.recordPayment({ booking: b, user: b.guest, provider: "sandbox", orderId: "o_" + b.code, paymentId: "first_" + b.code, method: "card", brand: "visa", last4: "1111", status: "paid" }));
  assert.equal(r.booking.status, "confirmed"); return String(b._id);
}
const change = (id, from, to, diff) => dc.change({ bookingId: id, checkIn: day(from), checkOut: day(to), diff });
/** Why it was refused, or null when it worked. An error of ours fails the test. */
const no = (p) => p.then(() => null, (e) => { assert.ok(e.statusCode < 500, e.stack); return e.message; });
const get = (id) => Booking.findById(id).lean();
const at = (b) => [pricing.toISO(b.checkIn), pricing.toISO(b.checkOut)];
/** Money arrives for the change that waits (or for this one), like the browser and the webhook do it. */
async function pay(id, move, paymentId = "more_" + ++n) {
  const b = await Booking.findById(id), m = move || await dc.waiting(b);
  assert.ok(m, "a change is waiting");
  return svc.confirmPaid(id, await svc.recordPayment({ booking: b, user: b.guest, provider: "sandbox", paymentId, method: "upi", status: "paid", move: m }));
}
/** Nights and money of a booking have to fit, whatever happened before. */
async function check(id, why = "") {
  const b = await get(id), mine = await Night.find({ booking: id }).sort({ night: 1 }).lean();
  const want = b.status === "confirmed" ? pricing.enumerateNights(b.checkIn, b.nights).map(pricing.toISO) : [];
  const held = new Set((await DateMove.find({ booking: id, status: "waiting" }).lean()).flatMap(m => m.held.map(String)));
  assert.deepEqual(mine.filter(x => !held.has(String(x._id))).map(x => pricing.toISO(x.night)), want, why + " nights");
  assert.ok(mine.filter(x => !held.has(String(x._id))).every(x => !x.expireAt), why + " locked for good");
  const q = b.subtotal + b.serviceFee + b.tax - (b.couponDiscount || 0);
  assert.equal(b.total, q, why + " the price adds up"); assert.equal(b.nights, pricing.nightsBetween(b.checkIn, b.checkOut), why + " nights count");
  const pays = await Payment.find({ booking: id, status: { $in: ["paid", "partial_refund", "refunded"] } }).lean(), parts = await RefundPart.find({ booking: id }).lean();
  const sent = (p) => p.refunds.filter(r => r.status !== "failed").reduce((x, r) => x + r.amount, 0);
  for (const p of pays) {
    assert.ok(sent(p) <= p.amount, why + " never more back than was paid");
    assert.equal(p.status, !sent(p) ? "paid" : sent(p) === p.amount ? "refunded" : "partial_refund", why + " payment status");
  }
  const waitingBack = parts.filter(x => !x.refundId).reduce((x, p) => x + p.amount, 0) + (b.cancel && b.cancel.refundStatus === "failed" ? b.cancel.refundAmount - (b.cancel.others || []).reduce((x, p) => x + p.amount, 0) : 0);
  const kept = pays.reduce((x, p) => x + p.amount - sent(p), 0) - waitingBack;
  assert.equal(kept, b.total - ((b.status === "cancelled" && b.cancel.refundAmount) || 0), why + " we hold exactly what the booking costs");
  return b;
}

describe("dates that cost more", () => {
  it("through the pages: the nights are held, the guest pays the difference, then the booking moves", async () => {
    const id = await book(40, 42), before = await check(id); assert.equal(before.total, 2 * NIGHT);
    const q = await (await guest.get(`/bookings/${id}/change-dates/quote?checkIn=${day(40)}&checkOut=${day(43)}`)).json();
    assert.deepEqual([q.ok, q.diff, q.total], [true, NIGHT, 3 * NIGHT]); assert.match(q.message, /They cost ₹2,260 more than your booking/);
    const r = await guest.post(`/bookings/${id}/change-dates`, { checkIn: day(40), checkOut: day(43), diff: q.diff });
    assert.equal(loc(r), `/bookings/${id}/change-dates/pay`);
    assert.deepEqual(at(await check(id)), [day(40), day(42)], "nothing moved yet");
    const held = await Night.findOne({ listing: home._id, night: new Date(day(42)) }).lean(); assert.equal(String(held.booking), id); assert.ok(held.expireAt > new Date());
    await assert.rejects(book(42, 44, { u: otherU }), /just taken/, "nobody else gets a held night");

    const page = await text(guest.get(`/bookings/${id}/change-dates/pay`));
    has(page, /Pay for your new dates/); has(page, /You already paid<\/span><span>&minus;₹4,520/); has(page, /To pay now<\/span><span>₹2,260/); has(page, new RegExp(`action="/bookings/${id}/change-dates/pay/sandbox"`)); has(page, /Keep my old dates/);
    has(await text(guest.get(`/bookings/${id}`)), /Your new dates are not booked yet[\s\S]*Pay ₹2,260/); has(await text(guest.get(`/bookings/${id}/change-dates`)), /Your new dates are not booked yet/);
    hasNot(await text(host.get(`/bookings/${id}`)), /not booked yet/, "the host is told when it is done");

    const card = { method: "card", expiry: "12/34", cvv: "123", name: "Test" };
    const bad = await guest.post(`/bookings/${id}/change-dates/pay/sandbox`, { ...card, number: "4000 0000 0000 0002" });
    assert.equal(bad.status, 402); assert.match(await bad.text(), /declined[\s\S]*your booking keeps its old dates/); await check(id, "declined");
    has(await text(guest.get("/payments")), /Your booking kept its dates\.[\s\S]*change-dates\/pay"><i class="fa-solid fa-rotate-right"><\/i> Retry payment/);

    outbox.length = 0;
    assert.equal(loc(await guest.post(`/bookings/${id}/change-dates/pay/sandbox`, { ...card, number: "4111 1111 1111 1111" })), `/bookings/${id}`);
    const b = await check(id, "paid");
    assert.deepEqual(at(b), [day(40), day(43)]); assert.equal(b.total, 3 * NIGHT); assert.equal(b.nights, 3); assert.equal(b.subtotal, 6000);
    assert.equal(b.extraPayments.length, 1); assert.equal(String(b.payment), String(before.payment)); assert.equal(b.dateChanges[0].diff, NIGHT);
    assert.equal((await DateMove.findOne({ booking: id }).lean()).status, "done");
    assert.match(mailsTo("mguest@example.com", /Your dates are changed/)[0].text, /Paid now: ₹2,260\nNew total: ₹6,780/);
    assert.match(mailsTo("mhost@example.com", /Dates changed/)[0].text, /Your earnings from this booking are now ₹6,000/);
    assert.equal(await notes(guestU, "Booking dates changed", id), 1); assert.equal(await notes(hostU, "A guest changed their dates", id), 1);

    const mine = await text(guest.get(`/bookings/${id}`));
    has(mine, /Payment successful\. Your dates are changed!/); has(mine, /Paid for new dates/); has(mine, /Paid in total<\/span><span>₹6,780/); has(mine, /You paid ₹2,260 more/);
    const hosts = await text(host.get(`/bookings/${id}`)); hasNot(hosts, /How you paid|You paid ₹/); has(hosts, /Your earnings from this booking: <b>₹6,000/);
    has(await text(guest.get("/payments")), /The difference for your new dates/);
    assert.equal(loc(await guest.get(`/bookings/${id}/change-dates/pay`)), `/bookings/${id}`, "going back after paying: no scare");
    for (const f of ["slip.pdf", "invoice.pdf"]) { const p = await guest.get(`/bookings/${id}/${f}`); assert.equal(p.status, 200); assert.match(p.headers.get("content-type"), /pdf/); }
  });

  it("nobody moves at a price they have not seen, and nobody pays without a change that waits", async () => {
    const id = await book(50, 52);
    for (const d of [undefined, 0, NIGHT - 1, -NIGHT, 1]) assert.match(await no(change(id, 50, 53, d)), /cost ₹2,260 more than your booking\. Please check the price/);
    for (const d of [0, NIGHT]) assert.match(await no(change(id, 50, 51, d)), /cost ₹2,260 less/);
    await Listing.updateOne({ _id: home._id }, { price: 2100 });
    assert.match(await no(change(id, 50, 53, NIGHT)), /cost ₹2,599 more/, "the price went up after the guest looked");
    await Listing.updateOne({ _id: home._id }, { price: 2000 });
    assert.equal(await DateMove.countDocuments({ booking: id }), 0);
    const r = await guest.post(`/bookings/${id}/change-dates/pay/sandbox`, { method: "upi", upi: "test@upi" });
    assert.equal(loc(r), `/bookings/${id}/change-dates`); assert.equal(await Payment.countDocuments({ booking: id }), 1, "nothing was charged");
    await check(id);
  });

  it("only the guest", async () => {
    const id = await book(56, 58); await change(id, 56, 59, NIGHT);
    for (const c of [host, other, boss]) {
      assert.equal((await c.get(`/bookings/${id}/change-dates/pay`)).status, 404);
      for (const p of ["pay/sandbox", "keep"]) assert.equal((await c.post(`/bookings/${id}/change-dates/${p}`, { method: "upi", upi: "test@upi" })).status, 404);
    }
    assert.equal(loc(await client().post(`/bookings/${id}/change-dates/keep`)), "/login");
    assert.ok(await dc.waiting(await get(id)), "still waiting");
  });

  it("keeping the old dates, or choosing others: the held nights are open again, and money that still arrives goes back", async () => {
    const id = await book(62, 64); await change(id, 62, 65, NIGHT); const first = await dc.waiting(await get(id));
    await change(id, 62, 66, 2 * NIGHT); const second = await dc.waiting(await get(id));
    assert.equal(await DateMove.countDocuments({ booking: id, status: "waiting" }), 1); assert.equal(await Night.countDocuments({ booking: id, expireAt: { $exists: true } }), 2);
    const late = await pay(id, first); assert.equal(late.moved, false); assert.equal(late.refund.status, "processed"); assert.equal(late.refund.amount, NIGHT);
    assert.ok(await dc.waiting(await get(id)), "the second one still waits"); await check(id, "the first one's money is back");
    assert.equal(loc(await guest.post(`/bookings/${id}/change-dates/keep`)), `/bookings/${id}`); has(await text(guest.get(`/bookings/${id}`)), /You keep your old dates/);
    assert.equal(await Night.countDocuments({ booking: id }), 2); await book(64, 66, { u: otherU });
    await guest.post(`/bookings/${id}/change-dates/keep`); has(await text(guest.get(`/bookings/${id}`)), /No change of dates is waiting/, "never says so twice");
    assert.equal((await pay(id, second)).moved, false); await check(id);
    assert.equal(await notes(guestU, "Your dates were not changed", id), 2); assert.equal(mailsTo("mguest@example.com", /Your dates were not changed/).length, 2);
    const page = await text(guest.get("/refunds")); has(page, /could not be booked any more\. Your booking kept its dates/); has(await text(guest.get("/payments")), /Back to you \(the new dates were gone\)/);
  });

  it("paid too late: the booking still moves when the nights are free, else every rupee goes back", async () => {
    const id = await book(70, 72); await change(id, 70, 73, NIGHT); const m = await dc.waiting(await get(id));
    const past = new Date(Date.now() - MIN);
    await DateMove.updateOne({ _id: m._id }, { holdExpiresAt: past }); await Night.updateMany({ _id: { $in: m.held } }, { expireAt: past });
    assert.equal(await dc.waiting(await get(id)), null); assert.equal(loc(await guest.get(`/bookings/${id}/change-dates/pay`)), `/bookings/${id}/change-dates`); has(await text(guest.get(`/bookings/${id}/change-dates`)), /Your hold on these dates expired/);
    assert.equal((await pay(id, m)).moved, true); assert.deepEqual(at(await check(id)), [day(70), day(73)]);

    await change(id, 70, 75, 2 * NIGHT); const m2 = await dc.waiting(await get(id));
    await DateMove.updateOne({ _id: m2._id }, { holdExpiresAt: past }); await Night.updateMany({ _id: { $in: m2.held } }, { expireAt: past });
    const theirs = await book(74, 76, { u: otherU });
    const r = await pay(id, m2, "late_1"); assert.equal(r.moved, false); assert.equal(r.refunded, true);
    assert.deepEqual(at(await check(id)), [day(70), day(73)]); await check(theirs);
    const again = await svc.confirmPaid(id, await Payment.findOne({ providerPaymentId: "late_1" })); assert.equal(again.moved, false);
    assert.equal(await RefundPart.countDocuments({ booking: id }), 1, "the webhook comes again: one refund"); await check(id);
  });

  it("the same change paid twice, and paid at the same moment from two places: used once, the rest goes back", async () => {
    const id = await book(80, 82); await change(id, 80, 83, NIGHT); const m = await dc.waiting(await get(id));
    const r = await Promise.all([pay(id, m, "twice_1"), pay(id, m, "twice_2"), pay(id, m, "twice_1")]);
    assert.ok(r.filter(x => x.moved).length >= 1); const b = await check(id, "paid twice");
    assert.equal(b.extraPayments.length, 1); assert.equal(b.dateChanges.length, 1); assert.equal(await RefundPart.countDocuments({ booking: id, kind: "unused", status: "processed" }), 1);
  });

  it("cancelled before the payment arrives: both payments come back in full", async () => {
    const id = await book(86, 88); await change(id, 86, 89, NIGHT); const m = await dc.waiting(await get(id));
    await svc.cancelBooking({ bookingId: id, actor: guestU, role: "guest" });
    assert.equal(await Night.countDocuments({ booking: id }), 0);
    assert.equal((await pay(id, m)).moved, false); const b = await check(id);
    assert.equal(b.cancel.refundAmount, 2 * NIGHT); assert.equal(await Payment.countDocuments({ booking: id, status: "refunded" }), 2);
  });

  it("paying and cancelling (or keeping) at the same moment never loses money or nights", async () => {
    for (let i = 0; i < 6; i++) {
      const from = 200 + i * 6, id = await book(from, from + 2); await change(id, from, from + 3, NIGHT); const m = await dc.waiting(await get(id));
      const two = i % 2 ? no(dc.keep(id)) : no(svc.cancelBooking({ bookingId: id, actor: guestU, role: "guest" }));
      await Promise.all([pay(id, m), two]); await check(id, "round " + i);
    }
    // Two guests want the same extra night: one holds it, the other is told at once
    const a = await book(240, 242), b = await book(243, 245, { u: otherU });
    const got = await Promise.all([no(change(a, 240, 243, NIGHT)), no(change(b, 242, 245, NIGHT))]);
    assert.equal(got.filter(x => x === null).length, 1); assert.match(got.find(Boolean), /just taken|already booked/); await check(a); await check(b);
  });

  it("real money only for a booking that was paid with real money, and never on a sample stay", async () => {
    const id = await book(250, 252);
    Object.assign(payments, { LIVE: true, TEST: false, MODE: "razorpay" });
    assert.match(await no(change(id, 250, 253, NIGHT)), /only be moved to dates with the same price/);
    await Payment.updateOne({ booking: id }, { test: false }); await Listing.updateOne({ _id: home._id }, { demo: true });
    assert.match(await no(change(id, 250, 253, NIGHT)), /same price/); await Listing.updateOne({ _id: home._id }, { demo: false });
    assert.equal(await no(change(id, 250, 253, NIGHT)), null); await dc.keep(id);
    await Booking.updateOne({ _id: id }, { demo: true }); await change(id, 250, 253, NIGHT);
    has(await text(guest.get(`/bookings/${id}/change-dates/pay`)), /Test card/, "a sample stay uses the test checkout"); await dc.keep(id);
    payments.UNAVAILABLE = true; assert.match(await no(change(id, 250, 253, NIGHT)), /Payments are paused/);
  });
});

describe("dates that cost less", () => {
  it("through the pages: the booking moves at once and the difference goes back", async () => {
    const id = await book(300, 303); outbox.length = 0;
    const q = await (await guest.get(`/bookings/${id}/change-dates/quote?checkIn=${day(300)}&checkOut=${day(302)}`)).json(); assert.deepEqual([q.diff, q.total], [-NIGHT, 2 * NIGHT]); assert.match(q.message, /They cost ₹2,260 less/);
    assert.equal(loc(await guest.post(`/bookings/${id}/change-dates`, { checkIn: day(300), checkOut: day(302), diff: q.diff })), `/bookings/${id}`);
    const b = await check(id); assert.deepEqual(at(b), [day(300), day(302)]); assert.equal(b.total, 2 * NIGHT); assert.equal(b.status, "confirmed"); assert.equal(b.paymentStatus, "paid");
    const p = await RefundPart.findOne({ booking: id }).lean(); assert.deepEqual([p.kind, p.amount, p.status, p.test], ["dates", NIGHT, "processed", true]); assert.equal(String(p.payment), String(b.payment));
    const page = await text(guest.get(`/bookings/${id}`)); has(page, /a simulated refund of ₹2,260 was made/); has(page, /Back to you for cheaper dates[\s\S]*Refund processed[\s\S]*−₹2,260/); has(page, /₹2,260 went back to you/);
    assert.match(mailsTo("mguest@example.com", /Your dates are changed/)[0].text, /Goes back to you: ₹2,260\nNew total: ₹4,520[\s\S]*separate email about the refund/);
    assert.equal(mailsTo("mguest@example.com", /Test Refund Has Been Processed/).length, 1); assert.equal(await notes(guestU, "Test refund done", "r-" + p._id), 1);
    const mine = await text(guest.get("/refunds")); assert.ok(mine.includes(`id="r-${p._id}"`)); has(mine, /You moved this booking to cheaper dates/); has(await text(guest.get("/payments")), /Back to you \(cheaper dates\)/);
    await book(302, 304, { u: otherU });   // the night that was given up is open again

    // Cancelled afterwards: only what is left goes back, and the first payment is then refunded completely
    await svc.cancelBooking({ bookingId: id, actor: guestU, role: "guest" });
    const c = await check(id); assert.equal(c.cancel.refundAmount, 2 * NIGHT); assert.equal(c.paymentStatus, "refunded"); assert.ok(!c.cancel.others);
    const first = await Payment.findById(c.payment).lean(); assert.equal(first.status, "refunded"); assert.deepEqual(first.refunds.map(r => r.amount), [NIGHT, 2 * NIGHT]);
  });

  it("a double click changes and refunds once", async () => {
    const id = await book(310, 313), r = await Promise.all([1, 2, 3].map(() => no(change(id, 310, 312, -NIGHT))));
    assert.equal(r.filter(x => x === null).length, 1); assert.ok(r.filter(Boolean).every(x => /dates you already have|being changed right now|check the price/.test(x)), r.join("|"));
    assert.equal(await RefundPart.countDocuments({ booking: id }), 1); await check(id);
  });

  it("up and down and cancelled: every refund goes to the payment it came from", async () => {
    const id = await book(320, 322); await change(id, 320, 324, 2 * NIGHT); await pay(id, null, "up_1");                       // 2 nights, then 4
    let b = await check(id, "up"); const extra = String(b.extraPayments[0]);
    await change(id, 320, 321, -3 * NIGHT);                                                                                  // down to 1: all of the last payment, then a part of the first
    b = await check(id, "down"); let parts = await RefundPart.find({ booking: id, kind: "dates" }).sort({ amount: 1 }).lean();
    assert.deepEqual(parts.map(p => [String(p.payment), p.amount]), [[String(b.payment), NIGHT], [extra, 2 * NIGHT]]);
    await change(id, 320, 322, NIGHT); await pay(id, null, "up_2"); b = await check(id, "up again"); assert.equal(b.total, 2 * NIGHT);
    assert.match(await no(change(id, 320, 321, -NIGHT)), /changed 3 times/);
    await svc.cancelBooking({ bookingId: id, actor: hostU, role: "host", reason: "Water damage" });
    b = await check(id, "cancelled"); assert.equal(b.cancel.refundAmount, 2 * NIGHT); assert.equal(b.paymentStatus, "refunded"); assert.equal(b.cancel.refundStatus, "processed");
    assert.deepEqual(b.cancel.others.map(x => [String(x.payment), x.amount]), [[String(b.extraPayments[1]), NIGHT]]);
    assert.equal(await Payment.countDocuments({ booking: id, status: "refunded" }), 3);
    const page = await text(guest.get("/refunds")); has(page, /You paid in 2 payments, so the refund comes back in 2 parts/); has(await text(guest.get(`/bookings/${id}`)), /Refund processed/);
  });

  it("half the money back: taken from the first payment first", async () => {
    const id = await book(330, 332); await change(id, 330, 333, NIGHT); await pay(id);
    const near = (k) => pricing.addDays(pricing.todayIST(), k);                                                                // 2 to 7 days before check-in
    await Night.deleteMany({ booking: id }); await Booking.updateOne({ _id: id }, { checkIn: near(4), checkOut: near(7) }); await Night.insertMany([4, 5, 6].map(k => ({ listing: home._id, night: near(k), booking: id })));
    await svc.cancelBooking({ bookingId: id, actor: guestU, role: "guest" });
    const b = await check(id); assert.equal(b.cancel.refundAmount, 3150); assert.equal(b.cancel.refundPercent, 50); assert.equal(b.paymentStatus, "partially_refunded"); assert.ok(!b.cancel.others);
    assert.equal((await Payment.findById(b.payment).lean()).status, "partial_refund"); assert.equal((await Payment.findById(b.extraPayments[0]).lean()).status, "paid");
  });

  it("a coupon stays, but a long stay with a coupon can't be cut down to an almost free night", async () => {
    await Coupon.create({ code: "FLAT2000", kind: "flat", value: 2000, active: true });
    const id = await book(340, 344, { couponCode: "FLAT2000" }); let b = await check(id); assert.equal(b.total, 4 * NIGHT - 2000);
    assert.equal(await no(change(id, 340, 341, -3 * NIGHT + 1500)), null); b = await check(id); assert.equal(b.couponDiscount, 500); assert.equal(b.total, NIGHT - 500);
    assert.equal(await no(change(id, 340, 342, NIGHT)), null); await pay(id); b = await check(id); assert.equal(b.couponDiscount, 500, "more nights don't bring it back"); assert.equal(b.couponCode, "FLAT2000");
  });

  it("the gateway says no: the dates are changed, an admin sends the money again, and only once", async () => {
    const id = await book(350, 353), calls = [];
    payments.refund = async () => { throw new Error("gateway timeout"); };
    await guest.post(`/bookings/${id}/change-dates`, { checkIn: day(350), checkOut: day(352), diff: -NIGHT });
    has(await text(guest.get(`/bookings/${id}`)), /The ₹2,260 that goes back to you could not be sent yet/);
    let p = await RefundPart.findOne({ booking: id }).lean(), b = await check(id, "not sent yet"); assert.equal(p.status, "failed"); assert.match(p.error, /timeout/); assert.deepEqual(at(b), [day(350), day(352)]);
    assert.equal(await notes(guestU, "Refund needs our help", "r-" + p._id), 1); has(await text(guest.get("/refunds")), /Refund failed/);
    const page = await text(boss.get(`/admin/payments?q=${b.code}`)); has(page, /Refund \(cheaper dates\)[\s\S]*gateway timeout/); has(page, /Send the failed refund again \(₹2,260\)/);
    has(await text(boss.get("/admin")), /refund ₹2,260 \(cheaper dates\)/); has(await text(boss.get("/admin/operations")), /gateway timeout/); has(await text(boss.get("/admin/payments?status=problem")), new RegExp(b.code));

    // A large one waits for a second admin. The gateway is asked first whether the money went out anyway.
    process.env.REFUND_APPROVAL_THRESHOLD = "1000"; const pid = String(p.payment);
    payments.refund = async (x) => { calls.push(x); return { id: "rfnd_again", status: "processed", test: true }; };
    await boss.post(`/admin/payments/${pid}/refund`, { reason: "Gateway was down" }); assert.equal(calls.length, 0);
    const a = await RefundApproval.findOne({ payment: pid, status: "pending" }).lean(); assert.deepEqual([a.action, a.amount], ["part", NIGHT]);
    await boss2.post(`/admin/refund-approvals/${a._id}/approve`); assert.equal(calls.length, 1); assert.equal(calls[0].amountRupees, NIGHT); assert.equal(calls[0].receipt, p.receipt);
    p = await RefundPart.findById(p._id).lean(); assert.equal(p.status, "processed"); assert.equal(p.refundId, "rfnd_again"); await check(id, "sent");
    await boss.post(`/admin/payments/${pid}/refund`, { reason: "Once more please" }); assert.equal(calls.length, 1); await refundParts.send(p._id); assert.equal(calls.length, 1);
    has(await text(boss.get(`/admin/payments?q=${b.code}`)), /Cancel booking and refund in full \(₹4,520\)/, "the button for the rest of the money is there");
  });

  it("a refund whose answer got lost is found at the gateway, not sent twice", async () => {
    const id = await book(360, 363); payments.refund = async () => { throw new Error("no answer"); }; await change(id, 360, 362, -NIGHT);
    const p = await RefundPart.findOne({ booking: id }).lean(); let sent = 0;
    payments.refund = async () => { sent++; return { id: "rfnd_second", status: "processed" }; };
    payments.fetchPaymentRefunds = async () => { throw new Error("offline"); };
    assert.equal((await refundParts.send(p._id)).status, "failed"); assert.match((await RefundPart.findById(p._id).lean()).error, /Couldn't check/);
    payments.fetchPaymentRefunds = async () => [{ id: "rfnd_first", status: "processed", receipt: p.receipt, test: true }];
    assert.equal((await refundParts.send(p._id)).refundId, "rfnd_first"); assert.equal(sent, 0); await check(id);
  });

  it("the server stops half-way: the job sends what is owed, once, or forgets a change that never happened", async () => {
    const id = await book(100, 103), give = refundParts.give; refundParts.give = async () => { throw new Error("stopped"); };
    await assert.rejects(change(id, 100, 102, -NIGHT), /stopped/); refundParts.give = give;
    const m = await DateMove.findOne({ booking: id }).lean(); assert.equal(m.status, "moving"); assert.deepEqual(at(await get(id)), [day(100), day(102)]);
    const job = await jobs.Job.findOne({ kind: "date-move", "data.id": String(m._id) }).lean() || await jobs.Job.findOne({ kind: "date-move" }).sort({ _id: -1 }).lean(); assert.ok(job.runAt > new Date(Date.now() + 5 * MIN), "not while the request may still run");
    await jobs.Job.updateMany({ kind: { $in: ["date-move", "booking-nights"] } }, { $set: { status: "done" } });
    for (let i = 0; i < 2; i++) { await jobs.enqueue("date-move", { id: String(m._id) }); await jobs.runDue({ limit: 5 }); }
    assert.equal((await DateMove.findById(m._id).lean()).status, "done"); assert.equal(await RefundPart.countDocuments({ booking: id, status: "processed" }), 1); await check(id);

    const find = Booking.findOneAndUpdate; Booking.findOneAndUpdate = () => { throw new Error("database gone"); };
    await assert.rejects(change(id, 100, 101, -NIGHT), /database gone/); Booking.findOneAndUpdate = find;
    const m2 = await DateMove.findOne({ booking: id, status: "moving" }).lean(); await jobs.enqueue("date-move", { id: String(m2._id) }); await jobs.runDue({ limit: 5 });
    assert.equal((await DateMove.findById(m2._id).lean()).status, "dropped"); assert.equal(await RefundPart.countDocuments({ booking: id }), 1); await check(id);
  });
});

describe("Razorpay and reconciliation", () => {
  const json = (c, path, obj) => c.post(path, JSON.stringify(obj), { accept: "application/json" });
  const hook = (payload, event = "payment.captured") => {
    const raw = JSON.stringify({ event, payload });
    return fetch(base + "/webhooks/razorpay", { method: "POST", body: raw, headers: { "content-type": "application/json", "x-razorpay-event-id": "evt_" + ++n, "x-razorpay-signature": crypto.createHmac("sha256", "whsec_m").update(raw).digest("hex") } });
  };
  let orders = 0, refunds = [];
  const razorpay = () => {
    process.env.RAZORPAY_WEBHOOK_SECRET = "whsec_m"; refunds = [];
    Object.assign(payments, { MODE: "razorpay", TEST: true, createOrder: async ({ amountRupees }) => ({ id: "order_M" + ++orders, amountPaise: amountRupees * 100, provider: "razorpay" }), verifyCheckoutSignature: ({ signature }) => signature === "good",
      fetchPayment: async (id) => ({ status: "captured", method: "upi", orderId: id.split("-")[1], amountPaise: NIGHT * 100 }), fetchPaymentRefunds: async () => [],
      refund: async (x) => { refunds.push(x); return { id: "rfnd_M" + ++n, status: "pending", test: true }; } });
  };
  const LATER = () => new Date(Date.now() + 20 * MIN);
  const gateway = (over = {}) => ({ MODE: "razorpay", LIVE: false, fetchOrderPayments: async () => [], fetchPaymentRefunds: async () => [], ...over });

  it("one order for the difference; browser and webhook together move the booking once; a second payment goes back", async () => {
    const id = await book(400 - 60, 400 - 58, { l: await Listing.create({ title: "Online House", description: "Paid online", price: 2000, location: "Pune", country: "India", guests: 2, owner: hostU._id, approval: "approved" }) });
    razorpay(); await change(id, 340, 343, NIGHT);
    const page = await text(guest.get(`/bookings/${id}/change-dates/pay`)); await guest.get(`/bookings/${id}/change-dates/pay`);
    const order = await Payment.find({ booking: id, move: { $exists: true } }).lean(); assert.equal(order.length, 1, "a reload uses the same order"); assert.equal(order[0].amount, NIGHT);
    const oid = order[0].providerOrderId; has(page, new RegExp(`data-order="${oid}" data-amount="${NIGHT * 100}"[\\s\\S]*data-move="1"`));
    const ent = { id: "pay-" + oid, order_id: oid, amount: NIGHT * 100, status: "captured", method: "upi" };
    const wrong = await json(guest, `/bookings/${id}/pay/razorpay`, { razorpay_order_id: oid, razorpay_payment_id: ent.id, razorpay_signature: "bad" }); assert.equal(wrong.status, 400);
    outbox.length = 0;
    const [j] = await Promise.all([json(guest, `/bookings/${id}/pay/razorpay`, { razorpay_order_id: oid, razorpay_payment_id: ent.id, razorpay_signature: "good" }).then(r => r.json()), hook({ payment: { entity: ent } }), hook({ payment: { entity: ent } }, "order.paid")]);
    assert.equal(j.ok, true); assert.equal(j.redirect, `/bookings/${id}`); has(await text(guest.get(j.redirect)), /Your dates are changed!/);
    const b = await check(id); assert.deepEqual(at(b), [day(340), day(343)]); assert.equal(b.extraPayments.length, 1); assert.equal(refunds.length, 0); assert.equal(mailsTo("mguest@example.com", /Your dates are changed/).length, 1);
    assert.equal((await hook({ payment: { entity: { ...ent, id: "pay2-" + oid } } })).status, 200); assert.equal(refunds.length, 1); assert.equal(refunds[0].paymentId, "pay2-" + oid); await check(id);
    has(await text(boss.get(`/admin/payments?q=${b.code}`)), /New dates/);

    // The gateway tells us step by step about the refund for cheaper dates
    await change(id, 340, 342, -NIGHT); let p = await RefundPart.findOne({ booking: id, kind: "dates" }).lean(); assert.equal(p.status, "initiated"); assert.equal(String(p.payment), String(b.extraPayments[0]));
    has(await text(guest.get(`/refunds`)), /Refund initiated/);
    const done = { refund: { entity: { id: p.refundId, status: "processed", amount: NIGHT * 100, acquirer_data: { arn: "ARN77" } } } };
    await hook(done, "refund.processed"); await hook(done, "refund.processed"); await hook({ refund: { entity: { id: p.refundId, status: "pending" } } }, "refund.created");
    p = await RefundPart.findById(p._id).lean(); assert.deepEqual([p.status, p.arn], ["processed", "ARN77"]); assert.equal(await notes(guestU, "Test refund done", "r-" + p._id), 1); await check(id);
  });

  it("an extra payment is never mistaken for a duplicate, and one that got lost is used or sent back", async () => {
    const id = await book(380 - 80, 382 - 80, { l: await Listing.create({ title: "Recon House", description: "For the nightly check", price: 2000, location: "Pune", country: "India", guests: 2, owner: hostU._id, approval: "approved" }) });
    await change(id, 300, 303, NIGHT); await pay(id, null, "recon_1"); const parts = await RefundPart.countDocuments();
    let out = await reconcile.runPayments({ now: LATER(), gateway: gateway() }); assert.deepEqual([out.discrepancies, out.errors], [0, 0]); assert.equal(await RefundPart.countDocuments(), parts); await check(id, "left alone");

    // Captured, but neither the browser nor the webhook told us
    razorpay(); await change(id, 300, 304, NIGHT); const m = await dc.waiting(await get(id));
    await Payment.create({ booking: id, user: guestU._id, move: m._id, provider: "razorpay", providerOrderId: "order_lost", amount: NIGHT, status: "created", test: true });
    out = await reconcile.runPayments({ now: LATER(), gateway: gateway() }); assert.equal(out.retry, 1, "not paid yet: it looks again later"); assert.ok(await dc.waiting(await get(id)));
    await Payment.updateOne({ providerOrderId: "order_lost" }, { $unset: { recon: 1 } });
    out = await reconcile.runPayments({ now: LATER(), gateway: gateway({ fetchOrderPayments: async () => [{ id: "pay_lost", status: "captured", orderId: "order_lost", amountPaise: NIGHT * 100, method: "upi" }] }) });
    assert.equal(out.confirmed, 1); assert.deepEqual(at(await check(id, "found")), [day(300), day(304)]);

    // Paid, then the server stopped before the booking heard of it: used when possible, else sent back
    await change(id, 300, 302, -2 * NIGHT); const b = await Booking.findById(id);
    const old = await DateMove.findOne({ booking: id, status: "done" }).lean();
    const p = await svc.recordPayment({ booking: b, user: b.guest, provider: "sandbox", paymentId: "alone", method: "upi", status: "paid", move: old });
    out = await reconcile.runPayments({ now: LATER(), gateway: gateway() }); assert.equal(out.resolved, 1); assert.equal((await RefundPart.findOne({ payment: p._id }).lean()).kind, "unused"); await check(id, "sent back");
    out = await reconcile.runPayments({ now: LATER(), gateway: gateway() }); assert.equal(out.checked, 0, "and that is the end of it");
  });

  it("stuck refunds: recorded when the gateway has them, else an admin is asked; what was never tried is sent", async () => {
    const id = await book(310, 314, { l: await Listing.create({ title: "Stuck House", description: "For refunds that hang", price: 2000, location: "Pune", country: "India", guests: 2, owner: hostU._id, approval: "approved" }) });
    await Payment.updateOne({ booking: id }, { provider: "razorpay" }); razorpay();
    const stuck = async (from, to) => { await change(id, from, to, -NIGHT); const p = await RefundPart.findOne({ booking: id }).sort({ _id: -1 }); await Payment.updateOne({ _id: p.payment }, { $pull: { refunds: { providerRefundId: p.refundId } } }); await RefundPart.updateOne({ _id: p._id }, { $set: { status: "requested", requestedAt: new Date(Date.now() - 60 * MIN) }, $unset: { refundId: 1 } }); return p; };
    const a = await stuck(310, 313), run = (g) => reconcile.runRefunds({ gateway: g });
    let out = await run(gateway({ fetchPaymentRefunds: async () => [{ id: "rfnd_there", receipt: a.receipt, status: "processed", test: true }] })); assert.equal(out.resolved, 1);
    assert.deepEqual((({ status, refundId }) => [status, refundId])(await RefundPart.findById(a._id).lean()), ["processed", "rfnd_there"]);
    const c = await stuck(310, 312); out = await run(gateway()); assert.equal(out.discrepancies, 1); assert.equal((await RefundPart.findById(c._id).lean()).status, "failed"); await check(id);
    assert.ok((await reconcile.unresolved()).parts.some(x => String(x._id) === String(c._id)));

    // The server stopped right after a cancellation, before the second payment's part was even saved
    const two = await book(320, 322, { l: await Listing.findOne({ title: "Stuck House" }) }); Object.assign(payments, real); await change(two, 320, 323, NIGHT); await pay(two);
    const save = refundParts.save; refundParts.save = async () => { throw new Error("stopped"); };
    await assert.rejects(svc.cancelBooking({ bookingId: two, actor: guestU, role: "guest" }), /stopped/); refundParts.save = save;
    await Booking.updateOne({ _id: two }, { "cancel.at": new Date(Date.now() - 60 * MIN) });
    for (let i = 0; i < 2; i++) await reconcile.runRefunds({ gateway: gateway({ MODE: "sandbox" }) });
    assert.equal(await RefundPart.countDocuments({ booking: two, kind: "cancel", status: "processed" }), 1, "sent, once");
    const left = await get(two); assert.equal(left.cancel.refundStatus, "failed", "the main part was never started: an admin sends it"); has(await text(boss.get(`/admin/payments?q=${left.code}`)), /Send the failed refund again \(₹4,520\)/);
    await boss.post(`/admin/payments/${left.payment}/refund`, { reason: "Server had stopped" }); const end = await check(two); assert.equal(end.cancel.refundStatus, "processed"); assert.equal(end.paymentStatus, "refunded");
  });

  it("an account with money on its way back can't be deleted yet", async () => {
    const c = client(), u = await signup(c, "mleaver"), id = await book(330, 333, { u, l: await Listing.findOne({ title: "Stuck House" }) });
    payments.refund = async () => ({ id: "rfnd_slow", status: "pending", test: true }); await change(id, 330, 332, -NIGHT); Object.assign(payments, real);
    await svc.cancelBooking({ bookingId: id, actor: u, role: "guest" }); const { blockers } = require("../services/accountDelete.js");
    assert.ok((await blockers(u)).some(x => /refund to you is not finished/.test(x.text)));
    await refundParts.apply({ id: "rfnd_slow", status: "processed" }); assert.deepEqual(await blockers(u), []);
  });
});
