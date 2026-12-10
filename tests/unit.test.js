// Pure-logic tests: DB ki zarurat nahi.  Chalao: node --test tests/unit.test.js
process.env.SESSION_SECRET = "test-secret";
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const ejs = require("ejs");
const fs = require("fs");
const path = require("path");
const P = require("../utils/pricing.js");
const C = require("../utils/crypto.js");
const pay = require("../services/payments.js");
const V = require("../utils/validators.js");
const sms = require("../utils/sms.js");

describe("pricing", () => {
  it("quote: GST 0% below ₹1,000, 5% up to ₹7,500, 18% above (rates from 22 Sep 2025)", () => {
    const a = P.quote(2000, 3); assert.equal(a.subtotal, 6000); assert.equal(a.serviceFee, 480); assert.equal(a.taxRate, 0.05); assert.equal(a.tax, 300); assert.equal(a.total, 6780);
    const e = P.quote(4000, 3); assert.equal(e.tax, 600, "₹4,000 x 3 nights: 5% GST is ₹600 (it was ₹1,440 at 12%)"); assert.equal(e.total, 13560);
    assert.equal(P.quote(999, 1).taxRate, 0, "below ₹1,000 is exempt");
    assert.equal(P.quote(999, 2).tax, 0);
    assert.equal(P.quote(1000, 1).taxRate, 0.05, "₹1,000 itself is taxed");
    assert.equal(P.quote(7500, 1).taxRate, 0.05, "₹7,500 itself is still 5%");
    assert.equal(P.quote(7501, 1).taxRate, 0.18);
    assert.equal(P.quote(9000, 1).taxRate, 0.18);
  });
  it("validateStay rejects past, reversed and too-long stays", () => {
    const now = new Date("2026-12-09T06:00:00Z");
    assert.ok(P.validateStay("2026-12-01", "2026-12-03", now).error);
    assert.ok(P.validateStay("2026-12-12", "2026-12-12", now).error);
    assert.ok(P.validateStay("2026-12-12", "2027-02-20", now).error);
    assert.equal(P.validateStay("2026-12-12", "2026-12-15", now).nights, 3);
  });
  it("refund policy tiers", () => {
    const b = { paymentStatus: "paid", total: 1000, subtotal: 800, tax: 100, checkIn: new Date("2026-12-20T00:00:00Z") };
    assert.equal(P.refundFor(b, "guest", new Date("2026-12-01T00:00:00Z")).percent, 100);
    assert.equal(P.refundFor(b, "guest", new Date("2026-12-15T00:00:00Z")).amount, 450);
    assert.equal(P.refundFor(b, "guest", new Date("2026-12-19T00:00:00Z")).amount, 0);
    assert.equal(P.refundFor(b, "host", new Date("2026-12-19T00:00:00Z")).amount, 1000);
    assert.equal(P.refundFor({ ...b, paymentStatus: "unpaid" }, "guest").amount, 0);
  });
  it("cancellation policy text comes from RULES and follows them when they change", () => {
    assert.equal(P.cancellationPolicyText(), "Free cancellation up to 7 days before check-in. 50% of room charges back 2 to 7 days before. No refund after that.");
    const saved = { ...P.RULES };
    try {
      Object.assign(P.RULES, { FULL_REFUND_HOURS: 5 * 24, HALF_REFUND_HOURS: 36, PARTIAL_REFUND_RATE: 0.25 });
      assert.equal(P.cancellationPolicyText(), "Free cancellation up to 5 days before check-in. 25% of room charges back 36 hours to 5 days before. No refund after that.");
      const b = { paymentStatus: "paid", total: 1000, subtotal: 800, tax: 100, checkIn: new Date("2026-12-20T00:00:00Z") };
      const mid = P.refundFor(b, "guest", new Date("2026-12-17T00:00:00Z"));
      assert.equal(mid.percent, 25); assert.equal(mid.amount, 225); assert.match(mid.label, /^25% of room charges/);
      assert.match(P.refundFor(b, "guest", new Date("2026-12-19T12:00:00Z")).label, /less than 36 hours/);
    } finally { Object.assign(P.RULES, saved); }
  });
  it("stageOf", () => {
    assert.equal(P.stageOf({ status: "pending_payment", holdExpiresAt: new Date(Date.now() - 1000) }), "expired");
    assert.equal(P.stageOf({ status: "cancelled" }), "cancelled");
  });
});

describe("crypto", () => {
  it("encrypt/decrypt round trip, random IV, tamper detected", () => {
    const e1 = C.encrypt("+919876543210"), e2 = C.encrypt("+919876543210");
    assert.notEqual(e1, e2); assert.equal(C.decrypt(e1), "+919876543210");
    const parts = e1.split(":"); parts[3] = Buffer.from("tampered!!!!!").toString("base64url");
    assert.equal(C.decrypt(parts.join(":")), "");   // tamper => khaali, plaintext kabhi nahi
  });
  it("otp: 6 digits, hash bound to user", () => {
    const o = C.makeOtp(); assert.match(o, /^\d{6}$/);
    assert.equal(C.hashOtp("u1", o), C.hashOtp("u1", o)); assert.notEqual(C.hashOtp("u1", o), C.hashOtp("u2", o));
  });
  it("booking code and signature", () => {
    const c = C.bookingCode(); assert.match(c, /^STY-[A-Z0-9]{6}$/);
    assert.ok(C.safeEqual(C.codeSig(c), C.codeSig(c))); assert.ok(!C.safeEqual(C.codeSig(c), C.codeSig("STY-AAAAAA")));
  });
});

describe("payments sandbox", () => {
  const card = (n, extra = {}) => pay.sandboxCharge({ method: "card", number: n, expiry: "12/35", cvv: "123", name: "Bharat Singh", ...extra });
  it("luhn and brands", () => { assert.ok(pay.luhn("4242424242424242")); assert.ok(!pay.luhn("4242424242424241")); assert.equal(pay.cardBrand("4242424242424242"), "visa"); assert.equal(pay.cardBrand("5555555555554444"), "mastercard"); });
  it("success and test declines", () => {
    const ok = card("4242 4242 4242 4242"); assert.ok(ok.ok); assert.equal(ok.last4, "4242"); assert.equal(JSON.stringify(ok).includes("4242424242424242"), false);
    assert.ok(!card("4000000000000002").ok); assert.ok(!card("4000000000009995").ok);
    assert.ok(!card("4242424242424242", { expiry: "01/20" }).ok); assert.ok(!card("4242424242424242", { cvv: "12" }).ok);
  });
  it("upi, netbanking, wallet", () => {
    assert.ok(pay.sandboxCharge({ method: "upi", upi: "bharat@okhdfc" }).ok); assert.ok(!pay.sandboxCharge({ method: "upi", upi: "fail@upi" }).ok);
    assert.ok(!pay.sandboxCharge({ method: "upi", upi: "nope" }).ok);
    assert.ok(pay.sandboxCharge({ method: "netbanking", bank: "HDFC Bank" }).ok); assert.ok(pay.sandboxCharge({ method: "wallet", wallet: "Paytm" }).ok);
  });
  it("razorpay: a booking is confirmed only for a captured, full payment of the same order", () => {
    const ent = { id: "pay_1", order_id: "order_1", amount: 720000, status: "captured", method: "card", card: { network: "Visa", last4: "1111" } };
    const d = pay.describePayment(ent);
    assert.deepEqual(d, { method: "card", brand: "visa", last4: "1111", amountPaise: 720000, status: "captured", orderId: "order_1" });
    const want = { orderId: "order_1", amountRupees: 7200 };
    assert.equal(pay.isCapturedFor(d, want), true);
    assert.equal(pay.isCapturedFor({ ...d, status: "authorized" }, want), false, "authorized is not money received");
    assert.equal(pay.isCapturedFor({ ...d, amountPaise: 100 }, want), false, "partial amount");
    assert.equal(pay.isCapturedFor({ ...d, orderId: "order_2" }, want), false, "payment of another order");
    assert.equal(pay.isCapturedFor({}, want), false, "Razorpay lookup failed");
  });
});

describe("validators and sms", () => {
  it("verifyCode normalises", () => { assert.equal(V.verifyCode.validate({ code: " sty-ab12cd " }).value.code, "STY-AB12CD"); assert.ok(V.verifyCode.validate({ code: "x" }).error); });
  it("phone normalise", () => { assert.equal(sms.normalizePhone("98765 43210"), "+919876543210"); assert.ok(!sms.normalizePhone("12345")); });
  it("block range requires ISO dates", () => { assert.ok(V.block.validate({ from: "2026-12-10", to: "bad" }).error); });
});

describe("pdf slip", () => {
  it("builds a valid PDF", async () => {
    const { buildSlip } = require("../utils/pdf.js");
    const b = { _id: "1", code: "STY-AB12CD", checkIn: new Date("2026-12-20"), checkOut: new Date("2026-12-23"), nights: 3, guests: 2, guestName: "Bharat Singh", pricePerNight: 2000, subtotal: 6000, serviceFee: 480, tax: 720, taxRate: 0.12, total: 7200, paymentStatus: "paid", status: "confirmed", snapshot: { title: "Test villa", location: "Goa", country: "India" } };
    const buf = await buildSlip(b, { method: "card", brand: "visa", last4: "4242", providerPaymentId: "pay_x", provider: "sandbox" }, { hostName: "Host", baseUrl: "http://localhost:3000" });
    assert.equal(Buffer.from(buf).slice(0, 4).toString(), "%PDF");
  });
});

describe("templates render", () => {
  const views = path.join(__dirname, "..", "views");
  const L = { inr: n => "₹" + n, fmtDate: d => String(d), fmtDay: d => String(d), fmtDateTime: d => String(d), STAGES: { confirmed: { label: "Confirmed", cls: "ok" } }, currentUser: { _id: "u", username: "bh", role: "admin", emailVerified: false }, flash: null, devVerifyLink: "/x", pageTitle: "t" };
  const render = (f, data) => new Promise((res, rej) => ejs.renderFile(path.join(views, f), { ...L, ...data }, { views: [views] }, (e, h) => e ? rej(e) : res(h)));
  const bk = { _id: "b1", code: "STY-AB12CD", listing: "l1", checkIn: new Date(), checkOut: new Date(), nights: 2, guests: 2, guestName: "G", pricePerNight: 1000, subtotal: 2000, serviceFee: 160, tax: 240, taxRate: 0.12, total: 2400, paymentStatus: "paid", status: "confirmed", snapshot: { title: "T", location: "L", country: "C" }, createdAt: new Date() };
  // layout() ejs-mate ke bina nahi chalta, isliye yahan sirf body fragment compile check
  for (const f of ["bookings/detail.ejs", "bookings/trips.ejs", "bookings/verify.ejs", "bookings/checkout.ejs", "host/dashboard.ejs", "admin/dashboard.ejs", "users/profile.ejs", "users/forgot.ejs", "users/reset.ejs", "includes/verify-banner.ejs"]) {
    it("compiles " + f, () => { ejs.compile(fs.readFileSync(path.join(views, f), "utf8").replace(/<% layout\([^)]*\) %>/, ""), { filename: path.join(views, f), views: [views] }); });
  }
  it("verify banner renders only for unverified users", async () => {
    const h = await render("includes/verify-banner.ejs", {}); assert.match(h, /verify your email/);
    assert.equal((await render("includes/verify-banner.ejs", { currentUser: { emailVerified: true } })).trim(), "");
  });
});

describe("photo storage on Vercel", () => {
  const storage = require("../utils/storage.js");
  const os = require("os");
  const CLOUD_ENV = ["CLOUDINARY_URL", "CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET", "VERCEL"];
  const tempFile = (name) => {
    const p = path.join(os.tmpdir(), `stayora-test-${process.pid}-${name}`);
    fs.writeFileSync(p, Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3]));
    return { path: p, filename: name, mimetype: "image/jpeg" };
  };
  // Har test apna env aur fetch set karta hai, baad mein sab wapas
  const withEnv = async (env, fetchStub, fn) => {
    const saved = Object.fromEntries(CLOUD_ENV.map(k => [k, process.env[k]]));
    const savedFetch = global.fetch;
    CLOUD_ENV.forEach(k => delete process.env[k]);
    Object.assign(process.env, env);
    if (fetchStub) global.fetch = fetchStub;
    try { await fn(); } finally {
      CLOUD_ENV.forEach(k => { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; });
      global.fetch = savedFetch;
    }
  };

  it("without Cloudinary, refuses photos instead of saving a link that can't be served", async () => {
    await withEnv({ VERCEL: "1" }, null, async () => {
      const f = tempFile("a.jpg");
      await assert.rejects(storage.persistFiles([f]), (e) => e.statusCode === 503 && /isn't available/.test(e.message));
      assert.equal(fs.existsSync(f.path), false, "temp file should be removed");
      assert.deepEqual(await storage.persistFiles([]), [], "a listing without photos still works");
    });
  });

  it("if Cloudinary fails midway, nothing half-saved is left behind", async () => {
    const calls = [];
    const fakeFetch = async (url) => {
      calls.push(String(url));
      if (String(url).endsWith("/image/destroy")) return { ok: true, json: async () => ({}) };
      if (calls.filter(u => u.endsWith("/image/upload")).length === 1) {
        return { ok: true, json: async () => ({ secure_url: "https://res.cloudinary.com/demo/image/upload/v1/stayora/abc123.jpg" }) };
      }
      return { ok: false, status: 500, json: async () => ({}) };
    };
    await withEnv({ VERCEL: "1", CLOUDINARY_URL: "cloudinary://key:secret@demo" }, fakeFetch, async () => {
      const files = [tempFile("b.jpg"), tempFile("c.jpg")];
      await assert.rejects(storage.persistFiles(files), (e) => e.statusCode === 503);
      assert.ok(calls.some(u => u.endsWith("/image/destroy")), "the photo that did upload is deleted again");
      files.forEach(f => assert.equal(fs.existsSync(f.path), false, "temp files removed"));
    });
  });

  it("off Vercel, a Cloudinary failure still falls back to local disk", async () => {
    await withEnv({ CLOUDINARY_URL: "cloudinary://key:secret@demo" }, async () => ({ ok: false, status: 500 }), async () => {
      const f = tempFile("d.jpg");
      assert.deepEqual(await storage.persistFiles([f]), ["/uploads/d.jpg"]);
      fs.unlinkSync(f.path);
    });
  });
});

describe("production without mail/SMS providers", () => {
  // mailer/sms NODE_ENV ko load hote waqt padhte hain, isliye production mein naya copy load karo
  const loadProd = async (mod, fn) => {
    const saved = { NODE_ENV: process.env.NODE_ENV, SMTP_HOST: process.env.SMTP_HOST, SMS_PROVIDER: process.env.SMS_PROVIDER };
    const logs = [];
    const orig = { log: console.log, warn: console.warn, error: console.error };
    process.env.NODE_ENV = "production";
    delete process.env.SMTP_HOST; delete process.env.SMS_PROVIDER;
    const file = require.resolve(mod);
    const cached = require.cache[file];
    delete require.cache[file];
    ["log", "warn", "error"].forEach(k => { console[k] = (...a) => logs.push(a.join(" ")); });
    try { await fn(require(mod), logs); } finally {
      Object.assign(console, orig);
      Object.entries(saved).forEach(([k, v]) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; });
      if (cached) require.cache[file] = cached; else delete require.cache[file];
    }
  };

  it("mail: never logs the email body (reset links) and reports the email as not sent", async () => {
    await loadProd("../utils/mailer.js", async (mailer, logs) => {
      const r = await mailer.sendMail({ to: "victim@example.com", subject: "Reset your password", text: "Open https://site/reset/SECRET-TOKEN-123" });
      assert.equal(r.ok, false);
      const all = logs.join("\n");
      assert.ok(!all.includes("SECRET-TOKEN-123"), "reset link leaked to logs");
      assert.ok(!all.includes("victim@example.com"), "email address leaked to logs");
      assert.match(all, /SMTP/);
    });
  });

  it("sms: never logs the number or the OTP, and reports the SMS as not sent", async () => {
    await loadProd("../utils/sms.js", async (smsMod, logs) => {
      const r = await smsMod.sendSms("+919876543210", "Your code is 482913", { otp: "482913" });
      assert.equal(r.ok, false);
      assert.equal(r.error, "sms_not_configured");
      const all = logs.join("\n");
      assert.ok(!all.includes("482913") && !all.includes("9876543210"), "OTP or number leaked to logs");
    });
  });
});
