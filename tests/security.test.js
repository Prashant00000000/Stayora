// Security tests: sessions (fixation, list, revoke, idle/absolute expiry), step-up, admin 2-step, CSRF,
// access control, privilege escalation, open redirects, reset-link reuse, lockout with 2-step codes,
// OIDC ID token checks, security log and alerts.
// Run: npm run test:int (MongoDB chalu ho; database "stayora_test_security", kabhi asli data nahi)
process.env.NODE_ENV = "test";
process.env.SESSION_STORE = "memory";
process.env.AUTH_RATE_LIMIT = "1000";
process.env.SESSION_SECRET = "test-secret";
process.env.MONGO_URL = process.env.MONGO_URL_TEST_SECURITY || "mongodb://127.0.0.1:27017/stayora_test_security";
process.env.REQUIRE_VERIFIED_EMAIL = "true";
process.env.SMTP_HOST = "";
process.env.SMS_PROVIDER = "console";
process.env.CLOUDINARY_URL = ""; process.env.CLOUDINARY_CLOUD_NAME = "";
process.env.RAZORPAY_KEY_ID = ""; process.env.RAZORPAY_KEY_SECRET = "";
process.env.GOOGLE_CLIENT_ID = "test-google-id"; process.env.GOOGLE_CLIENT_SECRET = "test-google-secret";
process.env.GITHUB_CLIENT_ID = ""; process.env.GITHUB_CLIENT_SECRET = "";
process.env.BASE_URL = "";
delete process.env.ADMIN_MFA;
delete process.env.TRUST_PROXY;
delete process.env.VERCEL;

const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { app, main } = require("../app.js");
const User = require("../Models/user.js");
const LoginSession = require("../Models/loginSession.js");
const SecurityEvent = require("../Models/securityEvent.js");
const Passkey = require("../Models/passkey.js");
const totp = require("../utils/totp.js");
const { encrypt } = require("../utils/crypto.js");
const { outbox } = require("../utils/mailer.js");
const oauth = require("../services/oauth.js");
const security = require("../services/security.js");

let server, base;
function client() {
  const jar = {};
  const req = async (method, path, form, headers = {}) => {
    const h = { cookie: Object.entries(jar).map(([k, v]) => k + "=" + v).join("; "), ...headers };
    let body;
    if (form && headers["content-type"] === "application/json") body = JSON.stringify(form);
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
const JSONH = { "content-type": "application/json", accept: "application/json" };
const PW = "Blue-Train-7pm!";
const signup = async (c, name, extra = {}) => {
  await c.post("/signup", { username: name, email: name + "@example.com", password: PW, ...extra });
  await User.updateOne({ username: name }, { emailVerified: true });
  return User.findOne({ username: name });
};
const login = (c, name, pw = PW) => c.post("/login", { username: name, password: pw });
const loggedIn = async (c) => (await c.get("/profile")).status === 200;
// Move the server's clock forward (Date.now only) for step-up tests
const later = async (ms, fn) => { const real = Date.now; Date.now = () => real() + ms; try { return await fn(); } finally { Date.now = real; } };
// The security log is written in the background: wait (up to 2 s) until `check` is true
const eventually = async (check) => { for (let i = 0; i < 40; i++) { if (await check()) return true; await new Promise(r => setTimeout(r, 50)); } return false; };

before(async () => {
  await main();
  await mongoose.connection.dropDatabase();
  await Promise.all([User.init(), LoginSession.init(), SecurityEvent.init(), Passkey.init()]);
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = "http://127.0.0.1:" + server.address().port;
});
after(async () => {
  if (server) await new Promise((r) => server.close(r));
  await mongoose.connection.dropDatabase();
  await mongoose.connection.close();
});

describe("sessions", () => {
  it("session fixation: the session id changes at login, and the old id is not logged in", async () => {
    await signup(client(), "fixme");
    const c = client();
    await c.get("/login");
    await c.post("/login/passkey/options", {}, JSONH);   // makes the server store a session before login
    const before = c.jar.sid; assert.ok(before, "a pre-login session exists");
    assert.equal(loc(await login(c, "fixme")), "/listings");
    assert.notEqual(c.jar.sid, before, "new id after login");
    const attacker = client(); attacker.jar.sid = before;
    assert.equal(await loggedIn(attacker), false, "the planted id doesn't get the login");
  });

  it("lists my logins; I can log out another device, or all of them; others can't touch mine", async () => {
    await signup(client(), "multi");
    const a = client(), b = client(), c = client(), stranger = client();
    for (const x of [a, b, c]) await login(x, "multi");
    await signup(stranger, "stranger1");
    const html = await (await a.get("/profile")).text();
    assert.ok(html.includes("Where you&#39;re logged in") && html.includes("This device"));
    const mine = await LoginSession.find({ user: (await User.findOne({ username: "multi" }))._id, revokedAt: null }).sort({ createdAt: 1 });
    assert.ok(mine.length >= 3);
    const bRow = mine[mine.length - 2];
    // IDOR: someone else can't end my session
    assert.equal(loc(await stranger.post(`/account/sessions/${bRow._id}/end`, {})), "/profile#sessions");
    assert.equal(await loggedIn(b), true, "still logged in after a stranger tried");
    assert.equal(loc(await a.post(`/account/sessions/${bRow._id}/end`, {})), "/profile#sessions");
    assert.equal(loc(await b.get("/profile")), "/login", "b is logged out");
    await a.post("/account/sessions/end-others", {});
    assert.equal(await loggedIn(c), false, "c is logged out");
    assert.equal(await loggedIn(a), true, "the device that pressed it stays logged in");
    assert.ok(await SecurityEvent.exists({ type: "sessions_ended" }));
  });

  it("logins end after being unused too long, and after the absolute limit", async () => {
    await signup(client(), "idler");
    const c = client(); await login(c, "idler");
    const u = await User.findOne({ username: "idler" });
    await LoginSession.updateMany({ user: u._id }, { $set: { lastSeenAt: new Date(Date.now() - 8 * 24 * 3600 * 1000) } });
    assert.equal(loc(await c.get("/profile")), "/login", "idle for 8 days");
    const d = client(); await login(d, "idler");
    await LoginSession.updateMany({ user: u._id, revokedAt: null }, { $set: { createdAt: new Date(Date.now() - 31 * 24 * 3600 * 1000) } });
    assert.equal(loc(await d.get("/profile")), "/login", "older than 30 days");
  });

  it("logout ends the session on the server too (the old cookie can't be reused)", async () => {
    await signup(client(), "leaver");
    const c = client(); await login(c, "leaver");
    const copy = client(); copy.jar.sid = c.jar.sid;
    assert.equal(await loggedIn(copy), true);
    await c.post("/logout", {});
    assert.equal(await loggedIn(copy), false);
  });

  it("changing the password logs out other devices and emails the owner", async () => {
    const owner = client(); await signup(owner, "changer");
    const other = client(); await login(other, "changer");
    outbox.length = 0;
    await owner.post("/profile/password", { current: PW, password: "Green-Boat-9am!", confirm: "Green-Boat-9am!" });
    assert.equal(await loggedIn(owner), true);
    assert.equal(await loggedIn(other), false);
    assert.ok(outbox.some(m => m.to === "changer@example.com" && /password was changed/.test(m.subject)));
  });

  it("a login from a new browser sends an email; the same browser again doesn't", async () => {
    const first = client(); await signup(first, "traveller");
    outbox.length = 0;
    const fresh = client(); await login(fresh, "traveller");
    assert.equal(outbox.filter(m => /new login/.test(m.subject)).length, 1, "new device");
    await fresh.post("/logout", {}); await login(fresh, "traveller");
    assert.equal(outbox.filter(m => /new login/.test(m.subject)).length, 1, "known device: no second email");
    assert.match(outbox[0].text, /Device: /);
  });
});

describe("brute force and lockout", () => {
  it("wrong 2-step codes count toward the account lock (a restarted login doesn't give endless tries)", async () => {
    await signup(client(), "coder");
    const secret = totp.newSecret();
    await User.updateOne({ username: "coder" }, { $set: { totpEnabled: true, totpSecretEnc: encrypt(secret) } });
    const wrong = totp.codeAt(secret, totp.stepNow()) === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) {
      const c = client(); await login(c, "coder");
      await c.post("/login/2fa", { code: wrong });
    }
    const u = await User.findOne({ username: "coder" }).select("+lockUntil +failedLogins");
    assert.ok(u.lockUntil > new Date(), "locked after 5 wrong codes");
    const c = client();
    assert.equal((await login(c, "coder")).status, 429, "password login now waits");
    assert.ok(await SecurityEvent.exists({ type: "2fa_failed" }));
  });

  it("failed logins are logged without the password", async () => {
    await signup(client(), "logged");
    await login(client(), "logged", "My-Secret-Guess-42!");
    await eventually(() => SecurityEvent.exists({ type: "login_failed" }));
    const rows = await SecurityEvent.find({ type: "login_failed" }).lean();
    assert.ok(rows.length);
    assert.ok(!JSON.stringify(rows).includes("My-Secret-Guess-42!"));
  });
});

describe("step-up for sensitive actions", () => {
  it("adding a passkey, making recovery codes, or connecting Google needs a login from the last 30 minutes", async () => {
    const c = client(); await signup(c, "stepper");
    assert.equal((await c.post("/account/passkeys/options", {}, JSONH)).status, 200, "fresh login: fine");
    await later(31 * 60 * 1000, async () => {
      const r = await c.post("/account/passkeys/options", {}, JSONH);
      assert.equal(r.status, 403); assert.equal((await r.json()).reauth, true);
    });
    const c2 = client(); await login(c2, "stepper");
    await later(31 * 60 * 1000, async () => {
      assert.equal(loc(await c2.post("/account/recovery-codes", { password: PW })), "/login");
    });
    assert.equal(await loggedIn(c2), false, "had to log in again");
    const c3 = client(); await login(c3, "stepper");
    await later(31 * 60 * 1000, async () => {
      assert.equal(loc(await c3.get("/auth/google")), "/login");
    });
    const c4 = client(); await login(c4, "stepper");
    assert.match(loc(await c4.get("/auth/google")), /^https:\/\/accounts\.google\.com\//, "fresh login can connect");
  });
});

describe("admin protection", () => {
  it("admin pages need a 2-step login; role is checked on the server; users can't make themselves admin", async () => {
    const plain = client(); await signup(plain, "plainuser", { role: "admin" });
    assert.equal((await User.findOne({ username: "plainuser" })).role, "user", "signup ignores a role field");
    await plain.post("/profile", { name: "Plain", role: "admin", emailVerified: "false" });
    const pu = await User.findOne({ username: "plainuser" });
    assert.equal(pu.role, "user"); assert.equal(pu.emailVerified, true, "profile form can't change other fields");
    assert.equal((await plain.get("/admin")).status, 403);
    assert.equal((await plain.post("/admin/coupons", { code: "FREE", kind: "flat", value: "100" })).status, 403);
    assert.equal((await plain.get("/admin/security")).status, 403);

    const adm = client(); await signup(adm, "boss");
    await User.updateOne({ username: "boss" }, { $set: { role: "admin" } });
    assert.equal(loc(await adm.get("/admin")), "/profile#twofa", "no second factor yet: set one up first");

    // Turns on 2-step in this session: counts as a 2-step login straight away
    await adm.post("/account/2fa/setup", {});
    const secret = require("../utils/crypto.js").decrypt((await User.findOne({ username: "boss" }).select("+totpPendingEnc")).totpPendingEnc);
    await adm.post("/account/2fa/enable", { code: totp.codeAt(secret, totp.stepNow()) });
    assert.equal((await adm.get("/admin")).status, 200);
    assert.equal((await adm.get("/admin/security")).status, 200);

    // Has a factor, but a session without it (e.g. older login): must log in again
    // (password login with 2-step on goes to the code page, so make a password-only session the old way)
    const old = client(); await User.updateOne({ username: "boss" }, { $set: { totpEnabled: false } });
    await Passkey.create({ user: (await User.findOne({ username: "boss" }))._id, credId: "boss-key", publicKey: Buffer.from("x"), counter: 0 });
    await login(old, "boss");
    assert.equal(loc(await old.get("/admin")), "/login", "password-only session can't open admin pages");
    assert.equal(await loggedIn(old), false);

    // Admin changes go to the security log
    await adm.post("/admin/coupons", { code: "SAVE10", kind: "percent", value: "10" });
    assert.ok(await SecurityEvent.exists({ type: "admin_action", "meta.action": /coupons/ }));
  });

  it("admin sessions are short (2 hours idle)", async () => {
    const u = await User.findOne({ username: "boss" });
    assert.equal(security.limitsFor(u).idle, 2 * 3600 * 1000);
    assert.equal(security.limitsFor({ role: "user" }).idle, 7 * 24 * 3600 * 1000);
  });
});

describe("CSRF, redirects, access", () => {
  it("POSTs from another site are blocked (Origin and Sec-Fetch-Site)", async () => {
    const c = client(); await signup(c, "csrfvictim");
    assert.equal((await c.post("/account/sessions/end-others", {}, { origin: "https://evil.example" })).status, 403);
    assert.equal((await c.post("/account/sessions/end-others", {}, { "sec-fetch-site": "cross-site" })).status, 403);
    assert.equal((await c.post("/logout", {}, { "sec-fetch-site": "same-site" })).status, 403, "a sibling subdomain can't either");
    assert.equal(await loggedIn(c), true);
  });

  it("login ?next= can't send people to another site", async () => {
    await signup(client(), "redirectme");
    for (const bad of ["//evil.com", "/\\evil.com", "/\t/evil.com", "https://evil.com", "/%0a/evil.com".replace("%0a", "\n")]) {
      const c = client();
      await c.get("/login?next=" + encodeURIComponent(bad));
      assert.equal(loc(await login(c, "redirectme")), "/listings", "blocked: " + JSON.stringify(bad));
    }
    const c = client(); await c.get("/login?next=" + encodeURIComponent("/trips?x=1"));
    assert.equal(loc(await login(c, "redirectme")), "/trips?x=1", "a normal path still works");
  });

  it("logged-out JSON calls get 401; HTML pages go to login", async () => {
    assert.equal((await client().post("/account/passkeys/options", {}, JSONH)).status, 401);
    assert.equal(loc(await client().get("/profile")), "/login");
    assert.equal(loc(await client().post("/account/sessions/end-others", {})), "/login");
  });

  it("security headers: CSP blocks plugins, framing and foreign <base>", async () => {
    const r = await client().get("/listings");
    const csp = r.headers.get("content-security-policy") || "";
    assert.match(csp, /object-src 'none'/); assert.match(csp, /frame-ancestors 'self'/); assert.match(csp, /base-uri 'self'/);
    assert.match(csp, /script-src 'self'/);
    assert.equal(r.headers.get("x-content-type-options"), "nosniff");
  });
});

describe("account recovery", () => {
  it("a reset link works once (also when sent twice at the same moment) and logs out every device", async () => {
    const owner = client(); await signup(owner, "resetter");
    const token = require("crypto").randomBytes(32).toString("hex");
    await User.updateOne({ username: "resetter" }, { $set: { resetHash: require("../utils/crypto.js").sha256(token), resetExpires: new Date(Date.now() + 3600e3) } });
    const body = { password: "Paper-Kite-5pm!", confirm: "Paper-Kite-5pm!" };
    const [a, b] = await Promise.all([client().post("/reset/" + token, body), client().post("/reset/" + token, body)]);
    assert.deepEqual([a.status, b.status].sort(), [302, 400], "only one of the two worked");
    assert.equal((await client().post("/reset/" + token, body)).status, 400, "and never again");
    assert.equal(await loggedIn(owner), false, "old login ended");
    assert.ok(await SecurityEvent.exists({ type: "password_reset" }));
  });
});

describe("Google ID token checks (OIDC)", () => {
  const mk = (claims) => "x." + Buffer.from(JSON.stringify(claims)).toString("base64url") + ".sig";
  const now = Date.now(), sec = Math.floor(now / 1000);
  const good = { iss: "https://accounts.google.com", aud: "cid", sub: "123", nonce: "n-1", iat: sec - 10, exp: sec + 3600 };
  const opts = { issuers: ["https://accounts.google.com", "accounts.google.com"], audience: "cid", nonce: "n-1", now };
  it("accepts a correct token", () => { assert.equal(oauth.checkIdToken(mk(good), opts).sub, "123"); });
  for (const [name, bad] of [
    ["wrong issuer", { iss: "https://evil.example" }], ["wrong audience", { aud: "someone-else" }], ["expired", { exp: sec - 600 }],
    ["wrong nonce (replayed)", { nonce: "other" }], ["no nonce", { nonce: undefined }], ["issued in the future", { iat: sec + 3600 }],
    ["no subject", { sub: "" }], ["several audiences without azp", { aud: ["cid", "x"] }]
  ]) it("refuses: " + name, () => { assert.throws(() => oauth.checkIdToken(mk({ ...good, ...bad }), opts)); });
  it("refuses garbage", () => { assert.throws(() => oauth.checkIdToken("not-a-jwt", opts)); assert.throws(() => oauth.checkIdToken(undefined, opts)); });

  it("the Google login URL carries a nonce, PKCE and state; a callback with a wrong state is refused and logged", async () => {
    const c = client();
    const url = new URL(loc(await c.get("/auth/google")));
    assert.ok(url.searchParams.get("nonce") && url.searchParams.get("state") && url.searchParams.get("code_challenge_method") === "S256");
    assert.equal(loc(await c.get("/auth/google/callback?state=wrong&code=abc")), "/login");
    let found = null; for (let i = 0; i < 20 && !found; i++) { found = await SecurityEvent.exists({ type: "oauth_failed", "meta.reason": "bad_state" }); if (!found) await new Promise(r => setTimeout(r, 50)); }   // the log is written in the background
    assert.ok(found);
  });
});

describe("security log size", () => {
  it("repeats of the same failure from one IP become one row with a count; no-account failures expire in 30 days", async () => {
    await SecurityEvent.deleteMany({ type: "passkey_failed" });
    for (let i = 0; i < 7; i++) {
      const c = client(); await c.post("/login/passkey/options", {}, JSONH);
      await c.post("/login/passkey", { response: { id: "unknown-key-" + i } }, JSONH);
    }
    await eventually(async () => ((await SecurityEvent.findOne({ type: "passkey_failed" }).lean()) || {}).count >= 7);
    const rows = await SecurityEvent.find({ type: "passkey_failed" }).lean();
    assert.equal(rows.length, 1, "one row");
    assert.equal(rows[0].count, 7);
    const days = (rows[0].expiresAt - Date.now()) / 86400e3;
    assert.ok(days > 29 && days <= 30, "kept 30 days");
    // A failure on a real account is kept the full 180 days
    await signup(client(), "keeper");
    await login(client(), "keeper", "Wrong-Guess-123!");
    const keeperId = (await User.findOne({ username: "keeper" }))._id;
    await eventually(() => SecurityEvent.exists({ type: "login_failed", user: keeperId }));
    const f = await SecurityEvent.findOne({ type: "login_failed", user: keeperId }).lean();
    assert.ok(f && !f.expiresAt);
    // The admin page counts every try, and shows the merged row once
    const adm = client(); await signup(adm, "logadmin");
    await User.updateOne({ username: "logadmin" }, { $set: { role: "admin" } });
    process.env.ADMIN_MFA = "off";
    const html = await (await adm.get("/admin/security?type=passkey_failed")).text();
    delete process.env.ADMIN_MFA;
    assert.ok(html.includes("× 7"));
  });
});

describe("helpers", () => {
  it("IPs are shortened and devices named", () => {
    assert.equal(security.maskIp("203.0.113.77"), "203.0.113.x");
    assert.equal(security.maskIp("::ffff:10.1.2.3"), "10.1.2.x");
    assert.equal(security.deviceOf("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"), "Chrome on Windows");
    assert.equal(security.deviceOf("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"), "Safari on iOS");
  });
});
