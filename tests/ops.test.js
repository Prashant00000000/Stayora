// Integration tests for production reliability: reconciliation (with a fake gateway, never Razorpay), refund retry
// safety, admin roles (RBAC), maker-checker refunds, CSP nonces, browser reports, monitoring scrubbing, job lease,
// background jobs and the risk-based bot check.
// Run: npm run test:int (MongoDB chalu ho; database "stayora_test_ops", kabhi asli data nahi). No network calls.
process.env.NODE_ENV = "test";
process.env.SESSION_STORE = "memory";
process.env.ADMIN_MFA = "off";
process.env.AUTH_RATE_LIMIT = "1000";
process.env.SESSION_SECRET = "test-secret";
process.env.MONGO_URL = process.env.MONGO_URL_TEST_OPS || "mongodb://127.0.0.1:27017/stayora_test_ops";
process.env.REVIEW_POLICY = "stay";
process.env.REQUIRE_VERIFIED_EMAIL = "true";
process.env.SMTP_HOST = "";
process.env.SMS_PROVIDER = "console";
process.env.CLOUDINARY_URL = ""; process.env.CLOUDINARY_CLOUD_NAME = "";
process.env.RAZORPAY_KEY_ID = ""; process.env.RAZORPAY_KEY_SECRET = "";
process.env.CRON_SECRET = "cron-test-secret";
process.env.GOOGLE_CLIENT_ID = ""; process.env.GITHUB_CLIENT_ID = "";
process.env.BASE_URL = "";
process.env.OPS_ALERT_EMAIL = ""; process.env.SUPPORT_NOTIFY_EMAIL = "";
process.env.SENTRY_DSN = "";
process.env.TURNSTILE_SITE_KEY = ""; process.env.TURNSTILE_SECRET_KEY = "";
delete process.env.CSP_MODE;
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
const OpsEvent = require("../Models/opsEvent.js");
const RefundApproval = require("../Models/refundApproval.js");
const pricing = require("../utils/pricing.js");
const monitor = require("../utils/monitor.js");
const roles = require("../utils/roles.js");
const jobLock = require("../utils/jobLock.js");
const jobs = require("../services/jobs.js");
const reconcile = require("../services/reconcile.js");
const refunds = require("../services/refunds.js");
const payments = require("../services/payments.js");
const botCheck = require("../services/botCheck.js");
const refundGuard = require("../services/refundGuard.js");

let server, base;
function client() {
  const jar = {};
  const req = async (method, path, form, headers = {}) => {
    const h = { cookie: Object.entries(jar).map(([k, v]) => k + "=" + v).join("; "), ...headers };
    let body;
    if (form instanceof FormData) body = form;
    else if (typeof form === "string") body = form;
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
const day = (n) => pricing.toISO(pricing.addDays(pricing.todayIST(), n));
const PASSWORD = "Blue-Train-7pm!";
const signup = async (c, name) => {
  await c.post("/signup", { username: name, email: name + "@example.com", password: PASSWORD });
  await User.updateOne({ username: name }, { emailVerified: true });
  return User.findOne({ username: name });
};
const makeAdmin = async (c, name, adminRole) => {
  const u = await signup(c, name);
  await User.updateOne({ _id: u._id }, adminRole ? { role: "admin", adminRole } : { role: "admin" });
  return u;
};
const MIN = 60 * 1000;

before(async () => {
  await main();
  await mongoose.connection.dropDatabase();
  await Promise.all([User.init(), Listing.init(), Booking.init(), Payment.init(), RefundApproval.init(), require("../Models/bookingNight.js").init(), jobs.Job.init()]);
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = "http://127.0.0.1:" + server.address().port;
});
after(async () => {
  if (server) await new Promise((r) => server.close(r));
  await mongoose.connection.dropDatabase();
  await mongoose.connection.close();
});

const host = client(), guest = client(), sup = client(), fin = client(), fin2 = client(), supportA = client(), opsA = client(), anon = client();
let lid, supU, finU;
let dayOffset = 30;
// A pending booking for the guest (dates move forward each call, so bookings never overlap)
async function pendingBooking() {
  const from = dayOffset; dayOffset += 3;
  const r = await guest.post(`/listings/${lid}/book`, { checkIn: day(from), checkOut: day(from + 2), guests: "1" });
  assert.match(loc(r) || "", /\/checkout$/, "booking created");
  return Booking.findById(loc(r).split("/")[2]);
}
async function confirmedBooking() {
  const b = await pendingBooking();
  await guest.post(`/bookings/${b._id}/pay/sandbox`, { method: "card", number: "4111 1111 1111 1111", expiry: "12/34", cvv: "123", name: "Test" });
  const after = await Booking.findById(b._id);
  assert.equal(after.status, "confirmed");
  return after;
}
// A Razorpay-looking order (as if the browser closed before paying). Only for the fake gateway below.
async function razorpayOrder(b, orderId) {
  return Payment.create({ booking: b._id, user: b.guest, provider: "razorpay", providerOrderId: orderId, amount: b.total, status: "created", test: true });
}
const fakeGateway = (over = {}) => ({ MODE: "razorpay", LIVE: false, fetchOrderPayments: async () => [], fetchPaymentRefunds: async () => [], ...over });
const LATER = () => new Date(Date.now() + 20 * MIN);   // reconciliation only looks at orders older than 15 minutes

describe("setup", () => {
  it("creates a host, a guest, admins with different roles, and an approved listing", async () => {
    await signup(host, "ohost");
    await signup(guest, "oguest");
    supU = await makeAdmin(sup, "osuper");             // no adminRole saved: treated as super (existing admins keep access)
    finU = await makeAdmin(fin, "ofinance", "finance");
    await makeAdmin(fin2, "ofinance2", "finance");
    await makeAdmin(supportA, "osupport", "support");
    await makeAdmin(opsA, "oops", "operations");
    // log the admins in again so their sessions carry the role from the database
    for (const [c, n] of [[sup, "osuper"], [fin, "ofinance"], [fin2, "ofinance2"], [supportA, "osupport"], [opsA, "oops"]]) await c.post("/login", { username: n, password: PASSWORD });
    const f = new FormData();
    Object.entries({ title: "Ops Test Villa", description: "A quiet villa used by the ops tests", price: "2000", location: "Goa", country: "India", guests: "4" })
      .forEach(([k, v]) => f.append("listing[" + k + "]", v));
    assert.equal((await host.post("/listings", f)).status, 302);
    lid = String((await Listing.findOne({ title: "Ops Test Villa" }))._id);
    assert.equal((await opsA.post(`/admin/listings/${lid}/approve`, {})).status, 302);
    assert.equal((await Listing.findById(lid)).approval, "approved");
  });
});

describe("monitoring", () => {
  it("scrubs secrets, card numbers, emails and tokens before anything is stored", () => {
    const s = monitor.scrub({ password: "hunter2", note: "card 4111 1111 1111 1111 from a@b.com, Bearer abc.def.ghi, key rzp_live_ABCDEF123456", nested: { secret: "x", ok: "fine" } });
    const j = JSON.stringify(s);
    assert.ok(!j.includes("hunter2") && !j.includes("4111 1111 1111 1111") && !j.includes("a@b.com") && !j.includes("abc.def.ghi") && !j.includes("rzp_live_ABCDEF123456"), j);
    assert.equal(s.nested.ok, "fine");
  });

  it("every response has an X-Request-Id, and a strict nonce CSP without 'unsafe-inline' for scripts", async () => {
    const r = await anon.get("/listings");
    assert.match(r.headers.get("x-request-id") || "", /^[0-9a-f-]{36}$/);
    const csp = r.headers.get("content-security-policy");
    const scriptSrc = csp.split(";").find(d => d.trim().startsWith("script-src "));
    assert.ok(!scriptSrc.includes("unsafe-inline"), scriptSrc);
    const nonce = (scriptSrc.match(/'nonce-([^']+)'/) || [])[1];
    assert.ok(nonce, "nonce in header");
    assert.match(csp, /script-src-attr 'none'/);
    const html = await r.text();
    const tags = html.match(/<script(?![^>]*\bsrc=)[^>]*>/g) || [];
    assert.ok(tags.length > 0);
    for (const t of tags) assert.ok(t.includes(`nonce="${nonce}"`), "inline script without this response's nonce: " + t);
    assert.ok(!/\son(error|click|load)="/i.test(html), "no inline event handlers");
    const r2 = await anon.get("/listings");
    assert.notEqual(r2.headers.get("content-security-policy").match(/'nonce-([^']+)'/)[1], nonce, "a new nonce per response");
  });

  it("CSP reports and browser errors are stored as events (rate limited, never an error)", async () => {
    const r = await anon.post("/csp-report", JSON.stringify({ "csp-report": { "violated-directive": "script-src-elem", "blocked-uri": "https://evil.example/x.js", "document-uri": "http://x/listings?token=secret" } }), { "content-type": "application/csp-report" });
    assert.equal(r.status, 204);
    const r2 = await anon.post("/client-errors", JSON.stringify({ message: "TypeError: x is undefined", page: "/listings", line: 3 }), { "content-type": "application/json" });
    assert.equal(r2.status, 204);
    // the event is saved in the background: wait for it (up to 5 s on a slow CI machine)
    const waitFor = async (q) => { for (let i = 0; i < 50; i++) { const d = await OpsEvent.findOne(q).lean(); if (d) return d; await new Promise(r => setTimeout(r, 100)); } return null; };
    const ev = await waitFor({ area: "csp" });
    assert.ok(ev, "csp event saved");
    assert.ok(!JSON.stringify(ev).includes("token=secret"), "query strings are dropped");
    assert.ok(await waitFor({ area: "browser" }));
  });
});

describe("admin roles (RBAC)", () => {
  it("knows its permissions: unknown permission denied, admin without a role is super", () => {
    assert.equal(roles.can({ role: "admin" }, "roles.manage"), true);
    assert.equal(roles.can({ role: "admin", adminRole: "finance" }, "listings.review"), false);
    assert.equal(roles.can({ role: "admin", adminRole: "finance" }, "refunds.approve"), true);
    assert.equal(roles.can({ role: "admin", adminRole: "super" }, "no.such.permission"), false);
    assert.equal(roles.can({ role: "user", adminRole: "super" }, "admin.view"), false);
  });

  it("each role reaches only its own pages and actions", async () => {
    assert.equal((await fin.get("/admin/payments")).status, 200);
    assert.equal((await fin.get("/admin/operations")).status, 200);
    assert.equal((await fin.post(`/admin/listings/${lid}/demo`, { demo: "yes" })).status, 403, "finance can't moderate listings");
    assert.equal((await supportA.get("/admin/payments")).status, 403, "support can't see payments");
    assert.equal((await supportA.get("/admin/support")).status, 200);
    assert.equal((await supportA.get("/admin/security")).status, 403);
    assert.equal((await opsA.get("/admin/roles")).status, 403);
    assert.equal((await sup.get("/admin/roles")).status, 200);
    assert.equal((await sup.get("/admin/security")).status, 200);
    assert.equal((await guest.get("/admin")).status, 403);
  });

  it("super admin changes roles, but never their own, and the last super admin can't be demoted", async () => {
    let r = await sup.post(`/admin/roles/${supU._id}`, { adminRole: "support" });
    assert.equal((await User.findById(supU._id)).adminRole, undefined, "own role unchanged");
    r = await sup.post(`/admin/roles/${finU._id}`, { adminRole: "operations" });
    assert.equal(r.status, 302);
    assert.equal((await User.findById(finU._id)).adminRole, "operations");
    await sup.post(`/admin/roles/${finU._id}`, { adminRole: "finance" });
    // make osuper the only super: a second super can't demote it, and nobody can demote the last one
    const other = client();
    const o = await makeAdmin(other, "osuper2", "super");
    await other.post("/login", { username: "osuper2", password: PASSWORD });
    await other.post(`/admin/roles/${supU._id}`, { adminRole: "finance" });
    assert.equal((await User.findById(supU._id)).adminRole, "finance", "allowed while another super exists");
    await sup.post("/login", { username: "osuper", password: PASSWORD });
    r = await sup.post(`/admin/roles/${o._id}`, { adminRole: "finance" });
    assert.equal(r.status, 403, "osuper is now finance");
    // osuper2 is the last super: nobody else can demote it, and it can't demote itself
    await other.post(`/admin/roles/${o._id}`, { adminRole: "finance" });
    assert.equal((await User.findById(o._id)).adminRole, "super");
    await User.updateOne({ _id: supU._id }, { $unset: { adminRole: 1 } });   // back to super for the next tests
  });
});

describe("maker-checker for large refunds", () => {
  it("a large refund waits for a second admin; the requester can't approve it; approval sends it once", async () => {
    process.env.REFUND_APPROVAL_THRESHOLD = "1000";
    const b = await confirmedBooking();
    const pay = await Payment.findOne({ booking: b._id, status: "paid" });
    let r = await fin.post(`/admin/payments/${pay._id}/refund`, { reason: "Guest asked, host agreed" });
    assert.equal(r.status, 302);
    assert.equal((await Booking.findById(b._id)).status, "confirmed", "nothing sent yet");
    const a = await RefundApproval.findOne({ payment: pay._id });
    assert.equal(a.status, "pending");
    // the same request twice is refused (one open request per payment)
    await fin.post(`/admin/payments/${pay._id}/refund`, { reason: "Guest asked, host agreed" });
    assert.equal(await RefundApproval.countDocuments({ payment: pay._id }), 1);
    // the requester can't approve their own request
    await fin.post(`/admin/refund-approvals/${a._id}/approve`, {});
    assert.equal((await RefundApproval.findById(a._id)).status, "pending");
    // support can't approve
    assert.equal((await supportA.post(`/admin/refund-approvals/${a._id}/approve`, {})).status, 403);
    // a second finance admin approves: the booking is cancelled and refunded (test checkout: no real money)
    r = await fin2.post(`/admin/refund-approvals/${a._id}/approve`, {});
    assert.equal(r.status, 302);
    const done = await RefundApproval.findById(a._id);
    assert.equal(done.status, "executed", done.result);
    const after = await Booking.findById(b._id);
    assert.equal(after.status, "cancelled");
    assert.equal(after.cancel.refundStatus, "processed");
    // approving again does nothing
    await sup.post(`/admin/refund-approvals/${a._id}/approve`, {});
    const p = await Payment.findById(pay._id);
    assert.equal(p.refunds.length, 1, "refunded exactly once");
  });

  it("small refunds below the threshold are sent at once", async () => {
    process.env.REFUND_APPROVAL_THRESHOLD = "100000000";
    const b = await confirmedBooking();
    const pay = await Payment.findOne({ booking: b._id, status: "paid" });
    await fin.post(`/admin/payments/${pay._id}/refund`, { reason: "Duplicate listing, cancelled by us" });
    assert.equal((await Booking.findById(b._id)).status, "cancelled");
    assert.equal(await RefundApproval.countDocuments({ payment: pay._id }), 0);
    delete process.env.REFUND_APPROVAL_THRESHOLD;
  });

  it("a refund surge raises an alert", async () => {
    process.env.REFUND_SURGE_COUNT = "0";
    const r = await refundGuard.watch();
    assert.equal(r.surge, true);
    assert.ok(await OpsEvent.findOne({ area: "refund", level: "critical" }));
    delete process.env.REFUND_SURGE_COUNT;
  });
});

describe("payment reconciliation (fake gateway, read-only)", () => {
  it("confirms a booking whose captured payment never reached us (no webhook)", async () => {
    const b = await pendingBooking();
    const p = await razorpayOrder(b, "order_RECON1");
    const gw = fakeGateway({ fetchOrderPayments: async (id) => id === "order_RECON1" ? [{ id: "pay_RECON1", status: "captured", amountPaise: Math.round(b.total * 100), currency: "INR", orderId: "order_RECON1", method: "upi" }] : [] });
    const out = await reconcile.runPayments({ now: LATER(), gateway: gw });
    assert.equal(out.confirmed, 1, JSON.stringify(out));
    assert.equal((await Booking.findById(b._id)).status, "confirmed");
    const pay = await Payment.findById(p._id);
    assert.equal(pay.status, "paid");
    assert.equal(pay.recon.state, "resolved");
    // running again changes nothing (idempotent)
    const again = await reconcile.runPayments({ now: LATER(), gateway: gw });
    assert.equal(again.confirmed, 0);
  });

  it("never confirms a captured payment with the wrong amount: it becomes a discrepancy", async () => {
    const b = await pendingBooking();
    const p = await razorpayOrder(b, "order_RECON2");
    const gw = fakeGateway({ fetchOrderPayments: async () => [{ id: "pay_RECON2", status: "captured", amountPaise: 100, currency: "INR", orderId: "order_RECON2" }] });
    const out = await reconcile.runPayments({ now: LATER(), gateway: gw });
    assert.equal(out.discrepancies, 1);
    assert.equal((await Booking.findById(b._id)).status, "pending_payment");
    assert.equal((await Payment.findById(p._id)).recon.state, "discrepancy");
    const open = await reconcile.unresolved();
    assert.ok(open.payments.some(x => String(x._id) === String(p._id)));
    // an admin marks it resolved with a note
    const r = await fin.post(`/admin/operations/payments/${p._id}/resolve`, { note: "Checked Razorpay dashboard: test payment, refunded there" });
    assert.equal(r.status, 302);
    assert.equal((await Payment.findById(p._id)).recon.state, "resolved");
  });

  it("an authorized (not captured) payment is not treated as paid, and is checked again later", async () => {
    const b = await pendingBooking();
    const p = await razorpayOrder(b, "order_RECON3");
    const gw = fakeGateway({ fetchOrderPayments: async () => [{ id: "pay_RECON3", status: "authorized", amountPaise: Math.round(b.total * 100), currency: "INR", orderId: "order_RECON3" }] });
    const out = await reconcile.runPayments({ now: LATER(), gateway: gw });
    assert.equal(out.retry, 1);
    const pay = await Payment.findById(p._id);
    assert.equal(pay.status, "authorized");
    assert.equal(pay.recon.state, "checking");
    assert.ok(pay.recon.nextAt > new Date(), "backs off");
    assert.equal((await Booking.findById(b._id)).status, "pending_payment");
  });

  it("when the gateway can't be reached, nothing changes and it retries later", async () => {
    const b = await pendingBooking();
    const p = await razorpayOrder(b, "order_RECON4");
    const gw = fakeGateway({ fetchOrderPayments: async () => { throw new Error("ETIMEDOUT"); } });
    const out = await reconcile.runPayments({ now: LATER(), gateway: gw });
    assert.equal(out.errors, 1);
    const pay = await Payment.findById(p._id);
    assert.equal(pay.status, "created");
    assert.equal(pay.recon.state, "checking");
    assert.equal((await Booking.findById(b._id)).status, "pending_payment");
  });

  it("while one run holds the lease, another run is skipped", async () => {
    const owner = await jobLock.acquire("reconcile", 60000);
    assert.ok(owner, "lease taken");
    try {
      const r = await reconcile.run({ gateway: fakeGateway() });
      assert.equal(r.skipped, true, "second run skipped");
    } finally { await jobLock.release("reconcile", owner); }
    const r2 = await reconcile.run({ gateway: fakeGateway() });
    assert.ok(!r2.skipped, "runs again once the lease is released");
  });
});

describe("refund reconciliation and retry safety", () => {
  async function cancelledWithStuckRefund(code) {
    const b = await confirmedBooking();
    const pay = await Payment.findOne({ booking: b._id, status: "paid" });
    // pretend it was a Razorpay payment whose refund call crashed after "requested" was saved
    await Payment.updateOne({ _id: pay._id }, { $set: { provider: "razorpay", providerPaymentId: "pay_" + code } });
    await Booking.updateOne({ _id: b._id }, { $set: { status: "cancelled", "cancel.at": new Date(), "cancel.refundAmount": b.total, "cancel.refundStatus": "requested", "cancel.refundRequestedAt": new Date(Date.now() - 40 * MIN), "cancel.refundUpdatedAt": new Date(Date.now() - 40 * MIN) } });
    return Booking.findById(b._id);
  }

  it("a stuck refund that Razorpay DID make is recorded, not sent again", async () => {
    const b = await cancelledWithStuckRefund("RF1");
    const gw = fakeGateway({ fetchPaymentRefunds: async () => [{ id: "rfnd_FOUND1", status: "processed", amountPaise: Math.round(b.total * 100), receipt: `${b.code}-R` }] });
    const out = await reconcile.runRefunds({ gateway: gw });
    assert.equal(out.resolved, 1, JSON.stringify(out));
    const after = await Booking.findById(b._id);
    assert.equal(after.cancel.refundStatus, "processed");
    assert.equal(after.cancel.refundId, "rfnd_FOUND1");
  });

  it("a stuck refund Razorpay never got is marked failed for an admin, never resent automatically", async () => {
    const b = await cancelledWithStuckRefund("RF2");
    let sent = 0;
    const gw = fakeGateway({ fetchPaymentRefunds: async () => [], refund: async () => { sent++; } });
    const out = await reconcile.runRefunds({ gateway: gw });
    assert.equal(out.discrepancies, 1);
    const after = await Booking.findById(b._id);
    assert.equal(after.cancel.refundStatus, "failed");
    assert.match(after.cancel.refundError, /never reached the payment provider/);
    assert.equal(sent, 0);
  });

  it("retrying a failed refund first asks the gateway, and records an earlier refund instead of sending a second", async () => {
    const b = await cancelledWithStuckRefund("RF3");
    await Booking.updateOne({ _id: b._id }, { $set: { "cancel.refundStatus": "failed" } });
    const orig = { fetch: payments.fetchPaymentRefunds, refund: payments.refund };
    let sent = 0;
    payments.fetchPaymentRefunds = async () => [{ id: "rfnd_EARLIER", status: "pending", amountPaise: Math.round(b.total * 100), receipt: `${b.code}-R` }];
    payments.refund = async () => { sent++; throw new Error("must not be called"); };
    try {
      const pay = await Payment.findOne({ booking: b._id });
      const r = await refunds.start(b._id, { amount: b.total, paymentId: pay._id, full: true });
      assert.equal(sent, 0, "no second refund");
      assert.equal(r.cancel.refundStatus, "initiated");
      assert.equal(r.cancel.refundId, "rfnd_EARLIER");
      // and if the gateway can't be asked, nothing is sent and it stays failed
      await Booking.updateOne({ _id: b._id }, { $set: { "cancel.refundStatus": "failed" } });
      payments.fetchPaymentRefunds = async () => { throw new Error("ETIMEDOUT"); };
      const r2 = await refunds.start(b._id, { amount: b.total, paymentId: pay._id, full: true });
      assert.equal(sent, 0);
      assert.equal(r2.cancel.refundStatus, "failed");
      assert.match(r2.cancel.refundError, /nothing was sent/);
    } finally { payments.fetchPaymentRefunds = orig.fetch; payments.refund = orig.refund; }
  });
});

describe("operations page and cron", () => {
  it("finance sees the operations page and can run reconciliation; support can't", async () => {
    const r = await fin.get("/admin/operations");
    assert.equal(r.status, 200);
    const html = await r.text();
    assert.match(html, /Needs a person/);
    assert.ok(!/cron-test-secret/.test(html), "never shows secret values");
    assert.equal((await fin.post("/admin/operations/reconcile", {})).status, 302);
    assert.equal((await supportA.get("/admin/operations")).status, 403);
  });

  it("a test alert email goes to the alert address, at most 3 per 10 minutes, and support can't send one", async () => {
    const { outbox } = require("../utils/mailer.js");
    const sent = (to) => outbox.filter(m => m.to === to && m.subject === "[Stayora alert] Test alert").length;
    const before = process.env.OPS_ALERT_EMAIL;
    try {
      delete process.env.OPS_ALERT_EMAIL;
      const saved = process.env.SUPPORT_NOTIFY_EMAIL; delete process.env.SUPPORT_NOTIFY_EMAIL;
      assert.equal((await fin.post("/admin/operations/test-alert", {})).status, 302);
      assert.equal(outbox.filter(m => m.subject === "[Stayora alert] Test alert").length, 0, "nothing sent without an alert email");
      if (saved !== undefined) process.env.SUPPORT_NOTIFY_EMAIL = saved;

      process.env.OPS_ALERT_EMAIL = "ops-alerts@example.com";
      assert.equal((await fin.post("/admin/operations/test-alert", {})).status, 302);
      assert.equal(sent("ops-alerts@example.com"), 1);
      for (let i = 0; i < 4; i++) await fin.post("/admin/operations/test-alert", {});
      assert.equal(sent("ops-alerts@example.com"), 3, "limited to 3 in the window");
      assert.equal((await supportA.post("/admin/operations/test-alert", {})).status, 403);
    } finally {
      if (before === undefined) delete process.env.OPS_ALERT_EMAIL; else process.env.OPS_ALERT_EMAIL = before;
    }
  });

  it("the cron runs reconciliation and background jobs, only with the secret", async () => {
    assert.equal((await anon.get("/internal/cron")).status, 404);
    const r = await anon.get("/internal/cron", { authorization: "Bearer cron-test-secret" });
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.ok(j.recon && j.jobs, JSON.stringify(j));
  });
});

describe("job lease and background jobs", () => {
  it("a lease is held by one owner at a time and ends by itself", async () => {
    const a = await jobLock.acquire("t-lease", 60000);
    assert.ok(a);
    assert.equal(await jobLock.acquire("t-lease", 60000), null);
    assert.ok(await jobLock.acquire("t-lease", 60000, new Date(Date.now() + 61000)), "expired lease can be taken");
  });

  it("jobs run once, retry with backoff, give up after the limit, and a key makes enqueue idempotent", async () => {
    let ok = 0, bad = 0;
    jobs.register("t-ok", async (p) => { assert.equal(p.n, 1); ok++; });
    jobs.register("t-bad", async () => { bad++; throw new Error("boom"); });
    await jobs.enqueue("t-ok", { n: 1 }, { key: "t-ok-1" });
    assert.equal(await jobs.enqueue("t-ok", { n: 1 }, { key: "t-ok-1" }), null, "same key queued once");
    const raw = await jobs.Job.findOne({ kind: "t-ok" }).lean();
    assert.ok(!raw.data.includes('"n"'), "payload is encrypted");
    await jobs.runDue();
    assert.equal(ok, 1);
    assert.equal((await jobs.Job.findOne({ kind: "t-ok" })).status, "done");
    await jobs.enqueue("t-bad", {});
    let t = Date.now();
    for (let i = 0; i < jobs.MAX_ATTEMPTS; i++) { await jobs.runOne(new Date(t)); t += 13 * 3600 * 1000; }
    const j = await jobs.Job.findOne({ kind: "t-bad" });
    assert.equal(j.status, "dead");
    assert.equal(bad, jobs.MAX_ATTEMPTS);
    assert.ok(await OpsEvent.findOne({ area: "job", level: "critical" }), "the team is told");
  });
});

describe("risk-based bot check", () => {
  it("is off without keys; with keys, only a risky login gets the check, and a valid token passes", async () => {
    const c = client();
    await c.post("/login", { username: "oguest", password: "wrong-1" });
    await c.post("/login", { username: "oguest", password: "wrong-2" });
    let r = await c.post("/login", { username: "oguest", password: PASSWORD });
    assert.equal(r.status, 302, "no keys: no check at all");

    process.env.TURNSTILE_SITE_KEY = "test-site-key"; process.env.TURNSTILE_SECRET_KEY = "test-secret-key";
    botCheck.setVerifier(async (token) => token === "good-token");
    try {
      await require("../Models/securityEvent.js").deleteMany({});   // start clean: earlier failures from this IP would make everyone risky
      const fresh = client();
      r = await fresh.get("/login");
      assert.ok(!(await r.text()).includes("cf-turnstile"), "a normal visitor sees no CAPTCHA");
      const risky = client();
      await risky.post("/login", { username: "oguest", password: "wrong-1" });
      await risky.post("/login", { username: "oguest", password: "wrong-2" });
      r = await risky.post("/login", { username: "oguest", password: PASSWORD });
      assert.equal(r.status, 400);
      assert.match(await r.text(), /cf-turnstile/);
      r = await risky.post("/login", { username: "oguest", password: PASSWORD, "cf-turnstile-response": "bad-token" });
      assert.equal(r.status, 400);
      r = await risky.post("/login", { username: "oguest", password: PASSWORD, "cf-turnstile-response": "good-token" });
      assert.equal(r.status, 302, "valid token: login goes on");
    } finally {
      process.env.TURNSTILE_SITE_KEY = ""; process.env.TURNSTILE_SECRET_KEY = "";
      botCheck.setVerifier(null);
      botCheck._resetSurge();
    }
  });
});
