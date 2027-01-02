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
  const render = (f, data) => new Promise((res, rej) => ejs.renderFile(path.join(views, f), { t: (s) => s, ...L, ...data }, { views: [views] }, (e, h) => e ? rej(e) : res(h)));
  const bk = { _id: "b1", code: "STY-AB12CD", listing: "l1", checkIn: new Date(), checkOut: new Date(), nights: 2, guests: 2, guestName: "G", pricePerNight: 1000, subtotal: 2000, serviceFee: 160, tax: 240, taxRate: 0.12, total: 2400, paymentStatus: "paid", status: "confirmed", snapshot: { title: "T", location: "L", country: "C" }, createdAt: new Date() };
  // layout() ejs-mate ke bina nahi chalta, isliye yahan sirf body fragment compile check
  for (const f of ["bookings/detail.ejs", "bookings/trips.ejs", "bookings/verify.ejs", "bookings/checkout.ejs", "bookings/inbox.ejs", "bookings/price-lines.ejs", "bookings/arrive.ejs", "includes/house-rules.ejs", "host/check-in.ejs", "host/calendar-sync.ejs", "host/calendar.ejs", "host/dashboard.ejs", "admin/dashboard.ejs", "users/profile.ejs", "users/forgot.ejs", "users/reset.ejs", "users/twofa.ejs", "users/login2fa.ejs", "listings/saved.ejs", "listings/index.ejs", "listings/show.ejs", "home.ejs", "includes/verify-banner.ejs", "includes/navbar.ejs", "includes/footer.ejs"]) {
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
      assert.equal(smsMod.smsReady(), false);
    });
  });

  it("sms by Fast2SMS: the right request, Indian numbers only, a refusal is not a success, nothing private in the log", async () => {
    await loadProd("../utils/sms.js", async (smsMod, logs) => {
      const realFetch = global.fetch, calls = []; let answer = { return: true, message: ["ok"] }, status = 200;
      process.env.SMS_PROVIDER = "fast2sms";
      global.fetch = /** @type {any} */ (async (url, o) => { calls.push({ url, o }); return new Response(JSON.stringify(answer), { status }); });
      try {
        assert.equal(smsMod.smsReady(), false, "no key yet");
        assert.equal((await smsMod.sendSms("+919876543210", "x", { otp: "482913" })).error, "sms_not_configured");
        process.env.FAST2SMS_KEY = "secret-key";
        assert.equal(smsMod.smsReady(), true);
        assert.deepEqual(await smsMod.sendSms("+919876543210", "Your code is 482913", { otp: "482913" }), { ok: true, dev: false });
        assert.equal(calls[0].url, "https://www.fast2sms.com/dev/bulkV2"); assert.equal(calls[0].o.headers.authorization, "secret-key");
        assert.deepEqual(JSON.parse(calls[0].o.body), { route: "q", message: "Your code is 482913", numbers: "9876543210" });
        assert.equal((await smsMod.sendSms("+447700900123", "x", { otp: "1" })).error, "india_only");
        assert.equal((await smsMod.sendSms("+919876543210", "booking confirmed")).error, "alerts_off");
        assert.equal(calls.length, 1, "neither of the two cost money");
        answer = { return: false, status_code: 416, message: "no balance 9876543210 482913" }; status = 400;
        const no = await smsMod.sendSms("+919876543210", "Your code is 482913", { otp: "482913" });
        assert.equal(no.ok, false); assert.equal(no.error, "Fast2SMS 416");
        status = 200; assert.equal((await smsMod.sendSms("+919876543210", "x", { otp: "482913" })).ok, false, "HTTP 200 with return:false is a refusal");
        const all = logs.join("\n"); assert.ok(!/482913|9876543210|secret-key/.test(all), all);
      } finally { global.fetch = realFetch; delete process.env.FAST2SMS_KEY; }
    });
  });
});

describe("pricing: weekend price, long stays, coupons", () => {
  // 2030-01-04 is a Friday: Fri + Sat nights are weekend nights
  const fri = new Date("2030-01-04T00:00:00Z");
  it("charges the weekend price only on Friday and Saturday nights", () => {
    const q = P.quote(2000, 3, { checkIn: fri, weekendPrice: 3000 });   // Fri, Sat, Sun nights
    assert.equal(q.weekendNights, 2);
    assert.equal(q.weekdayNights, 1);
    assert.equal(q.baseAmount, 2000 + 3000 * 2);
    assert.equal(q.subtotal, 8000);
    assert.equal(q.total, q.subtotal + q.serviceFee + q.tax);
  });
  it("gives the long stay discount from 7 nights, and caps it at 50%", () => {
    assert.equal(P.quote(2000, 6, { checkIn: fri, weeklyDiscount: 10 }).lengthDiscount, 0);
    const q = P.quote(2000, 7, { checkIn: fri, weeklyDiscount: 10 });
    assert.equal(q.lengthDiscount, 1400);
    assert.equal(q.subtotal, 12600);
    assert.equal(P.quote(2000, 7, { weeklyDiscount: 80 }).lengthDiscountRate, 0.5);
  });
  it("sets GST from the real nightly price after discounts", () => {
    // ₹1,050 a night with 10% off for a week = ₹945 a night: below ₹1,000, so no GST
    assert.equal(P.quote(1050, 7, { weeklyDiscount: 10 }).taxRate, 0);
    assert.equal(P.quote(1050, 6, { weeklyDiscount: 10 }).taxRate, 0.05);
  });
  it("old two-argument quote still works the same", () => {
    const q = P.quote(2000, 3);
    assert.equal(q.subtotal, 6000); assert.equal(q.total, 6780); assert.equal(q.couponDiscount, 0); assert.equal(q.weekendNights, 0);
  });
  it("coupon: percent with a cap, flat, never more than room charges + fee, GST still paid", () => {
    assert.equal(P.couponAmount({ kind: "percent", value: 10, maxDiscount: 500 }, 10000, 800), 500);
    assert.equal(P.couponAmount({ kind: "percent", value: 10, maxDiscount: 0 }, 10000, 800), 1000);
    assert.equal(P.couponAmount({ kind: "flat", value: 300 }, 10000, 800), 300);
    assert.equal(P.couponAmount({ kind: "flat", value: 99999 }, 1000, 80), 1080);
    const q = P.quote(2000, 1, { coupon: { code: "BIG", kind: "flat", value: 99999 } });
    assert.equal(q.total, q.tax, "only GST is left to pay");
    assert.equal(q.couponCode, "BIG");
  });
  it("refund is never more than what the guest paid (with a coupon)", () => {
    const q = P.quote(2000, 3, { coupon: { code: "X", kind: "flat", value: 6000 } });
    const b = { ...q, paymentStatus: "paid", checkIn: new Date(Date.now() + 3 * 86400000) };
    const r = P.refundFor(b, "guest");
    assert.ok(r.amount <= q.total, `refund ${r.amount} > paid ${q.total}`);
  });
});

describe("csv export", () => {
  const { toCsv, cell } = require("../utils/csv.js");
  it("quotes cells and blocks Excel formulas", () => {
    assert.equal(cell('He said "hi"'), '"He said ""hi"""');
    assert.equal(cell("=HYPERLINK(1)"), `"'=HYPERLINK(1)"`);
    assert.equal(cell("+91 98765"), `"'+91 98765"`);
    assert.equal(cell(-250), '"-250"', "negative numbers stay numbers");
    assert.equal(cell(new Date("2030-01-04T00:00:00Z")), '"2030-01-04"');
    assert.ok(toCsv(["a"], [[1]]).startsWith("﻿"), "BOM so Excel shows ₹ and Hindi");
  });
});

describe("2-step verification codes (TOTP)", () => {
  const T = require("../utils/totp.js");
  // RFC 6238 test secret "12345678901234567890" (ASCII)
  const secret = T.base32Encode(Buffer.from("12345678901234567890"));
  it("matches the RFC 6238 test vectors", () => {
    assert.equal(T.codeAt(secret, Math.floor(59 / 30)), "287082");
    assert.equal(T.codeAt(secret, Math.floor(1111111109 / 30)), "081804");
    assert.equal(T.codeAt(secret, Math.floor(1234567890 / 30)), "005924");
  });
  it("accepts the current code (and one step of clock drift), never a used one", () => {
    const now = 1234567890 * 1000, step = T.stepNow(now);
    assert.equal(T.verify(secret, T.codeAt(secret, step), { now }), step);
    assert.equal(T.verify(secret, T.codeAt(secret, step - 1), { now }), step - 1);
    assert.equal(T.verify(secret, T.codeAt(secret, step - 2), { now }), null);
    assert.equal(T.verify(secret, T.codeAt(secret, step), { now, lastStep: step }), null, "replay blocked");
    assert.equal(T.verify(secret, "abc", { now }), null);
  });
  it("base32 round trip and backup codes", () => {
    const raw = require("crypto").randomBytes(20);
    assert.deepEqual(T.base32Decode(T.base32Encode(raw)), raw);
    const codes = T.backupCodes();
    assert.equal(codes.length, 8);
    assert.equal(new Set(codes).size, 8);
    assert.equal(T.normBackup(" AB3D-ef9h "), "ab3def9h");
  });
});

describe("search filters", () => {
  const S = require("../utils/search.js");
  it("parses safely and builds the filter", () => {
    const s = S.parseSearch({ q: "Goa", min: "1000", max: "x", guests: "99", category: "nope", bbox: "10,70,20,80", page: "-3" });
    assert.equal(s.q, "Goa"); assert.equal(s.min, 1000); assert.equal(s.max, null); assert.equal(s.guests, null); assert.equal(s.category, ""); assert.equal(s.page, 1);
    assert.deepEqual(s.bbox, { s: 10, w: 70, n: 20, e: 80 });
    const f = S.toFilter(s);
    assert.deepEqual(f.price, { $gte: 1000 });
    assert.deepEqual(f.lat, { $gte: 10, $lte: 20 });
    assert.equal(S.parseSearch({ q: { $ne: 1 } }).q, "", "objects are ignored (no NoSQL injection)");
    assert.equal(S.parseBbox("20,70,10,80"), null, "south must be below north");
    assert.match(S.describe(s), /Goa/);
    assert.match(S.toQueryString(s), /bbox=10%2C70%2C20%2C80/);
  });
});

describe("language", () => {
  const i18n = require("../utils/i18n.js");
  it("translates to Hindi, keeps unknown text, fills values", () => {
    assert.equal(i18n.translator("hi")("Search"), "खोजें");
    assert.equal(i18n.translator("en")("Search"), "Search");
    assert.equal(i18n.translator("hi")("Some new text"), "Some new text");
    assert.equal(i18n.translator("hi")("Show all {n}", { n: 12 }), "सभी 12 देखें");
    assert.equal(i18n.langOf({ headers: { cookie: "a=1; lang=hi" } }), "hi");
    assert.equal(i18n.langOf({ headers: { cookie: "lang=xx" } }), "en");
  });
});

describe("pdf invoice", () => {
  it("builds a valid invoice PDF with a stable number", async () => {
    const { buildInvoice, invoiceNumber } = require("../utils/pdf.js");
    const q = P.quote(2000, 3, { checkIn: new Date("2030-01-04T00:00:00Z"), weekendPrice: 2500, coupon: { code: "FIRST10", kind: "percent", value: 10 } });
    const b = { ...q, code: "STY-AB12CD", createdAt: new Date("2030-05-10T10:00:00Z"), checkIn: new Date("2030-01-04"), checkOut: new Date("2030-01-07"), guests: 2, guestName: "Bharat", guestEmail: "b@example.com", status: "confirmed", paymentStatus: "paid", snapshot: { title: "Villa", location: "Goa", country: "India" } };
    assert.equal(invoiceNumber(b), "INV/2030-31/AB12CD");
    assert.equal(invoiceNumber({ ...b, createdAt: new Date("2031-02-01T10:00:00Z") }), "INV/2030-31/AB12CD", "Jan-Mar is the previous financial year");
    const buf = await buildInvoice(b, null, { hostName: "Host" });
    assert.equal(Buffer.from(buf).slice(0, 4).toString(), "%PDF");
  });
});

describe("smart help bot", () => {
  const bot = require("../services/helpbot.js");
  const now = new Date("2026-12-11T10:00:00Z");
  it("understands English, Hinglish and Hindi", () => {
    assert.equal(bot.detectIntent("When will I get my refund?"), "refund");
    assert.equal(bot.detectIntent("mera paisa wapas kab aayega"), "refund");
    assert.equal(bot.detectIntent("payment kat gaya par booking nahi hui"), "payment");
    assert.equal(bot.detectIntent("booking nahi ho rahi"), "booking");
    assert.equal(bot.detectIntent("I want to cancel my booking"), "cancel");
    for (const q of ["Can I change my dates?", "I want to reschedule", "meri booking ki date badalni hai", "मुझे तारीख बदलनी है"]) assert.equal(bot.detectIntent(q), "dates", q);
    assert.equal(bot.detectIntent("मेरा रिफंड नहीं आया"), "refund");
    assert.equal(bot.detectIntent("forgot password"), "account");
    for (const q of ["Where is the exact address?", "door code kya hai", "What is the wifi password", "ghar ka pata batao", "wahan kaise pahunche", "मुझे पूरा पता चाहिए", "पता क्या है"]) assert.equal(bot.detectIntent(q), "address", q);
    assert.equal(bot.detectIntent("change my email address"), "account", "not the address of a stay");
    assert.equal(bot.detectIntent("there is a fire, I feel unsafe"), "safety");
    assert.equal(bot.detectIntent("hello"), null);
    assert.equal(bot.detectIntent(""), null);
  });
  it("answers the refund question from the real booking", () => {
    const b = { _id: "b1", code: "STY-AB12CD", status: "cancelled", paymentStatus: "refunded", total: 5000, checkIn: new Date("2026-12-20"), checkOut: new Date("2026-12-22"),
      snapshot: { title: "Goa Villa" }, cancel: { at: new Date("2026-12-10T06:00:00Z"), refundAmount: 2400, refundStatus: "processed" } };
    const a = bot.answer("refund", { user: { _id: "u" }, bookings: [b], now });
    assert.match(a.lines.join(" "), /₹2,400/);
    assert.match(a.lines.join(" "), /STY-AB12CD/);
    assert.match(a.lines.join(" "), /5 to 7 working days/);
    const failed = bot.answer("refund", { user: { _id: "u" }, bookings: [{ ...b, cancel: { ...b.cancel, refundStatus: "failed" } }], now });
    assert.ok(failed.actions.some(x => x.href.startsWith("/support/new?category=refund")));
    const late = bot.answer("refund", { user: { _id: "u" }, bookings: [b], now: new Date("2027-01-10") });
    assert.match(late.lines.join(" "), /more than 7 working days/);
  });
  it("change my dates: links to the upcoming bookings, the soonest first", () => {
    const b = (id, a, z) => ({ _id: id, code: "STY-" + id, status: "confirmed", paymentStatus: "paid", checkIn: new Date(a), checkOut: new Date(z) });
    const a = bot.answer("dates", { user: { _id: "u" }, bookings: [b("LATER1", "2027-02-10", "2027-02-12"), b("SOONER", "2027-01-10", "2027-01-12"), b("PAST01", "2026-11-01", "2026-11-03")], now });
    assert.deepEqual(a.actions.map(x => x.href), ["/bookings/SOONER", "/bookings/LATER1"]);
    assert.match(a.lines.join(" "), /up to 7 days before check-in/);
  });
  it("the address: links to the next booking and says when the door code comes", () => {
    const b = (id, a, z, status = "confirmed") => ({ _id: id, code: "STY-" + id, status, paymentStatus: "paid", checkIn: new Date(a), checkOut: new Date(z) });
    const a = bot.answer("address", { user: { _id: "u" }, bookings: [b("LATER1", "2027-02-10", "2027-02-12"), b("SOONER", "2027-01-10", "2027-01-12"), b("GONE01", "2026-12-20", "2026-12-22", "cancelled")], now });
    assert.deepEqual(a.actions.map(x => x.href), ["/bookings/SOONER#arrive", "/bookings/SOONER#chat"]);
    assert.match(a.lines.join(" "), /STY-SOONER[\s\S]*from 2 days before check-in/);
    assert.match(bot.answer("address", { user: { _id: "u" }, bookings: [], now }).lines.join(" "), /no upcoming confirmed booking/);
  });
  it("asks to log in when it needs bookings; every link stays on the site", () => {
    assert.ok(bot.answer("refund", { user: null }).actions[0].href.startsWith("/login"));
    for (const k of [...Object.keys(bot.INTENTS), null]) {
      const a = bot.answer(k, { user: { _id: "u", emailVerified: false }, bookings: [], now });
      assert.ok(a.lines.length > 0, String(k));
      a.actions.forEach(x => assert.match(x.href, /^\/[^/]/));
    }
  });
});

describe("call queue estimate", () => {
  const q = require("../services/callQueue.js");
  const ist = (s) => new Date(s + "+05:30");
  it("counts only call hours (10 AM to 7 PM IST, 10 calls an hour)", () => {
    delete process.env.SUPPORT_HOURS; delete process.env.CALLS_PER_HOUR;
    assert.equal(q.estimate(1, ist("2026-12-11T10:00:00")).toISOString(), ist("2026-12-11T10:06:00").toISOString());
    assert.equal(q.estimate(10, ist("2026-12-11T18:55:00")).toISOString(), ist("2026-12-12T10:55:00").toISOString(), "rolls to next morning");
    assert.equal(q.estimate(1, ist("2026-12-11T02:00:00")).toISOString(), ist("2026-12-11T10:06:00").toISOString(), "night requests wait for 10 AM");
    assert.equal(q.estimate(180, ist("2026-12-11T10:00:00")).toISOString(), ist("2026-12-12T19:00:00").toISOString(), "two full days");
    assert.equal(q.whenText(ist("2026-12-12T10:55:00"), ist("2026-12-11T18:55:00")), "tomorrow around 10:55 AM");
    assert.equal(q.whenText(ist("2026-12-11T16:00:00"), ist("2026-12-11T10:00:00")), "today around 4 PM");
    assert.equal(q.hoursText(), "10 AM to 7 PM (IST), every day");
  });
});

describe("passwords: Argon2id, pepper, old PBKDF2 accounts, strength rules", () => {
  const PW = require("../utils/password.js");
  const crypto = require("crypto");

  it("hashes with Argon2id and a random salt; the right password passes, a wrong one fails", async () => {
    delete process.env.PASSWORD_PEPPER;
    const h1 = await PW.hashPassword("Blue-Train-7pm!"), h2 = await PW.hashPassword("Blue-Train-7pm!");
    assert.match(h1, PW.hasArgon2 ? /^argon2id\$0\$m=19456,t=2,p=1\$/ : /^scrypt\$0\$/);
    assert.notEqual(h1, h2, "same password, different salt, different hash");
    assert.ok(!h1.includes("Blue-Train"));
    assert.deepEqual(await PW.verifyPassword("Blue-Train-7pm!", { passwordHash: h1 }), { ok: true, rehash: false });
    assert.equal((await PW.verifyPassword("blue-train-7pm!", { passwordHash: h1 })).ok, false);
    assert.equal((await PW.verifyPassword("", { passwordHash: h1 })).ok, false);
    assert.equal((await PW.verifyPassword("x".repeat(129), { passwordHash: h1 })).ok, false);
  });

  it("with a pepper set: old unpeppered hashes still work and ask to be upgraded; the pepper is required to verify", async () => {
    delete process.env.PASSWORD_PEPPER;
    const plain = await PW.hashPassword("Blue-Train-7pm!");
    process.env.PASSWORD_PEPPER = "a-long-test-pepper-value-123456";
    try {
      assert.deepEqual(await PW.verifyPassword("Blue-Train-7pm!", { passwordHash: plain }), { ok: true, rehash: true });
      const peppered = await PW.hashPassword("Blue-Train-7pm!");
      assert.match(peppered, /^\w+\$1\$/);
      assert.deepEqual(await PW.verifyPassword("Blue-Train-7pm!", { passwordHash: peppered }), { ok: true, rehash: false });
      process.env.PASSWORD_PEPPER = "a-different-pepper-value-9999999";
      assert.equal((await PW.verifyPassword("Blue-Train-7pm!", { passwordHash: peppered })).ok, false, "a stolen hash is useless without the right pepper");
    } finally { delete process.env.PASSWORD_PEPPER; }
  });

  it("an old passport-local-mongoose account (PBKDF2) is accepted once and flagged for an Argon2id upgrade", async () => {
    const salt = crypto.randomBytes(32).toString("hex");
    const hash = crypto.pbkdf2Sync("Old-Pass-1234!", salt, 25000, 512, "sha256").toString("hex");
    assert.deepEqual(await PW.verifyPassword("Old-Pass-1234!", { hash, salt }), { ok: true, rehash: true });
    assert.equal((await PW.verifyPassword("Old-Pass-1235!", { hash, salt })).ok, false);
    assert.equal((await PW.verifyPassword("anything", {})).ok, false, "no password set (Google/GitHub account)");
  });

  it("strength rules: length, upper, lower, number, symbol, no edge spaces, nothing personal or common", () => {
    const e = (p, who) => PW.policyError(p, who);
    assert.equal(e("Blue-Train-7pm!"), null);
    assert.match(e("Sh0rt!"), /10 to 64 characters/);
    assert.match(e("A1!" + "a".repeat(62)), /10 to 64 characters/);
    assert.match(e("blue-train-7pm!"), /uppercase/);
    assert.match(e("BLUE-TRAIN-7PM!"), /lowercase/);
    assert.match(e("Blue-Train-pm!"), /number/);
    assert.match(e("BlueTrain7pmXY"), /symbol/);
    assert.match(e(" Blue-Train-7pm!"), /spaces/);
    assert.match(e("Rahul-Home-2026!", { username: "rahul" }), /username or email/);
    assert.match(e("Xpriya.k-2026!", { email: "priya.k@gmail.com" }), /username or email/);
    assert.match(e("Aaaaa-Train-7pm!"), /repeat/);
    assert.match(e("Password123!"), /too easy/);
    assert.equal(PW.RULES.length, 6);
  });

  it("breached-password check: sends only 5 hash characters, blocks a listed password, fails open when the service is down", async () => {
    const realFetch = global.fetch, sent = [];
    const sha1 = crypto.createHash("sha1").update("Blue-Train-7pm!").digest("hex").toUpperCase();
    try {
      global.fetch = async (url) => { sent.push(String(url)); return { ok: true, text: async () => "0000000000000000000000000000000000A:0\r\n" + sha1.slice(5) + ":42" }; };
      assert.equal(await PW.isBreached("Blue-Train-7pm!"), true);
      assert.equal(sent[0], "https://api.pwnedpasswords.com/range/" + sha1.slice(0, 5), "only the first 5 characters leave the server");
      assert.match(await PW.newPasswordError("Blue-Train-7pm!", {}), /data breach/);
      global.fetch = async () => ({ ok: true, text: async () => "0000000000000000000000000000000000A:3" });
      assert.equal(await PW.isBreached("Blue-Train-7pm!"), false);
      global.fetch = async () => { throw new Error("offline"); };
      assert.equal(await PW.isBreached("Blue-Train-7pm!"), false, "service down: allow");
      process.env.HIBP_OFF = "true";
      global.fetch = async () => { throw new Error("must not be called"); };
      assert.equal(await PW.isBreached("Blue-Train-7pm!"), false);
    } finally { global.fetch = realFetch; delete process.env.HIBP_OFF; }
  });
});

describe("listing photos", () => {
  const PH = require("../utils/photos.js");
  const { GALLERIES } = require("../init/galleries.js");
  const { PHOTO_CATEGORY_KEYS } = require("../utils/constants.js");

  it("reads new, old (plain link) and very old (single image) listings the same way", () => {
    assert.deepEqual(PH.photosOf({ images: [{ url: "https://a.test/1.jpg", category: "pool", credit: "Unsplash" }, "/uploads/x.jpg"] }),
      [{ url: "https://a.test/1.jpg", category: "pool", credit: "Unsplash" }, { url: "/uploads/x.jpg", category: "other" }]);
    assert.deepEqual(PH.photosOf({ images: [], image: { url: "https://a.test/old.jpg" } }), [{ url: "https://a.test/old.jpg", category: "other" }]);
    assert.equal(PH.coverOf({ image: "https://a.test/c.jpg" }), "https://a.test/c.jpg");
    assert.equal(PH.coverOf(null), "");
    // duplicates, unsafe links and unknown categories
    const p = PH.photosOf({ images: ["https://a.test/1.jpg", "https://a.test/1.jpg", "javascript:alert(1)", { url: "data:text/html,x" }, { url: "https://a.test/2.jpg", category: "spaceship" }] });
    assert.deepEqual(p.map(x => [x.url, x.category]), [["https://a.test/1.jpg", "other"], ["https://a.test/2.jpg", "other"]]);
  });

  it("asks Unsplash and Cloudinary for the right size, leaves other links alone", () => {
    const u = PH.sized("https://images.unsplash.com/photo-1?auto=format&fit=crop&w=1200&q=70", 400);
    assert.match(u, /w=400/); assert.ok(!/w=1200/.test(u));
    assert.equal(PH.sized("https://res.cloudinary.com/demo/image/upload/v12/stayora/a.jpg", 640),
      "https://res.cloudinary.com/demo/image/upload/c_limit,w_640,f_auto,q_auto/v12/stayora/a.jpg");
    assert.equal(PH.sized("/uploads/a.jpg", 640), "/uploads/a.jpg");
    const wm = "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Castle.jpg/1280px-Castle.jpg";
    assert.equal(PH.sized(wm, 640), "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Castle.jpg/960px-Castle.jpg");
    assert.equal(PH.sized(wm, 200), "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Castle.jpg/330px-Castle.jpg");
    assert.equal(PH.sized(wm, 1600), wm);
    assert.equal(PH.srcsetOf("/uploads/a.jpg"), "");
    assert.equal(PH.srcsetOf("https://images.unsplash.com/photo-1", [400, 800]).split(", ").length, 2);
  });

  it("demo galleries: no photo twice in a listing, known categories, pools only where the listing has one", () => {
    const seed = require("../init/data.js").data;
    const descOf = (key) => { const l = seed.find(s => (typeof s.image === "string" ? s.image : s.image.url).includes(key)); return l ? l.description : ""; };
    for (const [key, photos] of GALLERIES) {
      const ids = photos.map(([id]) => id);
      assert.equal(new Set(ids).size, ids.length, "duplicate photo in " + key);
      assert.ok(photos.length >= 5, "at least 5 photos for " + key);
      photos.forEach(([id, c]) => { assert.match(id, /^photo-\d+-[0-9a-f]+$/); assert.ok(PHOTO_CATEGORY_KEYS.includes(c), c); });
      if (photos.some(([, c]) => c === "pool")) assert.match(descOf(key), /pool/i, "pool photo but no pool in " + key);
      assert.ok(descOf(key), "gallery matches a seed listing: " + key);
    }
  });

  it("more sample listings: unique titles, known keys, free-licence photos with credit", () => {
    const { MORE_LISTINGS, EXTRA_LISTINGS, TOP_UPS, toDoc } = require("../init/more-listings.js");
    const { GALLERIES } = require("../init/galleries.js");
    const K = require("../utils/constants.js");
    const ALL = [...MORE_LISTINGS, ...EXTRA_LISTINGS];
    const titles = ALL.map(l => l.title);
    assert.equal(new Set(titles).size, titles.length);
    const seedTitles = require("../init/data.js").data.map(l => l.title);
    titles.forEach(t => assert.ok(!seedTitles.includes(t), "already a seed listing: " + t));
    const urls = [];
    for (const l of ALL) {
      const d = toDoc(l);
      assert.ok(K.CATEGORY_KEYS.includes(d.category), d.category);
      d.amenities.forEach(a => assert.ok(K.AMENITY_KEYS.includes(a), a));
      assert.ok(d.price > 0 && d.weekendPrice >= d.price && d.lat >= -90 && d.lat <= 90 && d.lng >= -180 && d.lng <= 180, d.title);
      assert.ok(d.images.length >= 8 && d.images.length <= 10 && d.image === d.images[0].url && d.demo === true && !d.owner, d.title);
      // the house and its rooms come before the views
      assert.ok(["exterior", "living"].includes(d.images[0].category), d.title);
      assert.ok(d.images.filter(p => ["bedroom", "living", "kitchen", "dining", "bathroom"].includes(p.category)).length >= 2, d.title);
      if (d.images.some(p => p.category === "pool")) assert.ok(d.amenities.includes("pool"), "pool photo but no pool amenity: " + d.title);
      for (const p of d.images) {
        assert.ok(PH.okUrl(p.url) && /^https:\/\/upload\.wikimedia\.org\/wikipedia\/commons\/thumb\/.+\/1280px-[^/]+$/.test(p.url), p.url);
        assert.ok(PHOTO_CATEGORY_KEYS.includes(p.category), p.category);
        assert.ok(p.credit && p.credit.length <= 120 && /(CC BY|CC0|Public domain)/.test(p.credit), p.credit);
        assert.match(p.creditUrl, /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
        urls.push(p.url);
      }
    }
    for (const [key, add] of TOP_UPS) {
      const g = GALLERIES.find(([k]) => k === key);
      assert.ok(g, "top-up for a seed gallery: " + key);
      assert.ok(g[1].length + add.length >= 7, key);
      for (const [p, c, credit, page] of add) {
        assert.ok(PHOTO_CATEGORY_KEYS.includes(c) && credit.length <= 120 && /(CC BY|CC0|Public domain)/.test(credit), p);
        assert.match(page, /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
        urls.push(p);
      }
    }
    assert.equal(new Set(urls.map(u => u.replace(/^.*\/commons\/thumb\//, ""))).size, urls.length, "a photo is used twice");
  });
});

describe("passkey site (RP ID)", () => {
  const { rp } = require("../services/passkeys.js");
  const keys = ["BASE_URL", "WEBAUTHN_ORIGIN", "WEBAUTHN_RP_ID", "VERCEL"];
  const req = (host, protocol = "http") => ({ protocol, hostname: host.split(":")[0], get: () => host });
  const withEnv = (env, fn) => {
    const old = Object.fromEntries(keys.map(k => [k, process.env[k]]));
    keys.forEach(k => delete process.env[k]); Object.assign(process.env, env);
    try { fn(); } finally { keys.forEach(k => old[k] === undefined ? delete process.env[k] : (process.env[k] = old[k])); }
  };
  const LIVE = "https://stayora-two.vercel.app";

  it("live site uses BASE_URL's host, with no protocol, port or path", () => withEnv({ BASE_URL: LIVE + "/", VERCEL: "1" }, () => {
    assert.deepEqual(rp(req("stayora-two.vercel.app", "https")), { origin: LIVE, rpID: "stayora-two.vercel.app", rpName: "Stayora" });
  }));
  it("a local copy with the live BASE_URL uses localhost and its port", () => withEnv({ BASE_URL: LIVE }, () => {
    const r = rp(req("localhost:8080"));
    assert.equal(r.rpID, "localhost"); assert.equal(r.origin, "http://localhost:8080");
  }));
  it("never switches to localhost on Vercel", () => withEnv({ BASE_URL: LIVE, VERCEL: "1" }, () => {
    assert.equal(rp(req("localhost")).rpID, "stayora-two.vercel.app");
  }));
  it("no BASE_URL: the request's own host", () => withEnv({}, () => {
    assert.equal(rp(req("localhost:3000")).origin, "http://localhost:3000");
  }));
  it("WEBAUTHN_RP_ID / WEBAUTHN_ORIGIN still override", () => withEnv({ BASE_URL: LIVE, WEBAUTHN_RP_ID: "example.com", WEBAUTHN_ORIGIN: "https://app.example.com" }, () => {
    assert.deepEqual(rp(req("app.example.com", "https")), { origin: "https://app.example.com", rpID: "example.com", rpName: "Stayora" });
  }));
});

describe("search words, amenities and dates", () => {
  const W = require("../utils/searchWords.js"), S = require("../utils/search.js"), A = require("../services/availability.js");
  it("splits the text into words and drops the ones that say nothing", () => {
    assert.deepEqual(W.wordsOf("Hotels in Goa, near the Beach"), ["goa", "beach"]);
    assert.deepEqual(W.wordsOf("stay"), ["stay"], "nothing else left: keep it");
    assert.deepEqual(W.wordsOf("  & , -- "), []);
    assert.equal(W.wordsOf("a1 b1 c1 d1 e1 f1 g1 h1 i1 j1").length, 8);
    assert.equal(S.toFilter(S.parseSearch({ q: "goa beach" })).$and.length, 2);
    assert.equal(S.toFilter(S.parseSearch({ q: "& ," })).$and, undefined);
  });
  it("knows plurals, kinds of stay and amenities, and keeps short words whole", () => {
    const has = (q, part) => W.wordConditions(q)[0].$or.some(c => JSON.stringify(c) === JSON.stringify(part));
    assert.ok(has("beaches", { category: "beach" })); assert.ok(has("villas", { category: "villa" }));
    assert.ok(has("pool", { amenities: "pool" })); assert.ok(has("Wi-Fi", { amenities: "wifi" })); assert.ok(has("ac", { amenities: "ac" }));
    assert.equal(W.wordRx("ac").test("Beach Palace"), false); assert.equal(W.wordRx("ac").test("Room with AC"), true);
    assert.ok(W.wordRx("(a+)+$").test("x (a+)+$ y"), "special characters are plain text");
  });
  it("amenities: links, ticked boxes and nonsense", () => {
    const of = (v) => S.parseSearch({ amenities: v }).amenities;
    assert.deepEqual(of("pool,wifi,evil"), ["wifi", "pool"]); assert.deepEqual(of(["pool", "pool"]), ["pool"]);
    assert.deepEqual(of({ $ne: "x" }), []); assert.deepEqual(of(undefined), []);
    const s = S.parseSearch({ amenities: "pool,wifi" });
    assert.deepEqual(S.toFilter(s).amenities, { $all: ["wifi", "pool"] });
    assert.match(S.toQueryString(s), /amenities=wifi%2Cpool/); assert.match(S.describe(s), /WiFi · Pool/);
  });
  it("dates: none, good and impossible ones", () => {
    const now = new Date("2027-01-05T10:00:00Z");
    assert.equal(A.datesOf({}, now), null); assert.equal(A.datesOf({ checkIn: { $gt: "" } }, now), null);
    assert.equal(A.datesOf({ checkIn: "2027-01-10", checkOut: "2027-01-13" }, now).nights, 3);
    for (const [a, b] of [["2027-01-01", "2027-01-03"], ["2027-01-10", "2027-01-10"], ["2027-01-10", "2027-03-10"], ["2027-02-31", "2027-03-02"], ["2027-01-10", ""], ["2028-06-01", "2028-06-02"]]) assert.ok(A.datesOf({ checkIn: a, checkOut: b }, now).error, a + " " + b);
  });
});

describe("map tools: sun, distance, weather, drawing, trip", () => {
  const M = require("../public/js/mapmath.js"), { climateAt } = require("../services/climate.js"), { parseStops, MAX_STOPS } = require("../routes/trip.js");
  it("knows where the sun is", () => {
    const june = M.sunAt(Date.UTC(2026, 5, 21, 12)), dec = M.sunAt(Date.UTC(2026, 11, 21, 12));
    assert.ok(Math.abs(june.lat - 23.44) < 0.1 && Math.abs(dec.lat + 23.44) < 0.1);
    assert.ok(Math.abs(june.lng) < 2 && Math.abs(dec.lng) < 2, "over Greenwich at noon UTC");
    const noon = M.sunAt(Date.UTC(2026, 2, 20, 6, 53));   // about solar noon in Delhi
    assert.ok(M.sunHeight(28.61, 77.21, noon) > 60); assert.ok(M.sunHeight(40.7, -74, noon) < 0, "night in New York");
  });
  it("distance, weather words and cities", () => {
    assert.ok(Math.abs(M.km(28.61, 77.21, 19.08, 72.88) - 1150) < 15, "Delhi to Mumbai");
    assert.equal(M.km(10, 20, 10, 20), 0);
    assert.deepEqual([[-5, 2], [-5, 0], [27, 20], [33, 0.1], [22, 1], [10, 1]].map(([c, r]) => M.weather(c, r)), ["snow", "cool", "rain", "hot", "warm", "cool"]);
    assert.equal(M.city(" new delhi ").name, "Delhi"); assert.equal(M.city("Bangalore").name, "Bengaluru"); assert.equal(M.city("nowhere"), null); assert.equal(M.city("constructor"), null);
    for (const c of M.cities) assert.ok(M.city(c).lat, c);
  });
  it("finds the points inside a drawn loop", () => {
    const loop = [[0, 0], [0, 10], [10, 10], [10, 5], [5, 5], [5, 0]];   // an L
    assert.equal(M.inside(2, 2, loop), true); assert.equal(M.inside(8, 8, loop), true); assert.equal(M.inside(8, 2, loop), false); assert.equal(M.inside(-1, 5, loop), false);
  });
  it("groups pins that would lie on each other, and loses none", () => {
    const g = M.group([{ x: 0, y: 0 }, { x: 50, y: 10 }, { x: 300, y: 0 }, { x: 0, y: 60 }], 84, 46);
    assert.deepEqual(g, [[0, 1], [2], [3]]); assert.deepEqual(M.group([], 84, 46), []);
  });
  it("budget slider goes from the cheapest to the dearest stay", () => {
    assert.equal(M.budget(0, 900, 90000), 900); assert.equal(M.budget(100, 900, 90000), 90000);
    let last = 0; for (let v = 0; v <= 100; v++) { const p = M.budget(v, 900, 90000); assert.ok(p >= last, "never goes back"); last = p; }
  });
  it("weather of a place: known near it, unknown far from it", () => {
    const manali = climateAt(32.24, 77.19), goa = climateAt(15.01, 74.02);
    assert.ok(manali && goa && manali.c.length === 12 && goa.r.length === 12);
    assert.ok(manali.c[0] < 8 && goa.c[0] > 20, "January"); assert.ok(goa.r[6] > 15, "Goa in July is wet");
    assert.equal(climateAt(-40, -120), null);
    for (const p of require("../utils/climate.json")) assert.ok(p[2].length === 12 && p[3].length === 12 && [...p[2], ...p[3]].every(Number.isFinite));
  });
  it("reads the stops of a trip and refuses nonsense", () => {
    const id = "a".repeat(24);
    assert.deepEqual(parseStops(`${id}*3,${id}*1`), [{ id, nights: 3 }, { id, nights: 1 }]);
    for (const bad of [undefined, "", { $gt: "" }, id, id + "*0", id + "*1.5", id + "*999", id + "*2*3", "x*2", Array(MAX_STOPS + 1).fill(id + "*1").join()]) assert.equal(parseStops(bad), null, String(bad));
  });
});

describe("Hindi", () => {
  const fs = require("fs"), path = require("path"), vm = require("vm");
  const i18n = require("../utils/i18n.js"), { PAGES, MESSAGES } = require("../utils/i18n-pages.js");
  const root = path.join(__dirname, ".."), hi = i18n.translator("hi");
  const files = (dir, end) => fs.readdirSync(path.join(root, dir), { recursive: true }).map(String).filter(f => f.endsWith(end)).map(f => path.join(root, dir, f));
  const texts = (file, fn) => [...fs.readFileSync(file, "utf8").matchAll(new RegExp("\\b(?:" + fn + ")\\(\\s*(\"(?:[^\"\\\\]|\\\\.)*\"|'(?:[^'\\\\]|\\\\.)*')\\s*([,)])", "g"))].map(m => vm.runInNewContext(m[1]));
  const holes = (s) => [...new Set(s.match(/\{\w+\}/g) || [])].sort().join();
  it("every text on a page has a Hindi entry", () => {
    const all = files("views", ".ejs").flatMap(f => texts(f, "t").map(k => [path.basename(f), k]));
    assert.ok(all.length > 500, "found " + all.length);
    assert.deepEqual(all.filter(([, k]) => !i18n.HI[k]), []);
  });
  it("every text of the browser scripts has a Hindi entry", () => {
    const box = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(root, "public/js/hi.js"), "utf8"), box);
    const all = [...files("public/js", ".js"), path.join(root, "views/listings/show.ejs")].flatMap(f => texts(f, "T|stayoraT").map(k => [path.basename(f), k])).filter(([f, k]) => f !== "hi.js" && /[A-Za-z]/.test(k) && k !== "English");   // "English": a comment in ask.js
    assert.ok(all.length > 50, "found " + all.length);
    assert.deepEqual(all.filter(([, k]) => !box.window.stayoraHi[k]), []);
    for (const [k, v] of Object.entries(box.window.stayoraHi)) if (typeof v === "string") assert.equal(holes(v), holes(k), k);
  });
  it("the values in a text are the same in both languages", () => {
    for (const [k, v] of Object.entries({ ...PAGES, ...MESSAGES })) assert.equal(holes(v), holes(k), k);
  });
  it("messages made on the server are translated whole or not at all", () => {
    assert.equal(hi("Logged out of 3 other devices."), "3 और डिवाइस लॉग आउट किए।");
    assert.equal(hi("₹9,000 did not arrive. Please check your bank details."), "₹9,000 नहीं पहुँचे। कृपया अपनी बैंक जानकारी जाँचें।");
    assert.equal(hi("₹9,000 did not arrive. Something nobody translated."), "₹9,000 did not arrive. Something nobody translated.");
    assert.ok(/^अब 18 मार्च से 2 अप्रैल/.test(hi("now 18 Mar to 2 Apr")), hi("now 18 Mar to 2 Apr"));
    assert.equal(i18n.translator("en")("Logged out of 3 other devices."), "Logged out of 3 other devices.");
  });
  it("dates and counts follow the language", () => {
    const d = new Date("2027-03-05T00:00:00Z"), h = i18n.formats("hi"), e = i18n.formats("en");
    assert.match(h.fmtDate(d), /मार्च/); assert.match(e.fmtDate(d), /Mar/);
    assert.equal(h.nightsText(2), "2 रातें"); assert.equal(e.nightsText(1), "1 night");
  });
});

describe("address and check-in details", () => {
  const A = require("../utils/arrival.js"), G = require("../services/stayGuide.js"), { listingSchema } = require("../schema.js");
  const check = (f) => V.stayGuide.validate(f, { stripUnknown: true }), why = (f) => { const { error } = check(f); return error && error.details[0].message; };
  const good = { address: "12 Lake Road\nUdaipur 313001" };

  it("what a host writes: invisible characters go, lines stay, Hindi stays whole", () => {
    assert.equal(A.tidy("  House 1\u202e2,\u200b Lake\tRoad \r\n\r\n\r\n\r\n Udaipur\u0000 ", true), "House 12, Lake Road\n\nUdaipur");
    assert.equal(A.tidy(" a \n\n b\u2028c "), "a b c", "one line when only one is wanted");
    assert.equal(A.tidy("क्\u200dया श्री\u200cराम"), "क्\u200dया श्री\u200cराम");
    assert.equal(A.oneLine("12 Lake Road,\nNear the gate\n Udaipur"), "12 Lake Road, Near the gate, Udaipur");
  });

  it("only real Google Maps links, also out of a shared text", () => {
    for (const u of ["https://maps.app.goo.gl/AbC123?g_st=ic", "https://goo.gl/maps/AbC", "https://www.google.com/maps/place/X/@24.5,73.6,17z", "https://www.google.co.in/maps?q=24.5,73.6", "https://maps.google.com/?q=24.5,73.6"]) assert.equal(A.mapLink(u), u);
    assert.equal(A.mapLink("Lake House\nhttps://maps.app.goo.gl/AbC123 see you"), "https://maps.app.goo.gl/AbC123");
    assert.equal(A.mapLink(" maps.app.goo.gl/AbC123 "), "https://maps.app.goo.gl/AbC123");
    for (const u of ["", "my house", "http://maps.app.goo.gl/x", "https://maps.app.goo.gl/", "https://maps.app.goo.gl.evil.example/x", "https://evil.example/maps", "https://www.google.com/url?q=https://evil.example", "https://www.google.com/mapsevil", "https://maps.google.com/url?q=https://evil.example",
      "https://www.google.com@evil.example/maps", "https://me:pw@www.google.com/maps", "https://maps.app.goo.gl:8443/x", "https://goo.gl/x", "javascript:alert(1)//google.com/maps", "data:text/html,https"]) assert.equal(A.mapLink(u), "", u);
    assert.equal(A.mapSearch("12 Lake Road\nUdaipur 313001", { location: "udaipur", country: "India" }), "https://www.google.com/maps/search/?api=1&query=12%20Lake%20Road%2C%20Udaipur%20313001%2C%20India");
  });

  it("WiFi code for a phone camera, whatever is in the name", () => {
    assert.equal(A.wifiText('Ca;fe\\"1', "a:b,c"), 'WIFI:T:WPA;S:Ca\\;fe\\\\\\"1;P:a\\:b\\,c;;');
    assert.equal(A.wifiText("Guest", ""), "WIFI:T:nopass;S:Guest;;");
  });

  it("the door code opens exactly when a cancelled booking gets no money back, and everything closes after the checkout day", () => {
    const b = { status: "confirmed", paymentStatus: "paid", total: 1000, subtotal: 800, tax: 40, checkIn: new Date("2027-03-10"), checkOut: new Date("2027-03-12") }, at = (s) => new Date(s + "+05:30"), open = at("2027-03-08T14:00:00");
    assert.equal(G.windowOf(b, open).entryAt.toISOString(), open.toISOString());
    for (const now of [open, new Date(+open - 1), new Date(+open + 1), ...Array.from({ length: 24 * 12 }, (_, h) => new Date(+open - 9 * 86400000 + h * 3600000 + 1))]) {
      const w = G.windowOf(b, now);
      assert.equal(w.entry, P.refundFor(b, "guest", now).amount === 0, now.toISOString()); assert.equal(w.place, true);
    }
    assert.deepEqual([G.windowOf(b, at("2027-03-12T23:59:59")), G.windowOf(b, at("2027-03-13T00:00:00"))].map(w => [w.place, w.entry]), [[true, true], [false, false]]);
    for (const status of ["pending", "cancelled", "expired"]) assert.deepEqual([G.windowOf({ ...b, status }, at("2027-03-11T10:00:00"))].map(w => [w.place, w.entry]), [[false, false]], status);
  });

  it("checks the form of the host", () => {
    const v = check({ address: " 12 Lake Road \r\n\r\n\r\n Udaipur 313001 ", map: "Here: https://maps.app.goo.gl/AbC", code: " 4821\u200b# ", way: "Gate 2.\n\n\n\nThen up.", phone: "98765 43210", wifiName: " Lake ", wifiPassword: "pass word", evil: 1 }).value;
    assert.deepEqual(v, { address: "12 Lake Road\nUdaipur 313001", map: "https://maps.app.goo.gl/AbC", code: "4821#", way: "Gate 2.\n\nThen up.", phone: "+919876543210", wifiName: "Lake", wifiPassword: "pass word" });
    assert.deepEqual(check(good).value, { ...good, map: "", code: "", way: "", phone: "", wifiName: "", wifiPassword: "" }, "only the address is needed");
    for (const [f, re] of [[{}, /^Write the full address$/], [{ address: "" }, /^Write the full address$/], [{ address: "Udaipur" }, /at least 10 characters/], [{ address: "\u200b".repeat(20) }, /at least 10 characters/], [{ address: "a".repeat(301) }, /at most 300/], [{ address: ["a", "b"] }, /must be text/],
      [{ ...good, map: "https://evil.example" }, /not a Google Maps link/], [{ ...good, phone: "12345" }, /mobile number doesn't look right/], [{ ...good, code: "1".repeat(41) }, /at most 40/], [{ ...good, way: "a".repeat(1001) }, /at most 1000/], [{ ...good, wifiPassword: "secret" }, /WiFi name too/], [{ ...good, code: { $gt: "" } }, /must be text/]]) assert.match(String(why(f)), re, JSON.stringify(f).slice(0, 80));
  });

  it("house rules: known ones only, and a place can't both allow and forbid pets", () => {
    const l = (more) => listingSchema.validate({ listing: { title: "Lake House", description: "A quiet house at the lake", price: 2000, location: "Udaipur", country: "India", ...more } });
    assert.deepEqual([l({}).value.listing.houseRules, l({}).value.listing.rulesNote], [[], ""], "old forms still work");
    assert.deepEqual(l({ houseRules: "no_smoking" }).value.listing.houseRules, ["no_smoking"]);
    assert.ok(l({ houseRules: ["no_fun"] }).error); assert.ok(l({ houseRules: ["no_pets", "no_pets"] }).error); assert.match(l({ rulesNote: "a".repeat(501) }).error.details[0].message, /at most 500/);
    assert.deepEqual(l({ houseRules: ["no_pets"], amenities: ["wifi", "pets"] }).value.listing.amenities, ["wifi"]);
    assert.deepEqual(l({ houseRules: ["no_smoking"], amenities: ["wifi", "pets"] }).value.listing.amenities, ["wifi", "pets"]);
  });

  it("the e-ticket: the whole address on one page; letters the font doesn't know become a hint", async () => {
    const { buildSlip } = require("../utils/pdf.js"), text = require("./pdf-text.js");
    const b = { _id: "1", code: "STY-AB12CD", checkIn: new Date("2026-12-20"), checkOut: new Date("2026-12-23"), nights: 3, guests: 2, guestName: "Bharat Singh", pricePerNight: 2000, subtotal: 6000, serviceFee: 480, tax: 300, taxRate: 0.05, total: 6780, paymentStatus: "paid", status: "confirmed", snapshot: { title: "Test villa", location: "Goa", country: "India" } };
    const slip = async (address) => { const buf = Buffer.from(await buildSlip(b, null, { hostName: "Host", baseUrl: "http://x", address })); return { t: text(buf).replace(/\s+/g, " "), pages: buf.toString("latin1").match(/\/Type \/Page\b(?!s)/g).length }; };
    const none = await slip(""), one = await slip("12 Lake Road, Udaipur 313001"), long = Array.from({ length: 43 }, (_, i) => "W" + String(i + 10)).join(" ").padEnd(300, "W").slice(0, 300), big = await slip(long), hindi = await slip("12 झील रोड, उदयपुर 313001");
    assert.ok(!/ADDRESS/.test(none.t)); assert.match(one.t, /ADDRESS 12 Lake Road, Udaipur 313001/); assert.match(hindi.t, /ADDRESS You find the address on your booking page on Stayora\./);
    for (const w of long.split(" ").slice(0, -1)) assert.ok(big.t.includes(w), w);
    assert.deepEqual([none.pages, one.pages, big.pages, hindi.pages], [1, 1, 1, 1]);
  });
});

describe("calendars of other sites (iCal)", () => {
  const I = require("../utils/ical.js"), F = require("../utils/safeFetch.js");
  const cal = (...lines) => ["BEGIN:VCALENDAR", "VERSION:2.0", ...lines, "END:VCALENDAR"].join("\r\n"), ev = (...lines) => ["BEGIN:VEVENT", ...lines, "END:VEVENT"];
  const days = (text) => I.parse(text).events.map(e => P.toISO(e.start) + ">" + P.toISO(e.end));

  it("reads whole days, times, lengths and folded lines", () => {
    assert.deepEqual(days(cal(...ev("DTSTART;VALUE=DATE:20270310", "DTEND;VALUE=DATE:20270313", "UID:a@airbnb.com", "SUMMARY:Reserved"))), ["2027-03-10>2027-03-13"]);
    assert.deepEqual(days(cal(...ev("DTSTART;VALUE=DATE:20270310"))), ["2027-03-10>2027-03-11"], "no end: one night");
    assert.deepEqual(days(cal(...ev("DTSTART;VALUE=DATE:20270310", "DURATION:P3D"), ...ev("DTSTART;VALUE=DATE:20270310", "DURATION:P1W"))), ["2027-03-10>2027-03-13", "2027-03-10>2027-03-17"]);
    assert.deepEqual(days(cal(...ev('DTSTART;TZID="Asia/Kolkata: x":20270310T140000', "DTEND;TZID=Asia/Kolkata:20270312T110000"))), ["2027-03-10>2027-03-12"]);
    assert.deepEqual(days(cal(...ev("DTSTART:20270310T200000Z", "DTEND:20270312T053000Z"))), ["2027-03-11>2027-03-12"], "UTC is moved to India");
    assert.equal(I.parse(cal(...ev("DTSTART;VALUE=DATE:20270310", "SUMMARY:Not avail", " able")).replace(/\r/g, "")).events[0].summary, "Not available");
  });
  it("leaves out what takes no night: cancelled, free, an hour long, broken; an alarm inside an event does no harm", () => {
    assert.deepEqual(days(cal(...ev("DTSTART;VALUE=DATE:20270310", "STATUS:CANCELLED"), ...ev("DTSTART;VALUE=DATE:20270310", "TRANSP:TRANSPARENT"), ...ev("DTSTART:20270310T040000Z", "DTEND:20270310T050000Z"), ...ev("DTSTART:20270231"), ...ev("SUMMARY:x"))), []);
    assert.deepEqual(days(cal(...ev("DTSTART;VALUE=DATE:20270310", "BEGIN:VALARM", "DTSTART:20200101", "END:VALARM", "DTEND;VALUE=DATE:20270312"))), ["2027-03-10>2027-03-12"]);
    assert.equal(I.parse(cal(...ev("DTSTART;VALUE=DATE:20270310", "RRULE:FREQ=WEEKLY"))).repeats, true);
  });
  it("an error page, half a file or a huge one is no calendar; an empty calendar is", () => {
    const whole = cal(...ev("DTSTART;VALUE=DATE:20270310"));
    for (const s of ["", "<html>Login</html>", whole.slice(0, -10), whole.slice(20), cal(...Array.from({ length: 3001 }, () => ev("DTSTART:20270310")).flat())]) assert.equal(I.parse(s), null);
    assert.deepEqual(I.parse(cal()), { events: [], repeats: false });
  });
  it("what we write can be read again, and no line is too long", () => {
    const text = I.build("Stayora: झील का घर; " + "x".repeat(90), [{ start: new Date("2027-03-10"), end: new Date("2027-03-12"), uid: "u@stayora", summary: "Stayora (Booked)" }]);
    assert.ok(text.endsWith("\r\n") && text.split("\r\n").every(l => Buffer.byteLength(l) <= 75)); assert.ok(!text.includes("\ufffd"));
    assert.deepEqual(I.parse(text).events.map(e => [P.toISO(e.start), P.toISO(e.end), e.uid, e.summary]), [["2027-03-10", "2027-03-12", "u@stayora", "Stayora (Booked)"]]);
  });
  it("opens only public https addresses", async () => {
    for (const u of ["https://www.airbnb.com/calendar/ical/1.ics?s=2", "webcal://p01.icloud.com/x", " https://ical.booking.com/v1/export?t=1 "]) assert.match(F.safeUrl(u).href, /^https:\/\//);
    for (const u of ["", "x", "http://airbnb.com/a.ics", "file:///etc/passwd", "ftp://a.com/x", "https://localhost/x", "https://127.0.0.1/x", "https://2130706433/x", "https://0x7f.1/x", "https://[::1]/x", "https://169.254.169.254/latest", "https://a.com:8443/x", "https://me:pw@a.com/x"]) assert.equal(F.safeUrl(u), null, u);
    for (const ip of ["8.8.8.8", "142.250.1.1", "2606:4700::1111"]) assert.ok(F.isPublic(ip), ip);
    for (const ip of ["0.0.0.0", "10.1.2.3", "100.64.0.1", "127.0.0.1", "169.254.169.254", "172.31.0.1", "192.168.1.1", "224.0.0.1", "255.255.255.255", "::1", "::", "::ffff:10.0.0.1", "::ffff:8.8.8.8", "64:ff9b::a00:1", "fe80::1", "fd00::1", "2002:a00:1::", "2001:db8::1", "x"]) assert.ok(!F.isPublic(ip), ip);
    // A name that answers with an inside address is refused while connecting, before anything is sent
    const look = (o) => new Promise(r => F.lookup("localhost", o, (e, a) => r(e ? e.message : a)));
    assert.equal(await look({}), "not a public address"); assert.equal(await look({ all: true }), "not a public address");
    await assert.rejects(F.getText("https://127.0.0.1/"), /not allowed/); await assert.rejects(F.getText("http://example.com/"), /not allowed/);
  });
});

describe("ask the host: no contact details before booking", () => {
  const Q = require("../routes/questions.js");
  it("finds phone numbers, emails and links", () => {
    for (const s of ["call 9876543210", "+91 98765 43210", "098765-43210", "me@mail.com", "see https://x.y", "www.pay.in", "wa.me/91", "my-site.com please", "+44 20 7946 0958"]) assert.ok(Q.hasContact(s), s);
  });
  it("leaves normal questions alone", () => {
    for (const s of ["Is it free.In July we are 4", "We pay 1,00,000 or 25000?", "From 2027-02-14 to 2027-02-18", "12-02-2027 14-02-2027", "Pin code 403702, room 12", "Is 10:30 ok? 5 adults, 2 kids...", "क्या पार्किंग है?"]) assert.ok(!Q.hasContact(s), s);
  });
  it("dates are both or none", () => {
    assert.equal(Q.datesFrom({}), null); assert.ok(Q.datesFrom({ checkIn: "2027-01-01" }).error); assert.ok(Q.datesFrom({ checkIn: "x", checkOut: "y" }).error); assert.equal(Q.datesFrom({ checkIn: { $gt: "" } }), null);
  });
});
